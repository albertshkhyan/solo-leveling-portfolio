import type { PathFrame } from './path';

/**
 * What the Experience section's page and its 3D stage share, without the stage re-rendering: the
 * layout the page measured, the role pointed at or focused, and when each role came into view. The
 * stage reads it every frame it draws; `version` changes with every change, so it knows to draw.
 */
export interface PathStore {
  /** How many roles the path has. */
  readonly count: number;
  frame(): PathFrame | null;
  setFrame(frame: PathFrame): void;
  /** The role pointed at or focused, or -1. */
  active(): number;
  setActive(i: number): void;
  /** Lets go of role `i`, if it is the one held. */
  release(i: number): void;
  /** Role `i`'s card (the stage floats it with its island), as the page renders it. */
  attach(i: number, card: HTMLElement | null): void;
  card(i: number): HTMLElement | null;
  /** When role `i` came into view (performance.now() ms; -Infinity: from the start), Infinity until it has. */
  revealedAt(i: number): number;
  reveal(i: number, ms: number): void;
  version(): number;
}

export function createPathStore(count: number): PathStore {
  let frame: PathFrame | null = null;
  let active = -1;
  let version = 0;
  const revealed = new Array<number>(count).fill(Infinity);
  const cards = new Array<HTMLElement | null>(count).fill(null);
  return {
    count,
    frame: () => frame,
    setFrame(next) {
      frame = next;
      version++;
    },
    active: () => active,
    setActive(i) {
      if (active === i) return;
      active = i;
      version++;
    },
    release(i) {
      if (active !== i) return;
      active = -1;
      version++;
    },
    attach(i, card) {
      if (i >= 0 && i < count) cards[i] = card;
    },
    card: (i) => cards[i] ?? null,
    revealedAt: (i) => revealed[i] ?? Infinity,
    reveal(i, ms) {
      if (i < 0 || i >= count || revealed[i] !== Infinity) return;
      revealed[i] = ms;
      version++;
    },
    version: () => version,
  };
}
