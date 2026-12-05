import { clamp01, smoothstep } from '../dragon/choreography';
import type { Emergence, SummonSpec } from './summons';

/**
 * The army's summon, in seconds since it started (director.armyAt: the shout, with the click on the
 * live summon or as the summon video starts playing). The page shows the word ARISE 1 s in.
 *
 *   charge    pointed at (held, on a touch screen): the circles appear one by one, faint
 *   0 → 1     clicked: they stay and build toward the word
 *   1         ARISE: a shockwave from his feet, every circle flares, smoke and sparks at each
 *   1 → ~3.3  each summon rises from its circle, in turn, each its own way
 *   after     its circle burns down to a pool of shadow under it; the army stands, and can be picked
 */
export const ARMY_TIMING = {
  /** The word ARISE (HeroSection: ARISE_AUDIO_TIMESTAMP_S). */
  ariseAt: 1,
  /** While charging: circle i starts to show at i × stagger of the charge, and takes `span` of it. */
  revealStagger: 0.07,
  revealSpan: 0.45,
  /** From the click to the word, the circles build from their charged glow to full. */
  buildTo: 1,
  /** The shockwave from his feet at the word: how long it takes to cross the field (s). */
  shockS: 1.1,
  /** How long each kind of rising takes (s). */
  emergeS: { pool: 1.5, smoke: 1.6, darkEnergy: 1.4, particles: 1.7, column: 1.3 } satisfies Record<Emergence, number>,
  /** A summon's circle starts to burn down this long after it has risen, and is a pool of shadow after `settleS`. */
  settleAfter: 0.25,
  settleS: 1.2,
  /** The army can be picked this long after the last summon has risen. */
  readyAfter: 0.2,
} as const;

/** How far circle `index` (0-based, of `count`) has appeared at a charge of `charge` (0..1). */
export function circleReveal(charge: number, index: number, count: number): number {
  const T = ARMY_TIMING;
  // The stagger shrinks with many circles, so the last one still appears before the charge is full.
  const stagger = Math.min(T.revealStagger, (1 - T.revealSpan) / Math.max(1, count - 1));
  const start = index * stagger;
  return smoothstep(start, start + T.revealSpan, charge);
}

export interface Emerging {
  /** 0 before it starts, 1 once risen. */
  progress: number;
  started: boolean;
  done: boolean;
  /** Seconds since it started (negative before). */
  since: number;
}

/** When a summon starts to rise (seconds since the summon started). */
export function emergeStart(spec: Pick<SummonSpec, 'emergeAfter'>): number {
  return ARMY_TIMING.ariseAt + spec.emergeAfter;
}

export function emergeEnd(spec: Pick<SummonSpec, 'emergeAfter' | 'emergence'>): number {
  return emergeStart(spec) + ARMY_TIMING.emergeS[spec.emergence];
}

/** Where a summon's rising is at `t` (seconds since the summon started; null: not summoned). */
export function emerging(t: number | null, spec: Pick<SummonSpec, 'emergeAfter' | 'emergence'>): Emerging {
  if (t === null) return { progress: 0, started: false, done: false, since: -Infinity };
  const since = t - emergeStart(spec);
  const progress = clamp01(since / ARMY_TIMING.emergeS[spec.emergence]);
  return { progress, started: since >= 0, done: progress >= 1, since };
}

export interface CircleState {
  /** 0..1: how much of it shows (its entrance: opacity and size). */
  reveal: number;
  /** 0..1: its glow, from the charge's faint one to full at the word. */
  glow: number;
  /** 0..1: the flare at ARISE (and as its summon rises). */
  flare: number;
  /** 0..1: burnt down to a pool of shadow (its rings and runes gone). */
  settle: number;
}

/**
 * A circle at `t` seconds since the summon started (null: not summoned yet, only the charge), for
 * the summon `spec`, the `index`th of `count`. Before the summon it follows the charge (and goes with
 * it); from the click on it is fully there, building to the word, and burns down once its summon has
 * risen.
 */
export function circleState(
  t: number | null,
  charge: number,
  spec: Pick<SummonSpec, 'emergeAfter' | 'emergence'>,
  index: number,
  count: number
): CircleState {
  const T = ARMY_TIMING;
  if (t === null || t < 0) {
    const reveal = circleReveal(charge, index, count);
    return { reveal, glow: 0.45 * reveal, flare: 0, settle: 0 };
  }
  const charged = circleReveal(charge, index, count);
  const reveal = Math.max(charged, smoothstep(0, 0.35, t));
  const glow = 0.45 + 0.55 * smoothstep(0, T.buildTo, t);
  // The word's flare, then a second as its own summon starts to rise.
  const arise = t >= T.ariseAt ? Math.exp(-(t - T.ariseAt) * 3.2) : 0;
  const own = emerging(t, spec);
  const rising = own.started ? Math.exp(-own.since * 2.4) * 0.8 : 0;
  const settleFrom = emergeEnd(spec) + T.settleAfter;
  return {
    reveal,
    glow,
    flare: Math.min(1, arise + rising),
    settle: smoothstep(settleFrom, settleFrom + T.settleS, t),
  };
}

/** Seconds since the summon started at which the whole army has risen and can be picked. */
export function armyReadyAt(specs: readonly Pick<SummonSpec, 'emergeAfter' | 'emergence'>[]): number {
  const last = specs.reduce<number>((end, spec) => Math.max(end, emergeEnd(spec)), ARMY_TIMING.ariseAt);
  return last + ARMY_TIMING.readyAfter;
}

/** 0..1: the shockwave's radius as a share of its reach, at `t` (seconds since the summon started), or -1 when there is none. */
export function shockwave(t: number | null): number {
  if (t === null || t < ARMY_TIMING.ariseAt) return -1;
  const k = (t - ARMY_TIMING.ariseAt) / ARMY_TIMING.shockS;
  return k > 1 ? -1 : 1 - (1 - k) * (1 - k);
}
