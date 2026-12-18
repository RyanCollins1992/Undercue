// Native window helpers for the teleprompter. All are no-ops in a plain browser.
import { getCurrentWindow, PhysicalPosition, PhysicalSize, availableMonitors, primaryMonitor, currentMonitor } from '@tauri-apps/api/window';
import { invoke } from '@tauri-apps/api/core';
import type { MeetingAnchor, Rect } from '../model';
import { placeRect, type MonitorBox } from '../lib/placement';
import { isTauri } from '../lib/platform';

export type CaptureStatus = 'excluded' | 'masked' | 'limited' | 'off' | 'failed' | 'unsupported' | 'pending';
export interface CaptureReport { status: CaptureStatus; detail?: string | null; reapplied?: boolean }

const win = () => getCurrentWindow();

export async function setCaptureExclusion(enabled: boolean): Promise<CaptureReport> {
  if (!isTauri()) return { status: 'unsupported' };
  try { return await invoke<CaptureReport>('set_capture_exclusion', { enabled }); }
  catch (e) { return { status: 'failed', detail: String(e) }; }
}

/** Reads the protection state; the native side re-applies it if it was lost. */
export async function captureStatus(): Promise<CaptureReport> {
  if (!isTauri()) return { status: 'unsupported' };
  try { return await invoke<CaptureReport>('capture_status'); }
  catch (e) { return { status: 'failed', detail: String(e) }; }
}

export interface MonitorInfo extends MonitorBox { name: string; label: string; primary: boolean }

export async function listMonitors(): Promise<MonitorInfo[]> {
  if (!isTauri()) return [];
  const [mons, prim] = await Promise.all([availableMonitors(), primaryMonitor().catch(() => null)]);
  return mons.map((m, i) => ({
    name: m.name ?? `monitor-${i}`,
    label: `${prim && m.name === prim.name ? 'Main display' : `Display ${i + 1}`} · ${Math.round(m.size.width / m.scaleFactor)}×${Math.round(m.size.height / m.scaleFactor)}`,
    x: m.position.x, y: m.position.y, w: m.size.width, h: m.size.height, scale: m.scaleFactor,
    primary: !!prim && m.name === prim.name,
  }));
}

export async function placeForMeeting(anchor: MeetingAnchor, monitor: string | undefined, size: { w: number; h: number }): Promise<Rect | null> {
  if (!isTauri()) return null;
  const mons = await listMonitors();
  const m = mons.find(x => x.name === monitor) ?? mons.find(x => x.primary) ?? mons[0];
  if (!m) return null;
  const r = placeRect(anchor, m, size);
  const w = win();
  await w.setSize(new PhysicalSize(r.w, r.h));
  await w.setPosition(new PhysicalPosition(r.x, r.y));
  return r;
}

/** Name of the monitor the window is on now (for remembering the meeting layout). */
export async function currentMonitorName(): Promise<string | undefined> {
  if (!isTauri()) return undefined;
  return (await currentMonitor().catch(() => null))?.name ?? undefined;
}

/** Keeps a saved rectangle only if it is still visible on a connected monitor. */
export async function onScreen(r: Rect): Promise<boolean> {
  const mons = await availableMonitors();
  return mons.some(m => {
    const mx = m.position.x, my = m.position.y, mw = m.size.width, mh = m.size.height;
    const ix = Math.max(0, Math.min(r.x + r.w, mx + mw) - Math.max(r.x, mx));
    const iy = Math.max(0, Math.min(r.y + 40, my + mh) - Math.max(r.y, my)); // title strip must be reachable
    return ix >= 80 && iy >= 20;
  });
}

export async function applyRect(r: Rect | undefined, fallback: { w: number; h: number }) {
  if (!isTauri()) return;
  const w = win();
  const scale = await w.scaleFactor();
  if (r && (await onScreen(r))) {
    await w.setSize(new PhysicalSize(Math.round(r.w), Math.round(r.h)));
    await w.setPosition(new PhysicalPosition(Math.round(r.x), Math.round(r.y)));
  } else {
    await w.setSize(new PhysicalSize(Math.round(fallback.w * scale), Math.round(fallback.h * scale)));
    if (r) await w.center(); // saved monitor disconnected → bring it back on screen
  }
}

export async function resizeKeepingPosition(r: Rect | undefined, fallback: { w: number; h: number }) {
  if (!isTauri()) return;
  const w = win();
  const scale = await w.scaleFactor();
  const size = r ? new PhysicalSize(Math.round(r.w), Math.round(r.h)) : new PhysicalSize(Math.round(fallback.w * scale), Math.round(fallback.h * scale));
  await w.setSize(size);
}

export async function currentRect(): Promise<Rect | null> {
  if (!isTauri()) return null;
  const w = win();
  const [p, s] = await Promise.all([w.outerPosition(), w.outerSize()]);
  return { x: p.x, y: p.y, w: s.width, h: s.height };
}

export async function onMoveOrResize(cb: () => void): Promise<() => void> {
  if (!isTauri()) return () => {};
  const w = win();
  const a = await w.onMoved(cb);
  const b = await w.onResized(cb);
  return () => { a(); b(); };
}

export const showWindow = async () => { if (isTauri()) { await win().show(); await win().setAlwaysOnTop(true); } };
export const hideWindow = async () => { if (isTauri()) await win().hide(); };
export const isVisible = async () => (isTauri() ? win().isVisible() : true);
export const closeWindow = async () => { if (isTauri()) await win().close(); else window.close(); };
export const setResizable = async (v: boolean) => { if (isTauri()) await win().setResizable(v); };
export const startResize = async () => { if (isTauri()) await win().startResizeDragging('SouthEast'); };
