/**
 * Timing for the dragon's entrance, landing and the "ARISE" shadow extraction.
 * All times are seconds of scene time. Pure functions so the beats can be tuned and
 * tested without a WebGL context.
 */

export const INTRO = {
  /** Fire breath on the way in: it breathes in, then a jet of flame between these two times. */
  fireStart: 2.33,
  fireEnd: 3.33,
  /** Storm fades up from black. */
  fadeIn: 0.6,
  /** Lightning strikes that reveal the approaching silhouette. */
  flashes: [0.5, 1.6] as readonly number[],
  /** Flight along the arc, from a silhouette above the horizon to just above the ground. */
  flightStart: 0.05,
  /** Back-winging brake before touchdown. */
  flareStart: 3.6,
  /** Touchdown behind the character. */
  landAt: 4.5,
  /** Wings settle from the flare into the partly-open stance. */
  settleDuration: 0.6,
  /** Head rises above the character after the impact. */
  loomStart: 4.7,
  loomEnd: 5.5,
  /** Whether it roars once after landing (the summon button always roars), and when. */
  roar: false,
  roarAt: 5.3,
  /** After touchdown the wings stay spread for a beat (through the roar), then fold into the guard pose. */
  foldStart: 5.15,
  foldEnd: 6.0,
  /** How far open the wings are held before they fold: 0 = already folded, 1 = the full landing flare. */
  spread: 0.7,
  /** While braking, this much of the wing-beat stays in the flare, so it back-flaps instead of gliding. */
  flareFlap: 0.3,
} as const;

/**
 * The jaw roar authored in Blender (scripts/blender/jaw_roar.py): 40 frames at 24 fps, mouth
 * closed → open 38° at frame 20 → closed, with a 6° head lift. Angles are local X rotations in the
 * model's own bone space (Blender and the GLB agree for this rig).
 */
export const ROAR = {
  duration: 40 / 24,
  /** Jaw angle with the teeth interlocked (jaw_roar.py: teeth contact + 10°), glTF local X. */
  closedJawDeg: -10.5,
  openDeg: 38,
  headLiftDeg: 6,
  /** Head swings to the side so the open jaw reads in profile instead of toward the viewer. */
  turnDeg: 38,
} as const;

export const SUMMON = {
  roarAt: 0.15,
  /** Matches the ARISE word in the audio (HeroSection's ARISE_AUDIO_TIMESTAMP_S). */
  flashAt: 0.95,
  shadowStart: 0.55,
  shadowEnd: 2.1,
} as const;

/** Scene time at which the entrance is over: where reduced-motion, returning and skipping visitors start. */
export const SETTLED_TIME = Math.max(INTRO.loomEnd + 0.5, INTRO.foldEnd);

export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Progress along the flight path (0..1) at time t. Fast in world terms while far away (it still
 * reads as slow on screen), then a long deceleration into the landing.
 */
export function flightProgress(t: number): number {
  const x = clamp01((t - INTRO.flightStart) / (INTRO.landAt - INTRO.flightStart));
  return 1 - Math.pow(1 - x, 2.2);
}

/**
 * How far the mouth is open (0..1) during a roar that started `local` seconds ago. Matches the
 * Blender keys: Bezier with flat handles at closed and open, i.e. an ease in/out both ways.
 */
export function roarOpenness(local: number): number {
  if (local <= 0 || local >= ROAR.duration) return 0;
  return (1 - Math.cos((2 * Math.PI * local) / ROAR.duration)) / 2;
}

/**
 * How far the head is turned aside (0..1) during a roar: it leads the jaw, holds while the mouth is
 * open, and eases back just after it closes.
 */
export function roarTurn(local: number): number {
  const d = ROAR.duration;
  return smoothstep(-0.2, d * 0.35, local) * (1 - smoothstep(d * 0.7, d + 0.45, local));
}

/** Sharp lightning flash with a short flicker, in [0, 1]. */
export function flashEnvelope(t: number, at: number): number {
  const local = t - at;
  if (local < 0 || local > 0.6) return 0;
  const main = Math.exp(-local * 9);
  const flicker = local > 0.12 && local < 0.2 ? 0.7 : 0;
  return Math.min(1, main + flicker);
}

const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/**
 * Storm lightning after the entrance: strikes `min`..`max` seconds apart at random, each with a
 * short flicker; now and then (`doubleChance`) a second, plain flash follows a third of a second
 * later. Never more than three flashes in any one second.
 */
export function ambientFlash(t: number, min = 1, max = 3, doubleChance = 0.25): { amount: number; seed: number } {
  if (t < INTRO.loomEnd) return { amount: 0, seed: 0 };
  const window = (min + max) / 2;
  const jitter = (max - min) / 2;
  const now = Math.floor(t / window);
  let amount = 0;
  let seed = 0;
  // A strike can still be fading when the next window starts.
  for (let k = Math.max(0, now - 1); k <= now; k++) {
    const at = k * window + hash(k) * jitter;
    if (at < INTRO.loomEnd) continue;
    const strength = 0.5 + 0.5 * hash(k + 7);
    const first = flashEnvelope(t, at) * strength;
    const local = t - at - 0.35;
    const second = hash(k + 19) < doubleChance && local >= 0 && local < 0.6 ? Math.exp(-local * 9) * strength * 0.8 : 0;
    if (first > amount) {
      amount = first;
      seed = k * 2;
    }
    if (second > amount) {
      amount = second;
      seed = k * 2 + 1;
    }
  }
  return { amount, seed };
}

