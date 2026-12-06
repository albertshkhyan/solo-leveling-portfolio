/**
 * The Projects carousel: the projects on a ring, one card in the middle and its neighbours to either
 * side, smaller; the rest wait just past them, unseen. It turns round (the last project's neighbour
 * is the first). The row is placed by one number, where it is on the ring: a whole number when it
 * rests on a card, between two while it moves, and any size (it counts on round the ring).
 */

export interface CoverflowLayout {
  /** The middle card's size: its design size times this. */
  scale: number;
  /** Its neighbours' size, a share of the middle card's. */
  sideScale: number;
  /** How many neighbours show to each side. */
  reach: number;
  /** Between two cards (CSS px). */
  gap: number;
}

/**
 * Wide screens show two neighbours a side, with the arrows just past them; narrower ones one, and on
 * a tablet or phone they peek in at the edges.
 */
export function layoutFor(viewportWidth: number, cardWidth: number): CoverflowLayout {
  if (viewportWidth >= 1600) return { scale: 1.12, sideScale: 0.7, reach: 2, gap: 26 };
  if (viewportWidth >= 1440) return { scale: 1.04, sideScale: 0.68, reach: 2, gap: 22 };
  if (viewportWidth >= 1280) return { scale: 0.96, sideScale: 0.64, reach: 2, gap: 18 };
  if (viewportWidth >= 1180) return { scale: 0.9, sideScale: 0.6, reach: 2, gap: 14 };
  if (viewportWidth >= 640) return { scale: 0.94, sideScale: 0.74, reach: 1, gap: 24 };
  return { scale: Math.max(0.6, Math.min(0.86, (viewportWidth - 70) / cardWidth)), sideScale: 0.6, reach: 1, gap: 12 };
}

/** Card `i`'s place from `at` (the row's place on the ring of `count`): + to the right, the short way round. */
export function ringOffset(i: number, at: number, count: number): number {
  const d = (((i - at) % count) + count) % count;
  return d > count / 2 ? d - count : d;
}

/** `n` on the ring: 0 to count - 1. */
export function wrap(n: number, count: number): number {
  return ((Math.round(n) % count) + count) % count;
}

/** CSS px from the middle card's centre to its neighbour's. */
export function stepPx(layout: CoverflowLayout, cardWidth: number): number {
  const middle = cardWidth * layout.scale;
  return middle / 2 + layout.gap + (middle * layout.sideScale) / 2;
}

export interface Slot {
  /** Its centre's distance from the stage's (CSS px, + to the right). */
  x: number;
  scale: number;
  opacity: number;
  /** Nearer the middle draws over further out. */
  z: number;
}

/**
 * Where a card `offset` places from the middle stands (fractional while the row moves): it grows to
 * the middle card's size as it comes in to the middle, and fades out past the last neighbour shown,
 * waiting a place further on.
 */
export function slotFor(offset: number, layout: CoverflowLayout, cardWidth: number): Slot {
  const a = Math.min(Math.abs(offset), layout.reach + 1);
  const side = cardWidth * layout.scale * layout.sideScale;
  const first = stepPx(layout, cardWidth);
  const out = a <= 1 ? a * first : first + (a - 1) * (side + layout.gap);
  const near = Math.min(a, 1);
  return {
    x: Math.sign(offset) * out,
    scale: layout.scale * (1 - near * (1 - layout.sideScale)),
    opacity: Math.max(0, Math.min(1, layout.reach + 1 - a)),
    z: Math.round(100 - a * 10),
  };
}

/**
 * How many cards the row moves on when the finger lets go after dragging it `dragPx` (+ to the right)
 * at `velocity` (CSS px per ms): as far as it was dragged, rounded; a short drag (past a fifth of a
 * card) or a flick moves it on by one, the drag's way. At most `max` either way.
 */
export function releaseSteps(dragPx: number, velocity: number, step: number, max: number): number {
  const moved = -dragPx / Math.max(1, step);
  let steps = Math.round(moved);
  const flick = Math.abs(velocity) >= 0.3 ? -Math.sign(velocity) : 0;
  if (flick !== 0 && Math.sign(steps) !== flick) steps = flick;
  else if (steps === 0 && Math.abs(moved) >= 0.2) steps = Math.sign(moved);
  return Math.max(-max, Math.min(max, steps));
}
