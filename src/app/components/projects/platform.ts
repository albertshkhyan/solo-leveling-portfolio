/**
 * The platform each project's card floats above: the Runestone Reliquary (public/models/projects/
 * reliquary.glb, from scripts/models/prepare-env.mjs), turning slowly, its runes lit in the
 * project's colour. One canvas draws every card's platform (PlatformStage.tsx), seen from a little
 * above with no perspective, so it lines up with the cards (plain HTML) at any size: the numbers
 * here are shared by both.
 */
export const PLATFORM = {
  url: `${import.meta.env.BASE_URL}models/projects/reliquary.glb?v=1`,
  /** Its diameter under a card at the card's design size (CSS px). The model's is 1. */
  diameter: 232,
  /** Its height, a share of its diameter (the model's). */
  height: 0.4945,
  /** How far above the platforms the view looks down (degrees). */
  elevation: 18,
  /** Seconds a platform takes to turn once. */
  turn: 40,
  /** How high the card floats above its platform's top (design px), and how far it rises and falls. */
  hover: 36,
  bob: 7,
  /** Seconds a rise and fall takes. */
  bobPeriod: 4.6,
  /** Its shadow on the ground: this many of its diameters across. */
  shadow: 1.5,
} as const;

const RAD = Math.PI / 180;
/** The view's slant: what a height and a depth on the platform come to on the page. */
export const VIEW = { cos: Math.cos(PLATFORM.elevation * RAD), sin: Math.sin(PLATFORM.elevation * RAD) };

export interface PlatformBox {
  /** Its top's centre, below the floating card (design px from the card's top). */
  top: number;
  /** Its base's centre: where it, and the card above it, meet the ground. */
  stand: number;
  /** Its front rim on the ground: its lowest point. */
  bottom: number;
  /** Above the ground, up to its top's back rim: its whole height on the page. */
  rise: number;
  radius: number;
}

/** The platform in a card's box, under a frame `frameHeight` tall (design px). */
export function platformIn(frameHeight: number): PlatformBox {
  const radius = PLATFORM.diameter / 2;
  const height = PLATFORM.diameter * PLATFORM.height * VIEW.cos;
  const top = frameHeight + PLATFORM.hover;
  const stand = top + height;
  return { top, stand, bottom: stand + radius * VIEW.sin, rise: height + radius * VIEW.sin, radius };
}

/**
 * The canvas's band about the ground line, for platforms drawn at `scale` (the middle card's): up
 * to its top's back rim, and down to its shadow's front (CSS px, with `pad` to spare).
 */
export function bandAbout(scale: number, pad = 8): { above: number; below: number } {
  const { rise } = platformIn(0);
  return {
    above: Math.ceil(rise * scale + pad),
    below: Math.ceil(((PLATFORM.diameter * PLATFORM.shadow) / 2) * VIEW.sin * scale + pad),
  };
}

/**
 * The time the cards float and their platforms turn by (ms, as performance.now()): it stands still
 * while it is held (a device is off its card, before the viewer), and goes on from there when let
 * go, so nothing jumps.
 */
export function createFloatClock() {
  let held = 0;
  let since: number | null = null;
  return {
    now(ms = performance.now()): number {
      return ms - held - (since === null ? 0 : ms - since);
    },
    hold(ms = performance.now()): void {
      if (since === null) since = ms;
    },
    release(ms = performance.now()): void {
      if (since === null) return;
      held += ms - since;
      since = null;
    },
  };
}

/** The carousel's clock (one carousel on the page). */
export const floatClock = createFloatClock();

/** How far up a card has floated (0 to PLATFORM.bob, design px) at `ms` (floatClock's time), with its own `phase`. */
export function bobAt(ms: number, phase: number): number {
  return PLATFORM.bob * (0.5 - 0.5 * Math.cos((2 * Math.PI * ms) / 1000 / PLATFORM.bobPeriod + phase));
}

/** Each project's own phase, so the cards and platforms do not move in step. */
export function phaseOf(index: number): number {
  return index * 2.39996;
}
