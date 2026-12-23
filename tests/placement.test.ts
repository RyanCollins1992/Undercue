// Where the teleprompter goes when monitors have different scales, disappear,
// or are briefly missing after sleep. The desktop is faked: like Windows and the
// window library, it rescales a window that moves to a monitor with another scale.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Rect } from '../src/model';
import { centreRect, isLost, isReachable, placeRect, trackLost, type LostTrack, type MonitorBox } from '../src/lib/placement';

const LAPTOP: MonitorBox = { x: 0, y: 0, w: 1920, h: 1080, scale: 1 };
const BIG: MonitorBox = { x: 1920, y: 0, w: 3840, h: 2160, scale: 1.5 };
const LEFT: MonitorBox = { x: -2560, y: -200, w: 2560, h: 1440, scale: 1.25 };

const desk = vi.hoisted(() => ({ mons: [] as MonitorBox[], win: { x: 0, y: 0, w: 0, h: 0 } as Rect, scale: 1 }));

vi.mock('../src/lib/platform', () => ({ isTauri: () => true }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/window', () => {
  const at = (r: Rect) => desk.mons.find(m => {
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    return cx >= m.x && cx < m.x + m.w && cy >= m.y && cy < m.y + m.h;
  });
  // WM_DPICHANGED: a new scale resizes the window to keep its logical size.
  const settle = () => {
    const m = at(desk.win);
    if (!m || m.scale === desk.scale) return;
    desk.win.w = Math.round(desk.win.w / desk.scale * m.scale);
    desk.win.h = Math.round(desk.win.h / desk.scale * m.scale);
    desk.scale = m.scale;
  };
  const toTauri = (m: MonitorBox) => ({ name: `mon@${m.x}`, position: { x: m.x, y: m.y }, size: { width: m.w, height: m.h }, scaleFactor: m.scale });
  class Pair { constructor(public a: number, public b: number) {} }
  return {
    PhysicalPosition: Pair,
    PhysicalSize: Pair,
    availableMonitors: async () => desk.mons.map(toTauri),
    primaryMonitor: async () => (desk.mons[0] ? toTauri(desk.mons[0]) : null),
    currentMonitor: async () => { const m = at(desk.win); return m ? toTauri(m) : null; },
    getCurrentWindow: () => ({
      scaleFactor: async () => desk.scale,
      setPosition: async (p: Pair) => { desk.win.x = p.a; desk.win.y = p.b; settle(); },
      setSize: async (s: Pair) => { desk.win.w = s.a; desk.win.h = s.b; settle(); },
      outerPosition: async () => ({ x: desk.win.x, y: desk.win.y }),
      outerSize: async () => ({ width: desk.win.w, height: desk.win.h }),
    }),
  };
});

const { applyRect, bringBack, checkLost, placeForMeeting } = await import('../src/prompter/win');

beforeEach(() => {
  desk.mons = [LAPTOP, BIG];
  desk.win = { x: 100, y: 100, w: 480, h: 600 };
  desk.scale = 1;
});

describe('is the teleprompter reachable?', () => {
  const r = { x: 2500, y: 100, w: 840, h: 345 };
  it('on a connected monitor, at any scale or side', () => {
    expect(isReachable(r, [LAPTOP, BIG])).toBe(true);
    expect(isReachable({ x: -2000, y: -190, w: 700, h: 288 }, [LAPTOP, LEFT])).toBe(true);
  });
  it('not when its monitor was unplugged', () => {
    expect(isReachable(r, [LAPTOP])).toBe(false);
  });
  it('needs enough of the top bar showing to drag it back', () => {
    expect(isReachable({ x: 1840, y: 100, w: 500, h: 300 }, [LAPTOP])).toBe(true);
    expect(isReachable({ x: 1841, y: 100, w: 500, h: 300 }, [LAPTOP])).toBe(false);
    expect(isReachable({ x: 100, y: -20, w: 500, h: 300 }, [LAPTOP])).toBe(true);
    expect(isReachable({ x: 100, y: -21, w: 500, h: 300 }, [LAPTOP])).toBe(false);
  });
});

describe('when to bring it back', () => {
  const lost = { x: 2500, y: 100, w: 840, h: 345 };
  /** Runs one check per entry, the way the teleprompter does, and says which ones rescued. */
  const checks = (...steps: [Rect, MonitorBox[]][]) => {
    let track: LostTrack | null = null;
    return steps.map(([r, m]) => { track = trackLost(track, r, m); return isLost(track); });
  };
  it('after three checks in the same place with nothing showing', () => {
    expect(checks([lost, [LAPTOP]], [lost, [LAPTOP]], [lost, [LAPTOP]])).toEqual([false, false, true]);
  });
  it('counts from when the monitor went, however long the window sat there before', () => {
    const both = [LAPTOP, BIG];
    expect(checks([lost, both], [lost, both], [lost, both], [lost, [LAPTOP]], [lost, [LAPTOP]], [lost, [LAPTOP]]))
      .toEqual([false, false, false, false, false, true]);
  });
  it('not if the monitor comes back in time, as a docked one does after waking', () => {
    const both = [LAPTOP, BIG];
    expect(checks([lost, both], [lost, []], [lost, [LAPTOP]], [lost, [LAPTOP]], [lost, both], [lost, [LAPTOP]]))
      .toEqual([false, false, false, false, false, false]);
  });
  it('not while it is being dragged', () => {
    const at = (x: number): [Rect, MonitorBox[]] => [{ ...lost, x }, [LAPTOP]];
    expect(checks(at(2500), at(2510), at(2520), at(2530))).toEqual([false, false, false, false]);
  });
  it('not while Windows reports no monitors, or when minimised (parked at -32000)', () => {
    expect(checks([lost, []], [lost, []], [lost, []])).toEqual([false, false, false]);
    const min = { x: -32000, y: -32000, w: 480, h: 600 };
    expect(checks([min, [LAPTOP]], [min, [LAPTOP]], [min, [LAPTOP]])).toEqual([false, false, false]);
  });
  it('not when the presenter parked it at a screen edge', () => {
    const parked = { x: 1870, y: 300, w: 480, h: 600 };
    expect(isReachable(parked, [LAPTOP])).toBe(false);
    expect(checks([parked, [LAPTOP]], [parked, [LAPTOP]], [parked, [LAPTOP]])).toEqual([false, false, false]);
  });
});

