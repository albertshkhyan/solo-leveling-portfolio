import { SCREEN_SIZE, type DeviceKind } from './devices';
import type { ViewRect } from './focusPose';

/**
 * Where a device is brought before the viewer: the area it is fitted into (room left above for the
 * close button, below for its caption), and the size its screen is laid out at there, so what it
 * shows reads at the scale it is shown at. Plain numbers (no three.js): the page and the 3D stage
 * share them.
 */

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Phones and narrow tablets: a tighter frame about the device. */
export const isNarrow = (width: number) => width < 640;

/** The area (CSS px) a device is fitted into in a `width` × `height` viewport. */
export function focusArea(kind: DeviceKind, width: number, height: number): ViewRect {
  const narrow = isNarrow(width);
  const top = narrow ? 64 : 76;
  const bottom = narrow ? 112 : 118;
  const side = narrow ? 14 : Math.max(40, width * 0.08);
  const most = kind === 'laptop' ? { width: 1240, height: 800 } : { width: 620, height: 880 };
  const w = Math.max(120, Math.min(width - side * 2, most.width));
  const h = Math.max(160, Math.min(height - top - bottom, most.height));
  return { left: (width - w) / 2, top: top + (height - top - bottom - h) / 2, width: w, height: h };
}

/** How large the screen's own layout is shown, at most and at least: below 1 it is scaled down to fit the glass. */
const SHOWN = { laptop: [0.62, 0.86], phone: [0.72, 0.9] } as const;

/**
 * The size (CSS px) a screen is laid out at before the viewer, its glass shown `glass` CSS px: as
 * near its glass's size as reads, within a laptop's 480 to 1200 px of page, or a phone's 600 to 900
 * px of app (the glass's proportions).
 */
export function screenDesign(kind: DeviceKind, glass: { width: number; height: number }): { width: number; height: number } {
  const aspect = SCREEN_SIZE[kind].width / SCREEN_SIZE[kind].height;
  const [least, most] = SHOWN[kind];
  if (kind === 'laptop') {
    const width = Math.round(clamp(glass.width / most, Math.min(480, glass.width / least), 1200));
    return { width, height: Math.round(width / aspect) };
  }
  const height = Math.round(clamp(glass.height / most, Math.min(600, glass.height / least), 900));
  return { width: Math.round(height * aspect), height };
}

/**
 * Where a device's screen is shown flat, without 3D (where the page cannot draw it): its glass's
 * proportions, as large as fits the device's area, centred in it.
 */
export function flatScreen(kind: DeviceKind, width: number, height: number): ViewRect {
  const area = focusArea(kind, width, height);
  const aspect = SCREEN_SIZE[kind].width / SCREEN_SIZE[kind].height;
  const w = Math.min(area.width, area.height * aspect);
  const h = w / aspect;
  return { left: area.left + (area.width - w) / 2, top: area.top + (area.height - h) / 2, width: w, height: h };
}
