import { describe, expect, it } from 'vitest';
import { PLATFORM, VIEW, bandAbout, bobAt, phaseOf, platformIn } from './platform';

describe('platformIn', () => {
  it('puts the platform under the frame, its top `hover` below the frame, as the view sees it', () => {
    const box = platformIn(402);
    expect(box.top).toBe(402 + PLATFORM.hover);
    expect(box.radius).toBe(PLATFORM.diameter / 2);
    // Its side, seen from a little above: its height, foreshortened.
    expect(box.stand - box.top).toBeCloseTo(PLATFORM.diameter * PLATFORM.height * VIEW.cos);
    // Its front rim, on the ground, below where its base's centre stands.
    expect(box.bottom - box.stand).toBeCloseTo(box.radius * VIEW.sin);
    // From the ground line up to its top's back rim.
    expect(box.rise).toBeCloseTo(box.stand - (box.top - box.radius * VIEW.sin));
  });
});

describe('bandAbout', () => {
  it('reaches up to the top of a platform and down to the front of its shadow, at its size', () => {
    const band = bandAbout(1, 0);
    expect(band.above).toBe(Math.ceil(platformIn(0).rise));
    expect(band.below).toBe(Math.ceil(((PLATFORM.diameter * PLATFORM.shadow) / 2) * VIEW.sin));
    // Its shadow reaches further down than the platform's own front rim.
    expect(band.below).toBeGreaterThan(platformIn(0).radius * VIEW.sin);
    expect(bandAbout(0.6, 0).above).toBeLessThan(band.above);
    expect(bandAbout(1, 8).above).toBe(Math.ceil(platformIn(0).rise + 8));
  });
});

describe('bobAt', () => {
  it('rises and falls between 0 and PLATFORM.bob, once a period', () => {
    const period = PLATFORM.bobPeriod * 1000;
    const samples = Array.from({ length: 200 }, (_, i) => bobAt((i / 200) * period, 0));
    expect(Math.min(...samples)).toBeCloseTo(0);
    expect(Math.max(...samples)).toBeCloseTo(PLATFORM.bob, 1);
    expect(bobAt(1234 + period, 0.5)).toBeCloseTo(bobAt(1234, 0.5));
  });

  it('gives each project its own phase', () => {
    expect(bobAt(1000, phaseOf(1))).not.toBeCloseTo(bobAt(1000, phaseOf(0)));
    expect(bobAt(1000, phaseOf(2))).not.toBeCloseTo(bobAt(1000, phaseOf(1)));
  });
});
