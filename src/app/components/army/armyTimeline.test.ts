import { describe, expect, it } from 'vitest';
import { ARMY_TIMING, armyReadyAt, circleReveal, circleState, emergeEnd, emergeStart, emerging, shockwave } from './armyTimeline';
import { SUMMONS } from './summons';

const T = ARMY_TIMING;
const spec = SUMMONS[0];

describe('circleReveal', () => {
  it('shows nothing uncharged and every circle at full charge', () => {
    for (let i = 0; i < 8; i++) {
      expect(circleReveal(0, i, 8)).toBe(0);
      expect(circleReveal(1, i, 8)).toBe(1);
    }
  });

  it('brings the circles in one after another', () => {
    for (const charge of [0.2, 0.4, 0.6]) {
      for (let i = 1; i < 8; i++) expect(circleReveal(charge, i, 8)).toBeLessThanOrEqual(circleReveal(charge, i - 1, 8));
    }
    expect(circleReveal(0.3, 0, 8)).toBeGreaterThan(circleReveal(0.3, 7, 8));
  });
});

describe('circleState', () => {
  it('follows the charge before the summon, faint, and goes with it', () => {
    const charged = circleState(null, 1, spec, 1, 8);
    expect(charged.reveal).toBe(1);
    expect(charged.glow).toBeLessThan(0.5);
    expect(charged.flare).toBe(0);
    expect(circleState(null, 0, spec, 1, 8).reveal).toBe(0);
  });

  it('holds once clicked, and builds to the word', () => {
    // Clicked with no charge at all (a keyboard press): it still comes, within a third of a second.
    expect(circleState(0.35, 0, spec, 1, 8).reveal).toBe(1);
    expect(circleState(0.2, 0, spec, 1, 8).glow).toBeLessThan(circleState(T.ariseAt, 0, spec, 1, 8).glow);
    expect(circleState(T.ariseAt, 0, spec, 1, 8).glow).toBeCloseTo(1);
  });

  it('flares at the word, and as its own summon rises', () => {
    expect(circleState(T.ariseAt - 0.01, 0, spec, 1, 8).flare).toBe(0);
    expect(circleState(T.ariseAt, 0, spec, 1, 8).flare).toBeGreaterThan(0.9);
  });

  it('burns down to a pool once its summon has risen', () => {
    const end = emergeEnd(spec);
    expect(circleState(end, 0, spec, 1, 8).settle).toBe(0);
    expect(circleState(end + T.settleAfter + T.settleS, 0, spec, 1, 8).settle).toBe(1);
  });
});

describe('emerging', () => {
  it('is nothing before the summon, and rises from its start to its end', () => {
    expect(emerging(null, spec)).toMatchObject({ progress: 0, started: false, done: false });
    const start = emergeStart(spec);
    expect(emerging(start - 0.01, spec)).toMatchObject({ progress: 0, started: false });
    expect(emerging(start, spec).started).toBe(true);
    const mid = emerging((start + emergeEnd(spec)) / 2, spec).progress;
    expect(mid).toBeGreaterThan(0.4);
    expect(mid).toBeLessThan(0.6);
    expect(emerging(emergeEnd(spec), spec)).toMatchObject({ progress: 1, done: true });
  });

  it('starts after the word', () => {
    for (const s of SUMMONS) expect(emergeStart(s)).toBeGreaterThanOrEqual(T.ariseAt);
  });
});

describe('armyReadyAt', () => {
  it('is once the last summon has risen', () => {
    const last = Math.max(...SUMMONS.map((s) => emergeEnd(s)));
    expect(armyReadyAt(SUMMONS)).toBeCloseTo(last + T.readyAfter);
    for (const s of SUMMONS) expect(emerging(armyReadyAt(SUMMONS), s).done).toBe(true);
  });

  it('is just after the word with nothing to raise', () => {
    expect(armyReadyAt([])).toBeCloseTo(T.ariseAt + T.readyAfter);
  });
});

describe('shockwave', () => {
  it('runs out from the word across its time, once', () => {
    expect(shockwave(null)).toBe(-1);
    expect(shockwave(T.ariseAt - 0.01)).toBe(-1);
    expect(shockwave(T.ariseAt)).toBe(0);
    expect(shockwave(T.ariseAt + T.shockS / 2)).toBeGreaterThan(0.5);
    expect(shockwave(T.ariseAt + T.shockS)).toBeCloseTo(1);
    expect(shockwave(T.ariseAt + T.shockS + 0.01)).toBe(-1);
  });
});
