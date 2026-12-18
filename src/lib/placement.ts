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

