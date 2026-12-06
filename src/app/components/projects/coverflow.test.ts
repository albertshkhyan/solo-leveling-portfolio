import { describe, expect, it } from 'vitest';
import { layoutFor, releaseSteps, ringOffset, slotFor, stepPx, wrap } from './coverflow';

const CARD = 320;

describe('ringOffset', () => {
  it('counts the short way round the ring', () => {
    expect(ringOffset(1, 0, 12)).toBe(1);
    expect(ringOffset(11, 0, 12)).toBe(-1);
    expect(ringOffset(0, 11, 12)).toBe(1);
    expect(ringOffset(9, 2, 12)).toBe(-5);
    expect(ringOffset(3, 14, 12)).toBe(1);
  });

  it('moves smoothly between cards', () => {
    expect(ringOffset(1, 0.25, 12)).toBeCloseTo(0.75);
    expect(ringOffset(0, 11.5, 12)).toBeCloseTo(0.5);
    expect(ringOffset(11, 11.5, 12)).toBeCloseTo(-0.5);
  });
});

describe('wrap', () => {
  it('brings any count round the ring back to an index', () => {
    expect(wrap(12, 12)).toBe(0);
    expect(wrap(-1, 12)).toBe(11);
    expect(wrap(25, 12)).toBe(1);
  });
});

describe('slotFor', () => {
  const wide = layoutFor(1440, CARD);

  it('puts the middle card in the middle, whole, and its neighbours either side, smaller', () => {
    expect(slotFor(0, wide, CARD)).toEqual({ x: 0, scale: wide.scale, opacity: 1, z: 100 });
    const right = slotFor(1, wide, CARD);
    expect(right.x).toBeCloseTo(stepPx(wide, CARD));
    expect(right.scale).toBeCloseTo(wide.scale * wide.sideScale);
    expect(slotFor(-1, wide, CARD).x).toBeCloseTo(-right.x);
  });

  it('keeps the cards apart: each neighbour clears the one inside it', () => {
    for (const viewport of [375, 768, 1100, 1200, 1300, 1440, 1920]) {
      const layout = layoutFor(viewport, CARD);
      for (let o = 0; o < layout.reach; o++) {
        const inner = slotFor(o, layout, CARD);
        const outer = slotFor(o + 1, layout, CARD);
        const between = outer.x - inner.x - (CARD * inner.scale) / 2 - (CARD * outer.scale) / 2;
        expect(between).toBeCloseTo(layout.gap);
      }
    }
  });

  it('fades out past the last neighbour shown, and waits there', () => {
    expect(slotFor(2, wide, CARD).opacity).toBe(1);
    expect(slotFor(2.5, wide, CARD).opacity).toBeCloseTo(0.5);
    expect(slotFor(3, wide, CARD).opacity).toBe(0);
    expect(slotFor(5, wide, CARD)).toEqual(slotFor(3, wide, CARD));
    expect(slotFor(-6, wide, CARD).x).toBeCloseTo(-slotFor(3, wide, CARD).x);
  });

  it('leaves room on wide screens for an arrow (48 px, 6 px in from the edge) past the outermost cards', () => {
    for (const viewport of [1180, 1280, 1440, 1600, 1920]) {
      const layout = layoutFor(viewport, CARD);
      expect(layout.reach).toBe(2);
      const outer = slotFor(layout.reach, layout, CARD);
      const edge = outer.x + (CARD * outer.scale) / 2;
      expect(edge).toBeLessThanOrEqual(viewport / 2 - 6 - 48);
    }
  });

  it('fits the middle card on a phone, with its neighbours peeking in at the edges', () => {
    const phone = layoutFor(390, CARD);
    expect(CARD * phone.scale).toBeLessThanOrEqual(390 - 70);
    const neighbour = slotFor(1, phone, CARD);
    const innerEdge = neighbour.x - (CARD * neighbour.scale) / 2;
    expect(innerEdge).toBeLessThan(390 / 2);
    expect(neighbour.x).toBeGreaterThan(390 / 2 - 40);
  });
});

describe('releaseSteps', () => {
  const step = 280;

  it('stays for a small drag, and moves on by one past a fifth of a card', () => {
    expect(releaseSteps(-30, 0, step, 2)).toBe(0);
    expect(releaseSteps(-70, 0, step, 2)).toBe(1);
    expect(releaseSteps(70, 0, step, 2)).toBe(-1);
  });

  it('moves on by one for a flick, the flick’s way', () => {
    expect(releaseSteps(-20, -0.5, step, 2)).toBe(1);
    expect(releaseSteps(20, 0.5, step, 2)).toBe(-1);
  });

  it('moves as far as it was dragged, up to the cards shown', () => {
    expect(releaseSteps(-600, 0, step, 2)).toBe(2);
    expect(releaseSteps(-1500, 0, step, 2)).toBe(2);
  });
});
