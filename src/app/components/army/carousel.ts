/**
 * Phones: the army as a carousel behind the character (ShadowArmy places it, ArmyOverlay drives it).
 * The summon in front stands behind him, taller than he is, so it shows over his shoulders; its
 * neighbours stand to either side, smaller and further back, partly off the screen; the rest wait
 * beyond the screen's edges. A swipe drags the row under the finger and lets it settle on the next
 * summon; the arrows and the dots step it.
 *
 * A place is across the screen (a share of its width, from its middle: + to the right), how far back
 * (times his distance from the camera), and how big: its height on the screen (a share of his) and,
 * for the wide ones, its width at most (a share of the screen's).
 */
export const CAROUSEL = {
  /** The neighbours' distance from the middle (share of the screen's width), and each further one's past them. */
  spacing: 0.37,
  farSpacing: 0.6,
  /** How far back: the one in front, then its neighbours (times his distance). */
  depth: [1.45, 1.8],
  /**
   * How tall on the screen (share of his height): the one in front, then its neighbours. The one in
   * front is a good deal taller than he is, so even a slim one shows over his head and shoulders.
   */
  height: [1.35, 0.9],
  /**
   * How wide at most (share of the screen's width): the one in front, then its neighbours. The one in
   * front is sized by its height alone: the widest of them (the Warlord's shield and mace) is under
   * twice a tall phone's width, so its wings and weapons pass the screen's edges rather than shrink
   * it down behind him. A neighbour is kept narrower, so a wide one does not reach in behind the one
   * in front.
   */
  width: [2, 0.7],
  /** Drawn out to this many places from the front: past it a summon is off the screen, even at its widest. */
  reach: 1.85,
  /** A drag of this share of a step, or a flick this fast (CSS px per ms), moves on by one. */
  threshold: 0.2,
  flick: 0.3,
  /** How far past either end the row gives under the finger (in summons, never reached). */
  overscroll: 0.3,
} as const;

type Carousel = typeof CAROUSEL;

export interface CarouselPlace {
  /** Across the screen: a share of its width from its middle. */
  x: number;
  /** Times his distance from the camera. */
  depth: number;
  /** Its height on the screen, as a share of his. */
  height: number;
  /** Its widest on the screen, as a share of the screen's width. */
  width: number;
  /** 1 in front, 0 from a neighbour's place on. */
  front: number;
  /** Near enough to the front to be drawn. */
  shown: boolean;
}

const mix = (r: readonly number[], k: number) => r[0] + (r[1] - r[0]) * k;

/** Where a summon stands, `offset` places from the one in front (negative: to the left). */
export function carouselPlace(offset: number, C: Carousel = CAROUSEL): CarouselPlace {
  const a = Math.abs(offset);
  const near = Math.min(1, a);
  const x = Math.sign(offset) * (near * C.spacing + Math.max(0, a - 1) * C.farSpacing);
  return { x, depth: mix(C.depth, near), height: mix(C.height, near), width: mix(C.width, near), front: 1 - near, shown: a <= C.reach };
}

/** The summon in front when the army has risen: `lead` (Igris, the first of the shadows) if there is one, else the middle one. */
export function carouselStart(count: number, lead: number): number {
  if (lead >= 0 && lead < count) return lead;
  return Math.max(0, Math.floor((count - 1) / 2));
}

/** CSS px a finger moves the row by one summon, on a screen this wide. */
export function carouselStepPx(width: number, C: Carousel = CAROUSEL): number {
  return Math.max(1, C.spacing * width);
}

/**
 * Where the row is with the finger `dragPx` (+ to the right) from summon `index`: an index, between
 * summons while it moves. Past either end it gives a little, less and less.
 */
export function carouselDragged(index: number, dragPx: number, stepPx: number, count: number, C: Carousel = CAROUSEL): number {
  const at = index - dragPx / Math.max(1, stepPx);
  const last = Math.max(0, count - 1);
  const give = (over: number) => C.overscroll * (1 - Math.exp(-over / C.overscroll));
  if (at < 0) return -give(-at);
  if (at > last) return last + give(at - last);
  return at;
}

/**
 * The summon the row settles on when the finger lets go: as far as it was dragged, rounded; a short
 * drag (past `threshold` of a step) or a flick (at least `flick` px per ms, + to the right) moves on
 * by one, the flick's way. Never past either end.
 */
export function carouselRelease(index: number, dragPx: number, velocity: number, stepPx: number, count: number, C: Carousel = CAROUSEL): number {
  const moved = -dragPx / Math.max(1, stepPx);
  let steps = Math.round(moved);
  const flick = Math.abs(velocity) >= C.flick ? -Math.sign(velocity) : 0;
  if (flick !== 0 && Math.sign(steps) !== flick) steps = flick;
  else if (steps === 0 && Math.abs(moved) >= C.threshold) steps = Math.sign(moved);
  return Math.min(Math.max(index + steps, 0), Math.max(0, count - 1));
}