describe('placement across monitors', () => {
  it('Meeting Mode is the right physical size at 150%, and fits on every monitor', () => {
    expect(placeRect('top-center', BIG, { w: 560, h: 230 })).toEqual({ x: 1920 + 1500, y: 15, w: 840, h: 345 });
    for (const m of [LAPTOP, BIG, LEFT]) for (const a of ['top-left', 'top-center', 'top-right'] as const) {
      const r = placeRect(a, m, { w: 560, h: 230 });
      expect(isReachable(r, [m])).toBe(true);
      expect(r.x).toBeGreaterThanOrEqual(m.x);
      expect(r.x + r.w).toBeLessThanOrEqual(m.x + m.w);
    }
  });
  it('centres on a monitor and shrinks to fit a small one', () => {
    expect(centreRect(BIG, { w: 480, h: 600 })).toEqual({ x: 1920 + 1560, y: 630, w: 720, h: 900 });
    const small = centreRect({ x: 0, y: 0, w: 1366, h: 500, scale: 1 }, { w: 480, h: 600 });
    expect(small.y).toBeGreaterThanOrEqual(0);
    expect(small.h).toBeLessThanOrEqual(500);
  });
});

describe('moving the real window', () => {
  it('a saved place on a monitor with another scale keeps its saved size', async () => {
    const saved = { x: 2500, y: 100, w: 840, h: 345 };
    await applyRect(saved, { w: 480, h: 600 });
    expect(desk.win).toEqual(saved);
  });
  it('the same going back to the 100% monitor', async () => {
    desk.win = { x: 2500, y: 100, w: 840, h: 345 }; desk.scale = 1.5;
    const saved = { x: 200, y: 50, w: 560, h: 230 };
    await applyRect(saved, { w: 480, h: 600 });
    expect(desk.win).toEqual(saved);
  });
  it('a big window moving to a small place next to the boundary between two scales', async () => {
    desk.win = { x: 2500, y: 100, w: 1440, h: 1800 }; desk.scale = 1.5;
    const saved = { x: 1500, y: 50, w: 300, h: 200 };
    await applyRect(saved, { w: 480, h: 600 });
    expect(desk.win).toEqual(saved);
  });
  it('Meeting Mode opens at the right size on a monitor with another scale', async () => {
    const r = await placeForMeeting('top-center', `mon@${BIG.x}`, { w: 560, h: 230 });
    expect(desk.win).toEqual(r);
    expect(r).toEqual({ x: 3420, y: 15, w: 840, h: 345 });
  });
  it('Meeting Mode moves to the main display when its monitor is unplugged', async () => {
    desk.mons = [LAPTOP];
    await placeForMeeting('top-center', `mon@${BIG.x}`, { w: 560, h: 230 });
    expect(desk.win).toEqual({ x: 680, y: 10, w: 560, h: 230 });
  });
  it('a saved place on an unplugged monitor is centred on the main display', async () => {
    desk.win = { x: 2500, y: 100, w: 720, h: 900 }; desk.scale = 1.5;
    desk.mons = [LAPTOP];
    await applyRect({ x: 2500, y: 100, w: 720, h: 900 }, { w: 480, h: 600 });
    expect(desk.win).toEqual({ x: 720, y: 240, w: 480, h: 600 });
  });
});

describe('bringBack', () => {
  const away = { x: 2500, y: 100, w: 720, h: 900 };
  beforeEach(() => { desk.win = { ...away }; desk.scale = 1.5; desk.mons = [LAPTOP]; });
  const centred = { x: 720, y: 240, w: 480, h: 600 };
  it('centres on the main display when no place was ever saved', async () => {
    expect(await bringBack(undefined, { w: 480, h: 600 })).toBe(true);
    expect(desk.win).toEqual(centred);
  });
  it('centres on the main display when the saved place is gone too', async () => {
    expect(await bringBack(away, { w: 480, h: 600 })).toBe(true);
    expect(desk.win).toEqual(centred);
  });
  it('uses the saved place if that is on screen', async () => {
    const saved = { x: 200, y: 50, w: 560, h: 230 };
    expect(await bringBack(saved, { w: 480, h: 600 })).toBe(true);
    expect(desk.win).toEqual(saved);
  });
  it('says so when it could not', async () => {
    desk.mons = [];
    expect(await bringBack(undefined, { w: 480, h: 600 })).toBe(false);
  });
});

describe('checkLost', () => {
  it('follows the real window over several checks', async () => {
    desk.win = { x: 2500, y: 100, w: 840, h: 345 };
    let t = await checkLost(null);
    desk.mons = [LAPTOP];
    const seen: boolean[] = [];
    for (let i = 0; i < 3; i++) { t = await checkLost(t); seen.push(isLost(t)); }
    expect(seen).toEqual([false, false, true]);
  });
  it('decides at once when the window was just shown (nobody is dragging it)', async () => {
    desk.win = { x: 2500, y: 100, w: 840, h: 345 };
    desk.mons = [LAPTOP];
    expect(isLost(await checkLost('now'))).toBe(true);
    desk.mons = [LAPTOP, BIG];
    expect(isLost(await checkLost('now'))).toBe(false);
  });
});
