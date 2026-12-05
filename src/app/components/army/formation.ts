import type { Box, SummonSlot } from './summons';

/**
 * Where the army stands, in screen metres: the character's plane's metre at his feet, carried straight
 * across the screen (x to the screen's right, 0 between his feet). The scene (ShadowArmy) turns a
 * place into the world: the point of the ground that shows at that place across the screen, `depth`
 * times as far from the camera as he is.
 *
 * The army's ground is the free part of the screen beside him: from the left edge of the screen to
 * the nearer of him and Igris (on desktops and tablets, where the text column used to be). Phones have
 * no room beside him: there the army is a carousel behind him instead (carousel.ts).
 *
 * The summons stand along it in their order, each as wide as its body (its bounds) shows at its
 * depth: spaced so none stands in another, and sized together to fill the ground (within `fit`).
 * Neighbours at different depths may tuck a little behind each other, as ranks do. With room to
 * spare they keep to the right, by him.
 */
export const FORMATION = {
  /** Room kept at the screen's edges (px) and before him or Igris (screen metres). */
  marginPx: 24,
  gap: 0.06,
  /** How much of the ground they fill at most, and the bounds on their size (a share of their model's). */
  fill: 0.94,
  fit: [0.72, 1.2] as const,
  /** Neighbours whose depths differ by more than `tuckDepth` may stand this share of their width behind each other. */
  tuck: 0.14,
  tuckDepth: 0.4,
  /** The widest gap kept between neighbours (screen metres). */
  maxGap: 0.12,
  /** Igris's widest reach to his right (the screen's left), kneeling (metres of his model, igris-kneel.glb). */
  igrisReach: 0.66,
} as const;

export interface RegionInput {
  /** The screen's edges (screen metres), with the camera unturned. */
  screenLeft: number;
  screenRight: number;
  /** Screen metres per CSS pixel. */
  metresPerPx: number;
  /** His poster window's left edge (screen metres). */
  characterLeft: number;
  /** Igris's feet (screen metres) and his size there (HERO.igris.place.scale), when he kneels beside the character. */
  igris: { x: number; scale: number } | null;
}

export interface Region {
  left: number;
  right: number;
}

/** The army's ground across the screen (screen metres). */
export function armyRegion(input: RegionInput, F = FORMATION): Region {
  const igrisLeft = input.igris ? input.igris.x - F.igrisReach * input.igris.scale : Infinity;
  const right = Math.min(input.characterLeft, igrisLeft) - F.gap;
  const margin = F.marginPx * input.metresPerPx;
  return { left: Math.min(input.screenLeft + margin, right - 0.2), right };
}

/** A summon as the formation sees it. */
export interface FormationEntry {
  slot: SummonSlot;
  /** Its order across the ground (0 at its left end, 1 at its right end). */
  order: number;
  /** How many times further from the camera than the character. */
  depth: number;
  /** Its size, as a share of its model's own. */
  scale: number;
  /** Its widest extent across (metres of the figure). */
  width: number;
}

export interface Placement {
  /** Across the screen (screen metres). */
  x: number;
  /** How many times further than him. */
  depth: number;
  /** Its size as a share of its model's own (its scale, fitted to the ground). */
  scale: number;
}

/** The widest of a figure's bounds (metres). */
export function boundsWidth(bounds: readonly Box[]): number {
  return bounds.reduce((w, b) => Math.max(w, b.x[1] - b.x[0]), 0);
}

/** The top of a figure's bounds (metres above its feet). */
export function boundsTop(bounds: readonly Box[]): number {
  return bounds.reduce((h, b) => Math.max(h, b.y[1]), 0);
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Where each summon stands on `region`. */
export function packFormation(entries: readonly FormationEntry[], region: Region, F = FORMATION): Map<SummonSlot, Placement> {
  const out = new Map<SummonSlot, Placement>();
  const n = entries.length;
  if (!n) return out;
  const sorted = [...entries].sort((a, b) => a.order - b.order);
  // Each one's width on the screen at its depth (screen metres, at scale 1), and the share of it that
  // may stand behind a neighbour at another depth: it is spaced by the rest (its slot), but the ends
  // of the line keep their whole width on the ground.
  const full = sorted.map((e) => (e.width * e.scale) / e.depth);
  const slot = full.map((w, i) => {
    const tucks = [sorted[i - 1], sorted[i + 1]].some((o) => o && Math.abs(o.depth - sorted[i].depth) > F.tuckDepth);
    return w * (tucks ? 1 - F.tuck : 1);
  });
  const ends = (k: number) => (full[0] - slot[0]) / 2 * k + (full[n - 1] - slot[n - 1]) / 2 * k;
  const span = region.right - region.left;
  const natural = slot.reduce((a, b) => a + b, 0) + ends(1);
  const fit = clamp((span * F.fill) / natural, F.fit[0], F.fit[1]);
  const total = natural * fit;
  let gap: number;
  if (total <= span) {
    // Room to spare: even gaps (no wider than maxGap), the group by him.
    gap = Math.min((span - total) / (n + 1), F.maxGap);
  } else {
    // Too many for the ground even at their smallest: they close up evenly, end to end.
    gap = n > 1 ? (span - total) / (n - 1) : 0;
  }
  const length = total + gap * (n - 1);
  // The line's left end: by him with room to spare, else at the ground's left edge (centred if alone).
  let x = (total <= span ? region.right - Math.max(gap, 0) - length : n > 1 ? region.left : region.left + (span - total) / 2) + ((full[0] - slot[0]) / 2) * fit;
  sorted.forEach((e, i) => {
    const w = slot[i] * fit;
    out.set(e.slot, { x: x + w / 2, depth: e.depth, scale: e.scale * fit });
    x += w + gap;
  });
  return out;
}