/** How the wing clips are mixed over the entrance (weights sum to 1). */
export function wingWeights(t: number, reducedMotion: boolean): { flap: number; flare: number; stand: number } {
  if (reducedMotion) return { flap: 0, flare: 0, stand: 1 };
  const stand = smoothstep(INTRO.landAt, INTRO.landAt + INTRO.settleDuration, t);
  const flare = smoothstep(INTRO.flareStart, INTRO.flareStart + 0.6, t) * (1 - stand) * (1 - INTRO.flareFlap);
  return { flap: Math.max(0, 1 - flare - stand), flare, stand };
}

/** 0..1: how far the landed wings have folded from spread into the guard pose. */
export function wingFold(t: number, reducedMotion: boolean): number {
  if (reducedMotion) return 1;
  const x = clamp01((t - INTRO.foldStart) / (INTRO.foldEnd - INTRO.foldStart));
  return x * x * x * (x * (x * 6 - 15) + 10); // smootherstep: a slow start and a soft stop
}

/**
 * Camera dolly over the entrance, in world units along its view axis (+ = pulled back): eases back
 * as the dragon comes in, pushes forward again to meet the landing, and is 0 from touchdown on.
 */
export function introDolly(t: number): number {
  const x = clamp01(t / INTRO.landAt);
  return Math.sin(Math.PI * Math.pow(x, 0.6)) ** 2;
}

/**
 * An occasional idle move, at random moments `min`..`max` seconds apart on average: either a look
 * toward the character (`kind` 0) or a slight tilt of the head (`kind` 1). `amount` eases 0 → 1 → 0
 * over about 3.5 s. `since` is seconds since the intro settled.
 */
export function idleMove(since: number, min: number, max: number): { amount: number; kind: 0 | 1 } {
  if (since < 0 || max <= 0) return { amount: 0, kind: 0 };
  const window = Math.max(max, 4);
  const k = Math.floor(since / window);
  const x = since - k * window;
  const start = hash(k + 3) * Math.max(0, Math.min(window - min, window - 3.6));
  const amount = smoothstep(start, start + 0.9, x) * (1 - smoothstep(start + 2.4, start + 3.5, x));
  return { amount, kind: hash(k + 11) > 0.5 ? 1 : 0 };
}

/** Scroll fly-away, from 0 (standing) to 1 (gone): the wings open first, then it lifts off. */
export function flyAway(progress: number): { wings: number; lift: number } {
  const p = clamp01(progress);
  return { wings: smoothstep(0, 0.35, p), lift: smoothstep(0.15, 1, p) ** 2 };
}

/** Eye glow multiplier while idling: a slow smoulder with a quick blink every `every` seconds. */
export function eyeGlow(t: number, every: number): number {
  const smoulder = 0.9 + 0.15 * Math.sin(t * 1.3);
  if (every <= 0) return smoulder;
  const x = t % every;
  const shut = smoothstep(0, 0.07, x) * (1 - smoothstep(0.12, 0.26, x));
  return smoulder * (1 - 0.9 * shut);
}

/**
 * The fire breath on the way in. `inhale` swells over the 0.7 s before the flame (chest out, glow
 * building) and lets go as it starts; `fire` is the jet itself; `smoke` trails for a second after.
 */
export function fireBreath(t: number): { inhale: number; fire: number; smoke: number } {
  const { fireStart: a, fireEnd: b } = INTRO;
  if (b <= a) return { inhale: 0, fire: 0, smoke: 0 };
  const fire = smoothstep(a, a + 0.2, t) * (1 - smoothstep(b - 0.25, b, t));
  const inhale = smoothstep(a - 0.7, a - 0.05, t) * (1 - smoothstep(a, a + 0.5, t));
  const smoke = t < b - 0.1 ? 0 : smoothstep(b - 0.1, b + 0.1, t) * (1 - smoothstep(b + 0.4, b + 1.1, t));
  return { inhale, fire, smoke };
}

/** Wing-beat frequency in Hz: about one heavy beat a second, harder while braking. */
export function flapRate(t: number): number {
  return 0.8 + 0.3 * smoothstep(INTRO.flareStart - 1.2, INTRO.flareStart, t);
}

/** Vertical body offset after touchdown (fraction of wingspan): a heavy dip, then recovery. */
export function landingDip(t: number): number {
  const x = t - INTRO.landAt;
  if (x <= 0) return 0;
  return -0.035 * Math.exp(-x * 4.2) * Math.sin(Math.min(x * 9, Math.PI * 1.5));
}

/** 0..1 shock of the impact, decaying over ~1 s. */
export function impactEnvelope(t: number): number {
  const x = t - INTRO.landAt;
  return x < 0 ? 0 : Math.exp(-x * 3.2);
}
