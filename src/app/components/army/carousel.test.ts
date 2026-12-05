import { describe, expect, it } from 'vitest';
import { CAROUSEL, carouselDragged, carouselPlace, carouselRelease, carouselStart, carouselStepPx } from './carousel';

const C = CAROUSEL;

describe('carouselPlace', () => {
  it('stands the one in front in the middle, nearest and tallest, and its neighbours to either side', () => {
    const front = carouselPlace(0);
    expect(front).toMatchObject({ x: 0, depth: C.depth[0], height: C.height[0], width: C.width[0], front: 1, shown: true });
    // Taller than he is, so it shows over his shoulders; behind him.
    expect(front.height).toBeGreaterThan(1);
    expect(front.depth).toBeGreaterThan(1);
    const right = carouselPlace(1);
    const left = carouselPlace(-1);
    expect(right).toMatchObject({ x: C.spacing, depth: C.depth[1], height: C.height[1], front: 0, shown: true });
    expect(left.x).toBeCloseTo(-C.spacing);
    // Smaller and further back than the one in front.
    expect(right.height).toBeLessThan(front.height);
    expect(right.depth).toBeGreaterThan(front.depth);
  });

  it('shows the neighbours partly on the screen, and keeps the rest off it', () => {
    // A neighbour's middle is on the screen (within half its width of the middle).
    expect(carouselPlace(1).x).toBeLessThan(0.5);
    // The next ones are off it, even at their widest.
    const next = carouselPlace(2);
    expect(next.x - next.width / 2).toBeGreaterThan(0.5);
    expect(next.shown).toBe(false);
    expect(carouselPlace(-3).shown).toBe(false);
    // One is drawn only from where it is still off the screen: it never pops in on it.
    const edge = carouselPlace(C.reach);
    expect(edge.shown).toBe(true);
    expect(edge.x - edge.width / 2).toBeGreaterThanOrEqual(0.5);
    expect(carouselPlace(C.reach + 0.01).shown).toBe(false);
  });

  it('moves smoothly from one place to the next, the same both ways', () => {
    let last = -Infinity;
    for (let o = -2.5; o <= 2.5; o += 0.05) {
      const p = carouselPlace(o);
      expect(p.x).toBeGreaterThan(last);
      last = p.x;
      const mirror = carouselPlace(-o);
      expect(mirror.x).toBeCloseTo(-p.x);
      expect(mirror.depth).toBeCloseTo(p.depth);
      expect(mirror.height).toBeCloseTo(p.height);
    }
    expect(carouselPlace(0.5).front).toBeCloseTo(0.5);
  });
});

describe('carouselStart', () => {
  it('starts with Igris in front, if he is in the army, else the middle one', () => {
    expect(carouselStart(7, 2)).toBe(2);
    expect(carouselStart(5, 1)).toBe(1);
    expect(carouselStart(5, -1)).toBe(2);
    expect(carouselStart(4, -1)).toBe(1);
    expect(carouselStart(1, -1)).toBe(0);
    expect(carouselStart(0, -1)).toBe(0);
  });
});

describe('carouselDragged', () => {
  const step = carouselStepPx(400);

  it('moves the row with the finger: a step a summon', () => {
    expect(step).toBeCloseTo(C.spacing * 400);
    expect(carouselDragged(2, 0, step, 5)).toBe(2);
    // The finger to the left brings the next one in; to the right, the one before.
    expect(carouselDragged(2, -step, step, 5)).toBeCloseTo(3);
    expect(carouselDragged(2, step / 2, step, 5)).toBeCloseTo(1.5);
  });

  it('gives a little past either end, never as far as the overscroll', () => {
    const past = carouselDragged(0, step * 3, step, 5);
    expect(past).toBeLessThan(0);
    expect(past).toBeGreaterThan(-C.overscroll);
    const further = carouselDragged(0, step * 6, step, 5);
    expect(further).toBeLessThan(past);
    expect(carouselDragged(4, -step * 3, step, 5)).toBeLessThan(4 + C.overscroll);
    expect(carouselDragged(4, -step * 3, step, 5)).toBeGreaterThan(4);
  });
});

describe('carouselRelease', () => {
  const step = 150;

  it('stays for a small, slow drag', () => {
    expect(carouselRelease(2, -10, 0, step, 5)).toBe(2);
    expect(carouselRelease(2, 10, 0.05, step, 5)).toBe(2);
  });

  it('moves on by one for a drag past the threshold, or a flick, the flick’s way', () => {
    expect(carouselRelease(2, -step * (C.threshold + 0.05), 0, step, 5)).toBe(3);
    expect(carouselRelease(2, step * (C.threshold + 0.05), 0, step, 5)).toBe(1);
    expect(carouselRelease(2, -5, -C.flick, step, 5)).toBe(3);
    expect(carouselRelease(2, 5, C.flick * 2, step, 5)).toBe(1);
    // A flick back against the drag goes back.
    expect(carouselRelease(2, -step * 0.6, C.flick, step, 5)).toBe(1);
  });

  it('settles as far as it was dragged, and never past either end', () => {
    expect(carouselRelease(1, -step * 2.2, 0, step, 5)).toBe(3);
    expect(carouselRelease(0, step * 2, 0, step, 5)).toBe(0);
    expect(carouselRelease(4, -step, -1, step, 5)).toBe(4);
    expect(carouselRelease(0, 0, 0, step, 1)).toBe(0);
  });
});
