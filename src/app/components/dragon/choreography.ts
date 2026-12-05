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

/**
 * The faint lightning while Summon is charged: a strike every `every` seconds (a range), each of
 * its own strength, all scaled by `charge` (0..1). Unlike the storm's own, it runs from time 0.
 */
export function chargeFlicker(t: number, charge: number, every: readonly [number, number]): { amount: number; seed: number } {
  if (charge <= 0) return { amount: 0, seed: 0 };
  const window = (every[0] + every[1]) / 2;
  const jitter = (every[1] - every[0]) / 2;
  const now = Math.floor(t / window);
  let amount = 0;
  let seed = 0;
  for (let k = now - 1; k <= now; k++) {
    const f = flashEnvelope(t, k * window + hash(k + 101) * jitter) * (0.4 + 0.6 * hash(k + 131));
    if (f > amount) {
      amount = f;
      seed = k;
    }
  }
  return { amount: amount * charge, seed };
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

/** Seconds into the summon of a frame of the summon video (30 fps, its first frame at 0). */
const videoFrame = (f: number) => (f - 1) / 30;

/**
 * Igris's rise, on the frames of the summon video (IGRIS_* in scripts/blender/summon.py), so the
 * live scene and the video play it on the same beats. Seconds since the summon started; the page
 * shows ARISE at 1 s.
 */
export const IGRIS_RISE = {
  /** The pool spreads at his feet (and its darkness comes up over the first 3 frames). */
  poolOpen: [videoFrame(22), videoFrame(34)] as const,
  /** He rises out of it, slow out of the pool, gathering speed, then settling. */
  rise: [videoFrame(30), videoFrame(74)] as const,
  /** After the rise, the shadow on him drains away over this long. */
  settle: 12 / 30,
  /** His eyes come on: a flash, then a steady glow. */
  eyesAt: videoFrame(70),
  /** The pool closes again, to a third of its size, and fades. */
  poolClose: [videoFrame(86), videoFrame(110)] as const,
  /** When the smoke and the sparks are born. */
  smoke: [videoFrame(26), videoFrame(82)] as const,
  motes: [videoFrame(22), videoFrame(88)] as const,
  /** Before that, his master's shadow reaches along the ground to where the pool opens. */
  reach: [videoFrame(13), videoFrame(28)] as const,
} as const;

export interface IgrisRiseState {
  /** How far under the ground he is: 1 = all of him (and a little more), 0 = standing on it. */
  sink: number;
  /** 0..1: how much of the shadow is still on him (the dark band and the line of light). */
  swallow: number;
  /** The pool: its size (fraction of its full radius) and how strongly it shows (0..1). */
  poolSize: number;
  pool: number;
  /** His eyes: 0..1 on, and 0..1 of the flash as they come on. */
  eyes: number;
  eyeFlare: number;
}

/** Where the rise is at `t` seconds since the summon started (before 0: not begun, he is under). */
export function igrisRise(t: number): IgrisRiseState {
  const R = IGRIS_RISE;
  const [r0, r1] = R.rise;
  const x = clamp01((t - r0) / (r1 - r0));
  const up = (1 - Math.cos(Math.PI * x)) / 2; // ease in and out (SINE in summon.py)
  const [p0, p1] = R.poolOpen;
  const [c0, c1] = R.poolClose;
  const open = smoothstep(p0, p1, t);
  const e = R.eyesAt;
  const eyes = smoothstep(e - 1 / 30, e + 2 / 30, t);
  return {
    sink: 1 - up,
    swallow: 1 - smoothstep(r1, r1 + R.settle, t),
    poolSize: 0.05 + 0.95 * open - 0.65 * smoothstep(c0, c1, t),
    pool: smoothstep(p0, p0 + 3 / 30, t) * (1 - smoothstep(c0, c1, t)),
    eyes,
    eyeFlare: eyes * (1 - smoothstep(e + 2 / 30, e + 10 / 30, t)),
  };
}

/**
 * A sweep of shadow passing up a still character (no skeleton): behind it he is in his next pose,
 * another model (Character.tsx). `up` is when it starts and ends, in seconds since the call; it runs
 * from under his feet to over his head (-0.25 to 1.2 of his height), so his whole figure is crossed.
 */
export interface PoseSweep {
  /** The sweep's height as a share of his height (below it he is in the next pose): under 0 and
   *  over 1 are off him either way; -1 while the next pose is not shown at all. */
  sweep: number;
  /** Whether any of the next pose shows. */
  posed: boolean;
  /** 0..1: how far the sweep has run. */
  progress: number;
}

export function poseSweep(t: number, up: readonly [number, number]): PoseSweep {
  const progress = smoothstep(up[0], up[1], t);
  const posed = t >= up[0];
  return { sweep: posed ? -0.25 + 1.45 * progress : -1, posed, progress };
}

/**
 * ARISE: the sweep into the summoning pose (public/models/jinwoo-arise.glb), in seconds since the
 * summon started: the page shows ARISE at 1 s, and the sweep ends on the flash then (SUMMON.flashAt).
 * He keeps the pose until he is clicked, which calls up the System.
 */
export const ARISE_POSE = {
  up: [0.4, 0.95] as const,
} as const;

export interface ArisePoseState extends PoseSweep {
  /** 0..1: how much his eyes flare: up with the sweep, then held. */
  flare: number;
}

export function arisePose(t: number): ArisePoseState {
  const p = poseSweep(t, ARISE_POSE.up);
  return { ...p, flare: p.progress };
}

/**
 * The System: the sweep into him holding his phone out (public/models/jinwoo-system.glb), in
 * seconds since he was clicked after ARISE. The phone's screen comes on as the sweep passes it.
 */
export const SYSTEM_POSE = {
  up: [0.05, 0.75] as const,
} as const;

export function systemPose(t: number): PoseSweep {
  return poseSweep(t, SYSTEM_POSE.up);
}

/**
 * Igris's stand. He rises kneeling (IGRIS_RISE, the kneeling model) and keeps kneeling until his
 * master calls up the System (director.systemAt). Then, in seconds since that: he stirs (his eyes
 * flare, the shadow gathers at his feet), a sweep of shadow passes up him (poseSweep) and behind it
 * he is standing, his aura surges with it and settles, and he looks over at the phone before
 * turning back to the viewer.
 */
export const IGRIS_STAND = {
  /** The stir, until the sweep starts. */
  rouse: [0.1, 0.5] as const,
  /** The sweep of shadow that changes the kneeling model into the standing one. */
  up: [0.5, 1.4] as const,
  /** The aura's surge: up with the sweep, at its peak as the sweep ends, settled by the last. */
  surge: [0.4, 1.4, 3.2] as const,
  /** The burst of shadow at his feet as he comes up, dying away over `burstS`. */
  burstAt: 0.55,
  burstS: 0.7,
  /** The glance toward the phone: turning from here, held until, back by (seconds). */
  attend: [1.3, 2.6, 4.0] as const,
} as const;

export interface IgrisStandState extends PoseSweep {
  /** 0..1: the stir before the sweep. */
  rouse: number;
  /** 0..1: the aura's surge. */
  surge: number;
  /** 0..1: the burst of shadow at his feet. */
  burst: number;
  /** 0..1: how far he is turned toward the phone. */
  attend: number;
}

/** Where the stand is at `t` seconds since the System was called (before 0: he kneels). */
export function igrisStand(t: number): IgrisStandState {
  const S = IGRIS_STAND;
  const p = poseSweep(t, S.up);
  const [s0, s1, s2] = S.surge;
  const [a0, a1, a2] = S.attend;
  return {
    ...p,
    rouse: smoothstep(S.rouse[0], S.rouse[1], t),
    surge: smoothstep(s0, s1, t) * (1 - smoothstep(s1, s2, t)),
    burst: t < S.burstAt ? 0 : Math.exp((-(t - S.burstAt) * 3) / S.burstS),
    attend: smoothstep(a0, a0 + 0.5, t) * (1 - smoothstep(a1, a2, t)),
  };
}

export interface GuardianIdle {
  /** -1..1: a slow sway, side to side. */
  sway: number;
  /** 0..1: one breath (0 breathed out, 1 breathed in). */
  breath: number;
  /** 0..1: the aura's shimmer, slowly changing. */
  shimmer: number;
}

/** A guardian's idle at scene time `t`: alive but disciplined; every value is continuous. */
export function guardianIdle(t: number, breathS: number): GuardianIdle {
  return {
    sway: Math.sin(t * 0.37) * 0.7 + Math.sin(t * 0.91 + 1.3) * 0.3,
    breath: 0.5 - 0.5 * Math.cos((t * Math.PI * 2) / breathS),
    shimmer: 0.5 + 0.5 * (Math.sin(t * 1.7) * 0.5 + Math.sin(t * 2.9 + 0.7) * 0.3 + Math.sin(t * 5.3 + 2.1) * 0.2),
  };
}
