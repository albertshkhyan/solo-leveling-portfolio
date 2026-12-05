import { describe, expect, it } from 'vitest';
import { FORMATION, armyRegion, boundsTop, boundsWidth, packFormation, type FormationEntry, type Region } from './formation';
import { SUMMONS, activeSummons } from './summons';

/** The formation's entries for a build's summons, as ShadowArmy makes them (on wider screens: phones have the carousel). */
function entriesOf(dev: boolean): FormationEntry[] {
  return activeSummons(dev)
    .filter(({ spec }) => spec.body.kind !== 'igris')
    .map(({ spec }) => ({ slot: spec.slot, order: spec.place.x, depth: spec.place.depth, scale: spec.scale, width: boundsWidth(spec.bounds) }));
}

/** Each summon's span across the screen, in order. */
function spans(entries: FormationEntry[], region: Region) {
  const places = packFormation(entries, region);
  return [...entries]
    .sort((a, b) => a.order - b.order)
    .map((e) => {
      const p = places.get(e.slot)!;
      const half = (e.width * p.scale) / e.depth / 2;
      return { e, p, left: p.x - half, right: p.x + half };
    });
}

// A 1512 × 772 desktop, as measured in the browser: the screen from -2.97 to 0.57 screen metres,
// 427 px to the metre, him from -0.71, Igris kneeling at -0.80.
const DESKTOP = { screenLeft: -2.97, screenRight: 0.57, metresPerPx: 1 / 427, characterLeft: -0.71, igris: { x: -0.8, scale: 0.8214 } };

describe('armyRegion', () => {
  it('is the free ground from the screen edge to Igris (or him, if nearer)', () => {
    const r = armyRegion(DESKTOP);
    expect(r.right).toBeCloseTo(-0.8 - FORMATION.igrisReach * 0.8214 - FORMATION.gap);
    expect(r.left).toBeCloseTo(-2.97 + FORMATION.marginPx / 427);
    // Without Igris it reaches to him.
    expect(armyRegion({ ...DESKTOP, igris: null }).right).toBeCloseTo(-0.71 - FORMATION.gap);
  });

  it('never closes up to nothing on a narrow screen', () => {
    const r = armyRegion({ ...DESKTOP, screenLeft: -1.2 });
    expect(r.right - r.left).toBeGreaterThanOrEqual(0.2 - 1e-9);
  });
});

describe('packFormation', () => {
  const region = armyRegion(DESKTOP);

  for (const dev of [false, true]) {
    it(`keeps every summon on its ground and out of the others (${dev ? 'development' : 'production'})`, () => {
      const s = spans(entriesOf(dev), region);
      for (const { left, right } of s) {
        expect(left).toBeGreaterThanOrEqual(region.left - 1e-6);
        expect(right).toBeLessThanOrEqual(region.right + 1e-6);
      }
      for (let i = 1; i < s.length; i++) {
        const a = s[i - 1];
        const b = s[i];
        const overlap = a.right - b.left;
        // Neighbours at different depths may tuck behind each other by a little, no more.
        const allowed = Math.abs(a.e.depth - b.e.depth) > FORMATION.tuckDepth ? FORMATION.tuck * Math.max(a.right - a.left, b.right - b.left) : 0;
        expect(overlap, `${a.e.slot} and ${b.e.slot}`).toBeLessThanOrEqual(allowed + 1e-6);
        // In their order across the ground.
        expect(b.p.x).toBeGreaterThan(a.p.x);
      }
    });
  }

  it('sizes them together within the fit, and keeps to his side with room to spare', () => {
    const entries = entriesOf(false).slice(0, 2);
    const wide: Region = { left: -6, right: -1.4 };
    const places = packFormation(entries, wide);
    for (const e of entries) {
      const p = places.get(e.slot)!;
      expect(p.scale / e.scale).toBeLessThanOrEqual(FORMATION.fit[1] + 1e-9);
      expect(p.scale / e.scale).toBeGreaterThanOrEqual(FORMATION.fit[0] - 1e-9);
    }
    // With room to spare the gaps stay small, so the group stands by him, not spread to the edge.
    const s = spans(entries, wide);
    expect(wide.right - s[s.length - 1].right).toBeLessThanOrEqual(FORMATION.maxGap + 1e-9);
    expect(s[0].left - wide.left).toBeGreaterThan(1);
  });

  it('stands a single summon on its ground', () => {
    const one = entriesOf(false).slice(0, 1);
    const places = packFormation(one, { left: -2, right: -1.9 });
    expect(places.get(one[0].slot)!.x).toBeCloseTo(-1.95);
  });

  it('returns nothing for no summons', () => {
    expect(packFormation([], region).size).toBe(0);
  });

  it('measures a body by its widest box, and its height by its highest', () => {
    const sovereign = SUMMONS.find((s) => s.slot === 1)!;
    expect(boundsWidth(sovereign.bounds)).toBeCloseTo(1.9);
    expect(boundsTop(sovereign.bounds)).toBeCloseTo(2.25);
    expect(boundsTop([])).toBe(0);
  });
});
