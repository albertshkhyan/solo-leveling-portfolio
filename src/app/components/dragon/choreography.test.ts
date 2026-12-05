import { describe, expect, it } from 'vitest';
import { INTRO, SETTLED_TIME, introDolly, wingFold, ambientFlash, flapRate, flashEnvelope, flightProgress, impactEnvelope, landingDip, ROAR, roarOpenness, roarTurn, smoothstep, wingWeights, idleMove, flyAway, eyeGlow, fireBreath, IGRIS_RISE, igrisRise, chargeFlicker, ARISE_POSE, arisePose, SYSTEM_POSE, poseSweep, systemPose, IGRIS_STAND, igrisStand, guardianIdle } from './choreography';

describe('dragon choreography', () => {
  it('beats happen in order', () => {
    expect(INTRO.flightStart).toBeLessThan(INTRO.flareStart);
    expect(INTRO.flareStart).toBeLessThan(INTRO.landAt);
    expect(INTRO.landAt).toBeLessThan(INTRO.loomStart);
    expect(INTRO.loomStart).toBeLessThan(INTRO.loomEnd);
    expect(SETTLED_TIME).toBeGreaterThan(INTRO.loomEnd);
  });

  it('flight progress is clamped, monotonic and arrives exactly at touchdown', () => {
    expect(flightProgress(0)).toBe(0);
    expect(flightProgress(INTRO.landAt)).toBe(1);
    expect(flightProgress(INTRO.landAt + 5)).toBe(1);
    let prev = 0;
    for (let t = 0; t <= INTRO.landAt; t += 0.1) {
      const v = flightProgress(t);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });

  it('wing weights always sum to 1 and end in the stance', () => {
    for (let t = 0; t < SETTLED_TIME; t += 0.05) {
      const w = wingWeights(t, false);
      expect(w.flap + w.flare + w.stand).toBeCloseTo(1, 6);
    }
    expect(wingWeights(0, false).flap).toBe(1);
    expect(wingWeights(INTRO.landAt + INTRO.settleDuration, false).stand).toBe(1);
    expect(wingWeights(0, true)).toEqual({ flap: 0, flare: 0, stand: 1 });
  });

  it('beats slow and heavy, harder while braking', () => {
    expect(flapRate(0)).toBeCloseTo(0.8);
    expect(flapRate(INTRO.flareStart)).toBeCloseTo(1.1);
  });

  it('impact only happens after touchdown and decays', () => {
    expect(impactEnvelope(INTRO.landAt - 0.01)).toBe(0);
    expect(impactEnvelope(INTRO.landAt)).toBe(1);
    expect(impactEnvelope(INTRO.landAt + 2)).toBeLessThan(0.01);
    expect(landingDip(INTRO.landAt - 1)).toBe(0);
    expect(landingDip(INTRO.landAt + 0.15)).toBeLessThan(0);
  });

  it('roar opens fully at the midpoint (frame 20 of 40) and is shut at both ends', () => {
    expect(roarOpenness(0)).toBe(0);
    expect(roarOpenness(ROAR.duration)).toBe(0);
    expect(roarOpenness(ROAR.duration / 2)).toBeCloseTo(1, 6);
    expect(roarOpenness(-1)).toBe(0);
    // Eases: barely moving just after it starts.
    expect(roarOpenness(0.05)).toBeLessThan(0.01);
  });

  it('the head turn leads the jaw, holds through the open mouth and returns', () => {
    expect(roarTurn(-1)).toBe(0);
    expect(roarTurn(0.1)).toBeGreaterThan(roarOpenness(0.1));
    expect(roarTurn(ROAR.duration / 2)).toBe(1);
    expect(roarTurn(ROAR.duration + 1)).toBe(0);
  });

  it('the intro roar comes once the head is raised', () => {
    expect(INTRO.roarAt).toBeGreaterThan(INTRO.loomStart);
    expect(INTRO.roarAt + ROAR.duration).toBeLessThan(SETTLED_TIME + 2);
  });

  it('flash is a sharp spike that decays', () => {
    expect(flashEnvelope(0.99, 1)).toBe(0);
    expect(flashEnvelope(1, 1)).toBe(1);
    expect(flashEnvelope(1.5, 1)).toBeLessThan(0.05);
  });

  it('ambient lightning stays off during the entrance', () => {
    for (let t = 0; t < INTRO.loomEnd; t += 0.1) expect(ambientFlash(t).amount).toBe(0);
    let any = 0;
    for (let t = INTRO.loomEnd; t < INTRO.loomEnd + 20; t += 0.02) any = Math.max(any, ambientFlash(t).amount);
    expect(any).toBeGreaterThan(0.3);
  });

  it('smoothstep clamps at its edges', () => {
    expect(smoothstep(0, 1, -1)).toBe(0);
    expect(smoothstep(0, 1, 2)).toBe(1);
    expect(smoothstep(0, 1, 0.5)).toBe(0.5);
  });

  it('folds the wings after the landing, and is folded by the time the intro counts as over', () => {
    expect(wingFold(INTRO.landAt, false)).toBe(0);
    expect(wingFold(INTRO.foldStart, false)).toBe(0);
    expect(wingFold(INTRO.foldEnd, false)).toBe(1);
    expect(wingFold(SETTLED_TIME, false)).toBe(1);
    expect(wingFold(0, true)).toBe(1);
    expect(INTRO.foldStart).toBeGreaterThan(INTRO.landAt + INTRO.settleDuration);
  });

  it('dollies the camera out and back, at rest at both ends of the flight', () => {
    expect(introDolly(0)).toBe(0);
    expect(introDolly(INTRO.landAt)).toBeCloseTo(0);
    expect(introDolly(INTRO.landAt + 3)).toBeCloseTo(0);
    let peak = 0;
    for (let t = 0; t <= INTRO.landAt; t += 0.05) peak = Math.max(peak, introDolly(t));
    expect(peak).toBeGreaterThan(0.95);
    expect(peak).toBeLessThanOrEqual(1);
  });

  it('idle moves are rare, brief and return to rest', () => {
    expect(idleMove(-1, 10, 15).amount).toBe(0);
    let active = 0;
    let peak = 0;
    for (let t = 0; t < 300; t += 0.05) {
      const m = idleMove(t, 10, 15);
      expect(m.amount).toBeGreaterThanOrEqual(0);
      expect(m.amount).toBeLessThanOrEqual(1);
      if (m.amount > 0.01) active++;
      peak = Math.max(peak, m.amount);
    }
    expect(peak).toBeGreaterThan(0.95);
    // 20 windows of 15 s, about 3.5 s of movement in each.
    expect(active * 0.05).toBeLessThan(20 * 3.6);
    for (let k = 0; k < 20; k++) expect(idleMove(k * 15 + 14.99, 10, 15).amount).toBeCloseTo(0);
  });

  it('fly-away opens the wings before it lifts off, and is at rest when not scrolled', () => {
    expect(flyAway(0)).toEqual({ wings: 0, lift: 0 });
    expect(flyAway(1)).toEqual({ wings: 1, lift: 1 });
    expect(flyAway(0.15).wings).toBeGreaterThan(0.3);
    expect(flyAway(0.15).lift).toBe(0);
    expect(flyAway(-1).lift).toBe(0);
    expect(flyAway(2).lift).toBe(1);
  });

  it('the eye glow smoulders and dips briefly on a blink', () => {
    let min = Infinity;
    for (let t = 0; t < 4.7; t += 0.01) min = Math.min(min, eyeGlow(t, 4.7));
    expect(min).toBeLessThan(0.2);
    expect(eyeGlow(2, 4.7)).toBeGreaterThan(0.7);
    expect(eyeGlow(2, 0)).toBeGreaterThan(0.7);
  });

  it('breathes in, then fire, then smoke, all before it brakes to land', () => {
    expect(fireBreath(0)).toEqual({ inhale: 0, fire: 0, smoke: 0 });
    expect(fireBreath(INTRO.fireStart - 0.1).inhale).toBeGreaterThan(0.8);
    expect(fireBreath(INTRO.fireStart - 0.1).fire).toBe(0);
    const mid = (INTRO.fireStart + INTRO.fireEnd) / 2;
    expect(fireBreath(mid).fire).toBe(1);
    expect(fireBreath(mid).smoke).toBe(0);
    expect(fireBreath(INTRO.fireEnd).fire).toBe(0);
    expect(fireBreath(INTRO.fireEnd + 0.2).smoke).toBeGreaterThan(0.9);
    expect(fireBreath(INTRO.landAt)).toEqual({ inhale: 0, fire: 0, smoke: 0 });
    expect(INTRO.fireEnd).toBeLessThanOrEqual(INTRO.flareStart);
  });

  it('the whole entrance takes six seconds', () => {
    expect(SETTLED_TIME).toBeCloseTo(6);
  });

  it('Igris is under the ground until ARISE, rises out of the pool and is standing, eyes lit, once it closes', () => {
    const before = igrisRise(-1);
    expect(before.sink).toBe(1);
    expect(before.pool).toBe(0);
    expect(before.eyes).toBe(0);
    // ARISE is shown at 1 s: the pool is open by then and he has only just started up.
    const arise = igrisRise(1);
    expect(arise.pool).toBeGreaterThan(0.9);
    expect(arise.sink).toBeGreaterThan(0.95);
    let prev = 1;
    for (let t = 0; t <= 4; t += 0.05) {
      const s = igrisRise(t).sink;
      expect(s).toBeLessThanOrEqual(prev + 1e-9);
      prev = s;
    }
    const end = igrisRise(4);
    expect(end).toMatchObject({ sink: 0, swallow: 0, pool: 0, eyes: 1, eyeFlare: 0 });
    expect(end.poolSize).toBeCloseTo(0.35);
    // The eyes come on as he finishes rising, and the shadow drains off him after.
    expect(IGRIS_RISE.eyesAt).toBeLessThan(IGRIS_RISE.rise[1]);
    expect(igrisRise(IGRIS_RISE.rise[1]).swallow).toBe(1);
  });
});

describe('chargeFlicker', () => {
  const every = [0.3, 0.8] as const;
  const sample = (charge: number) => Array.from({ length: 400 }, (_, i) => chargeFlicker(i * 0.01, charge, every).amount);

  it('is dark with no charge', () => {
    expect(Math.max(...sample(0))).toBe(0);
  });

  it('strikes several times a second, never brighter than the charge', () => {
    const half = sample(0.5);
    expect(Math.max(...half)).toBeLessThanOrEqual(0.5);
    // strikes: rises from near dark to a peak
    let strikes = 0;
    for (let i = 1; i < half.length; i++) if (half[i - 1] < 0.05 && half[i] > 0.1) strikes++;
    expect(strikes).toBeGreaterThanOrEqual(4); // over 4 s
  });

  it('scales with the charge', () => {
    const full = sample(1);
    const half = sample(0.5);
    full.forEach((v, i) => expect(half[i]).toBeCloseTo(v / 2));
  });
});

describe('arisePose', () => {
  const [u0, u1] = ARISE_POSE.up;

  it('shows none of the pose before the sweep starts', () => {
    expect(arisePose(-1)).toMatchObject({ sweep: -1, posed: false, flare: 0 });
    expect(arisePose(u0 - 0.01).posed).toBe(false);
  });

  it('sweeps up over him to the word, then holds', () => {
    expect(arisePose(u0).sweep).toBeLessThan(0);
    const mid = arisePose((u0 + u1) / 2);
    expect(mid.posed).toBe(true);
    expect(mid.sweep).toBeGreaterThan(0.2);
    expect(mid.sweep).toBeLessThan(0.8);
    const held = arisePose(u1 + 5);
    expect(held.posed).toBe(true);
    expect(held.sweep).toBeGreaterThan(1);
    expect(held.flare).toBe(1);
  });

  it('flares the eyes with the sweep', () => {
    expect(arisePose(u0).flare).toBe(0);
    expect(arisePose(u1).flare).toBe(1);
  });
});

describe('poseSweep', () => {
  it('runs from under his feet to over his head between the two times', () => {
    expect(poseSweep(0, [1, 2])).toMatchObject({ sweep: -1, posed: false, progress: 0 });
    expect(poseSweep(1, [1, 2]).sweep).toBeCloseTo(-0.25);
    expect(poseSweep(1.5, [1, 2]).sweep).toBeCloseTo(-0.25 + 1.45 * 0.5);
    expect(poseSweep(2, [1, 2])).toMatchObject({ sweep: 1.2, posed: true, progress: 1 });
    expect(poseSweep(9, [1, 2]).sweep).toBe(1.2);
  });
});

describe('systemPose', () => {
  const [u0, u1] = SYSTEM_POSE.up;

  it('is the sweep into the phone pose, soon after the click, and holds', () => {
    expect(u0).toBeGreaterThanOrEqual(0);
    expect(u1 - u0).toBeLessThan(1);
    expect(systemPose(-0.1).posed).toBe(false);
    expect(systemPose((u0 + u1) / 2).posed).toBe(true);
    expect(systemPose(u1 + 10).sweep).toBeGreaterThan(1);
  });
});

describe('igrisStand', () => {
  it('kneels until the System is called, then stirs, sweeps up into the stand and holds it', () => {
    const before = igrisStand(-1);
    expect(before.posed).toBe(false);
    expect(before.sweep).toBe(-1);
    expect(before.rouse).toBe(0);
    expect(before.surge).toBe(0);
    expect(before.burst).toBe(0);
    expect(igrisStand(IGRIS_STAND.rouse[1]).rouse).toBe(1);
    const mid = igrisStand((IGRIS_STAND.up[0] + IGRIS_STAND.up[1]) / 2);
    expect(mid.posed).toBe(true);
    expect(mid.sweep).toBeGreaterThan(0);
    expect(mid.sweep).toBeLessThan(1);
    const done = igrisStand(IGRIS_STAND.up[1] + 10);
    expect(done.posed).toBe(true);
    expect(done.sweep).toBeGreaterThan(1);
    expect(done.surge).toBe(0);
    expect(done.attend).toBe(0);
    expect(done.burst).toBeLessThan(0.01);
  });

  it('surges with the sweep and bursts as he comes up, then settles', () => {
    expect(igrisStand(IGRIS_STAND.surge[1]).surge).toBeCloseTo(1, 6);
    expect(igrisStand(IGRIS_STAND.burstAt).burst).toBeCloseTo(1, 6);
    expect(igrisStand(IGRIS_STAND.burstAt + IGRIS_STAND.burstS * 2).burst).toBeLessThan(0.01);
    let prev = 1;
    for (let t = IGRIS_STAND.surge[1]; t <= IGRIS_STAND.surge[2]; t += 0.05) {
      const v = igrisStand(t).surge;
      expect(v).toBeLessThanOrEqual(prev + 1e-9);
      prev = v;
    }
  });

  it('glances at the phone after standing and looks back', () => {
    const [a0, a1, a2] = IGRIS_STAND.attend;
    expect(igrisStand(a0).attend).toBe(0);
    expect(igrisStand((a0 + 0.5 + a1) / 2).attend).toBe(1);
    expect(igrisStand(a2).attend).toBe(0);
  });
});

describe('guardianIdle', () => {
  it('breathes once a period and sways within bounds', () => {
    expect(guardianIdle(0, 4).breath).toBeCloseTo(0, 6);
    expect(guardianIdle(2, 4).breath).toBeCloseTo(1, 6);
    expect(guardianIdle(4, 4).breath).toBeCloseTo(0, 6);
    for (let t = 0; t < 60; t += 0.1) {
      const g = guardianIdle(t, 4.6);
      expect(Math.abs(g.sway)).toBeLessThanOrEqual(1);
      expect(g.shimmer).toBeGreaterThanOrEqual(0);
      expect(g.shimmer).toBeLessThanOrEqual(1);
    }
  });
});
