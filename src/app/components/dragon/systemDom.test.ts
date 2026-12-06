import { describe, expect, it } from 'vitest';
import { placeSystemWindow, type WindowPlacing } from './systemDom';

const P: WindowPlacing = { prefer: 'beside', gap: 36, faceGap: 16, margin: 12, top: 76 };
const WINDOW = { width: 340, height: 330 };
const DESKTOP = { width: 1483, height: 812 };
const PHONE = { width: 390, height: 844 };

describe('placeSystemWindow', () => {
  it('puts the window beside the palm, toward the middle of the screen, level with it', () => {
    // His palm on the right of a desktop: the window to its left.
    const at = placeSystemWindow({ x: 1190, y: 420 }, WINDOW, DESKTOP, P);
    expect(at.left).toBe(1190 - 36 - 340);
    expect(at.top).toBe(420 - 330 / 2);
    // On the left of the screen: to its right.
    expect(placeSystemWindow({ x: 300, y: 420 }, WINDOW, DESKTOP, P).left).toBe(300 + 36);
  });

  it('keeps it under the navigation bar and inside the screen', () => {
    // A palm high on the screen (the ARISE hand): the window slides down under the bar.
    const at = placeSystemWindow({ x: 1190, y: 120 }, WINDOW, DESKTOP, P);
    expect(at.top).toBe(76);
    const low = placeSystemWindow({ x: 1190, y: 800 }, WINDOW, DESKTOP, P);
    expect(low.top + WINDOW.height).toBe(DESKTOP.height - 12);
  });

  it('goes above the palm where it is preferred and fits, centred on it', () => {
    const at = placeSystemWindow({ x: 1190, y: 520 }, WINDOW, DESKTOP, { ...P, prefer: 'above' });
    expect(at).toEqual({ left: 1190 - 340 / 2, top: 520 - 36 - 330 });
    // No room above: beside it instead.
    expect(placeSystemWindow({ x: 1190, y: 300 }, WINDOW, DESKTOP, { ...P, prefer: 'above' }).left).toBe(1190 - 36 - 340);
  });

  it('on a phone, where it cannot go beside, goes above the palm, or below a high one, inside the screen', () => {
    const above = placeSystemWindow({ x: 200, y: 600 }, WINDOW, PHONE, P);
    expect(above.top).toBe(600 - 36 - 330);
    expect(above.left).toBeGreaterThanOrEqual(12);
    expect(above.left + WINDOW.width).toBeLessThanOrEqual(PHONE.width - 12);
    const below = placeSystemWindow({ x: 200, y: 200 }, WINDOW, PHONE, P);
    expect(below.top).toBe(200 + 36);
  });

  it('centres a window wider than the screen allows on its left margin, never off the left edge', () => {
    const at = placeSystemWindow({ x: 160, y: 600 }, { width: 400, height: 300 }, { width: 360, height: 700 }, P);
    expect(at.left).toBe(12);
  });

  // The ARISE hand, high on the right of a wide screen, just beside his face.
  const WIDE = { width: 1920, height: 1080 };
  const TALL = { width: 340, height: 404 };
  const palm = { x: 1575, y: 190 };
  const face = { x: 1505, y: 165, r: 62 };
  const overlaps = (at: { left: number; top: number }, size: typeof TALL) =>
    at.left < face.x + face.r && at.left + size.width > face.x - face.r && at.top < face.y + face.r && at.top + size.height > face.y - face.r;

  it('goes on past his face when it lies between the palm and the window', () => {
    expect(overlaps(placeSystemWindow(palm, TALL, WIDE, P), TALL)).toBe(true);
    const at = placeSystemWindow(palm, TALL, WIDE, P, face);
    expect(at).toEqual({ left: face.x - face.r - 16 - 340, top: 76 });
    expect(overlaps(at, TALL)).toBe(false);
    // A face away from the window's side changes nothing.
    expect(placeSystemWindow(palm, TALL, WIDE, P, { x: 1700, y: 165, r: 62 })).toEqual(placeSystemWindow(palm, TALL, WIDE, P));
  });

  it('above the palm, moves along the screen off his face, to the side the palm is on', () => {
    const low = { x: 1300, y: 760 };
    const nearFace = { x: 1250, y: 500, r: 62 };
    const at = placeSystemWindow(low, WINDOW, WIDE, { ...P, prefer: 'above' }, nearFace);
    expect(at).toEqual({ left: nearFace.x + nearFace.r + 16, top: 760 - 36 - 330 });
  });
});
