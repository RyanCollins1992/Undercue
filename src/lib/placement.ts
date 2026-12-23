// Pure window-placement maths for Meeting Mode (no Tauri imports; unit tested).
import type { MeetingAnchor, Rect } from '../model';

/** A monitor in physical pixels. */
export interface MonitorBox { x: number; y: number; w: number; h: number; scale: number }

/**
 * Meeting Mode placement: puts the window just under a webcam at the top of the
 * chosen monitor (centre, left or right), so your eyes stay near the camera.
 * Pure function (unit tested); sizes are logical pixels, the result is physical.
 */
export function placeRect(anchor: MeetingAnchor, m: MonitorBox, size: { w: number; h: number }): Rect {
  const w = Math.round(Math.min(size.w * m.scale, m.w - 16 * m.scale));
  const h = Math.round(Math.min(size.h * m.scale, m.h * 0.6));
  const top = m.y + Math.round(10 * m.scale);
  const side = Math.round(m.w * 0.06);
  const x = anchor === 'top-left' ? m.x + side
    : anchor === 'top-right' ? m.x + m.w - w - side
    : m.x + Math.round((m.w - w) / 2);
  return { x, y: top, w, h };
}

/** Centred on a monitor, shrunk to fit it. Size is logical, the result physical. */
export function centreRect(m: MonitorBox, size: { w: number; h: number }): Rect {
  const w = Math.round(Math.min(size.w * m.scale, m.w));
  const h = Math.round(Math.min(size.h * m.scale, m.h));
  return { x: m.x + Math.round((m.w - w) / 2), y: m.y + Math.round((m.h - h) / 2), w, h };
}

/** Enough of the window's top bar is on a connected monitor to see it and drag it. */
export function isReachable(r: Rect, monitors: MonitorBox[]): boolean {
  return monitors.some(m => {
    const ix = Math.min(r.x + r.w, m.x + m.w) - Math.max(r.x, m.x);
    const iy = Math.min(r.y + 40, m.y + m.h) - Math.max(r.y, m.y);
    return ix >= 80 && iy >= 20;
  });
}

/** Checks in a row before a window counts as lost. A docked monitor can take a few seconds to return after waking. */
export const LOST_AFTER = 3;

/** Where the window was with nothing showing, and for how many checks in a row. */
export interface LostTrack { rect: Rect; checks: number }

/** Practically nothing of the window is on any monitor. One parked at a screen edge still shows. */
function isGone(r: Rect, monitors: MonitorBox[]): boolean {
  return !monitors.some(m =>
    Math.min(r.x + r.w, m.x + m.w) - Math.max(r.x, m.x) >= 40 &&
    Math.min(r.y + r.h, m.y + m.h) - Math.max(r.y, m.y) >= 40);
}

/**
 * One check of where the window is; pass the result to the next check. Returns
 * null whenever the window is fine, and starts again if it moved (it is being
 * dragged). Right after waking, Windows can report no monitors for a moment, and
 * it parks minimised windows at -32000: neither means the window is lost.
 */
export function trackLost(last: LostTrack | null, now: Rect, monitors: MonitorBox[]): LostTrack | null {
  if (!monitors.length || now.x <= -32000 || now.y <= -32000 || !isGone(now, monitors)) return null;
  const l = last?.rect;
  const still = !!l && l.x === now.x && l.y === now.y && l.w === now.w && l.h === now.h;
  return { rect: now, checks: still ? last!.checks + 1 : 1 };
}

export const isLost = (t: LostTrack | null): boolean => !!t && t.checks >= LOST_AFTER;
