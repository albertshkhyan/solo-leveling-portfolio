/**
 * The System's profile window on the page (SystemProfileWindow.tsx), which the scene places each frame
 * beside his palm (Character.tsx). The page keeps the window's element and its size here; the scene
 * sets the element's transform (its top-left corner, CSS px over the scene's canvas) and `--palm-x` /
 * `--palm-y` (where his palm shows, from that corner: the window materialises out of it).
 */
export interface SystemDom {
  window: HTMLElement | null;
  /** The window's size (CSS px), kept by the page as it changes, so the scene never measures it. */
  size: { width: number; height: number };
}

export function createSystemDom(): SystemDom {
  return { window: null, size: { width: 0, height: 0 } };
}

export interface WindowPlacing {
  /** Where it goes first: beside the palm (toward the middle of the screen), or above it. */
  prefer: 'beside' | 'above';
  /** CSS px between the palm and the window. */
  gap: number;
  /** CSS px between his face and the window. */
  faceGap: number;
  /** CSS px kept inside the screen's left, right and bottom edges. */
  margin: number;
  /** CSS px kept clear at the top of the screen (the navigation bar). */
  top: number;
}

interface Point {
  x: number;
  y: number;
}

/** His face on the screen: its middle, and how far around it to keep clear (CSS px). */
export interface Face extends Point {
  r: number;
}

interface Size {
  width: number;
  height: number;
}

/**
 * Where the window's top-left corner goes (CSS px) for a palm showing at `palm` on a `screen`:
 * beside the palm, toward the middle of the screen and level with it, or above it, centred on it;
 * whichever is preferred, if it fits, else the other; failing both (a narrow phone, the palm high),
 * below it. Never over his `face` where it can be helped (beside, it moves on past it; above or
 * below, along the screen away from it), and always inside the screen, under the navigation bar.
 */
export function placeSystemWindow(palm: Point, size: Size, screen: Size, P: WindowPlacing, face?: Face): { left: number; top: number } {
  const w = size.width;
  const h = size.height;
  const clampX = (x: number) => Math.min(Math.max(x, P.margin), Math.max(P.margin, screen.width - P.margin - w));
  const clampY = (y: number) => Math.min(Math.max(y, P.top), Math.max(P.top, screen.height - P.margin - h));
  const fits = (left: number) => left >= P.margin && left + w <= screen.width - P.margin;
  const covers = (left: number, top: number) =>
    face !== undefined && left < face.x + face.r && left + w > face.x - face.r && top < face.y + face.r && top + h > face.y - face.r;
  // Along the screen off his face, to the side of it the palm is on.
  const offFace = (left: number, top: number) => {
    if (!face || !covers(left, top)) return left;
    return face.x <= palm.x ? Math.max(left, face.x + face.r + P.faceGap) : Math.min(left, face.x - face.r - P.faceGap - w);
  };

  const toLeft = palm.x > screen.width / 2;
  const besideTop = clampY(palm.y - h / 2);
  let besideLeft = toLeft ? palm.x - P.gap - w : palm.x + P.gap;
  if (face && covers(besideLeft, besideTop)) {
    besideLeft = toLeft ? Math.min(besideLeft, face.x - face.r - P.faceGap - w) : Math.max(besideLeft, face.x + face.r + P.faceGap);
  }
  const beside = fits(besideLeft) ? { left: besideLeft, top: besideTop } : null;
  const aboveTop = palm.y - P.gap - h;
  const aboveLeft = offFace(clampX(palm.x - w / 2), aboveTop);
  const above = aboveTop >= P.top && fits(aboveLeft) && !covers(aboveLeft, aboveTop) ? { left: aboveLeft, top: aboveTop } : null;

  const first = P.prefer === 'beside' ? beside : above;
  const second = P.prefer === 'beside' ? above : beside;
  const belowTop = clampY(palm.y + P.gap);
  return first ?? second ?? { left: clampX(offFace(clampX(palm.x - w / 2), belowTop)), top: belowTop };
}
