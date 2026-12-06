/**
 * The Experience path's scene, laid out from the page: each role's card is HTML, and the 3D stage
 * (ExperienceStage.tsx) draws the world round them in the same coordinates, the "field" (the
 * section's full width, CSS px from its top-left, y down). The stage looks at it with no
 * perspective, one unit to a CSS pixel, and every model is turned the same few degrees toward the
 * viewer (VIEW.tilt), so the islands' tops show under the cards wherever they are.
 *
 * The models (public/models/experience/, from scripts/models/prepare-env.mjs) are the user's Meshy
 * generations, each normalised: 1 across, lowest point at 0, centred.
 */

const BASE = import.meta.env.BASE_URL;

export const MODELS = {
  /** "Violet Sky Citadel": a floating island, its flat top at ISLAND.top, a rune on its front. */
  island: `${BASE}models/experience/island.glb?v=1`,
  /** "Violet Dominion Portal": a gate on a floating rock, an orb of violet light in its arch. */
  portal: `${BASE}models/experience/portal.glb?v=1`,
  /** "Violet Rift Mountain": a rock with glowing cracks, the ledge at the path's foot. */
  ledge: `${BASE}models/experience/ledge.glb?v=1`,
  /** "Shadowbound Vigil": a figure in a long coat, 1 tall, facing +z. */
  vigil: `${BASE}models/experience/vigil.glb?v=1`,
} as const;

/** How the world is seen: the degrees every model is turned toward the viewer (its top tipped back). */
export const VIEW = { tilt: 8 } as const;
const RAD = Math.PI / 180;
const COS = Math.cos(VIEW.tilt * RAD);
const SIN = Math.sin(VIEW.tilt * RAD);

export const ISLAND = {
  /** The model's flat top, up from its tip (it is 1 across). */
  top: 0.4076,
  /** Its width under a card, a share of the card's. */
  span: 1.12,
  /** Its height and depth, shares of the model's: its rock a little shallower, its top a narrow ellipse under the card. */
  squash: [0.82, 0.42] as const,
  /** Its top's centre line, below its card's foot (CSS px): the card stands on it. */
  sink: 3,
  /** The rune on its front, in the model's units (its glow is drawn there). */
  rune: [0, 0.328, 0.485] as const,
} as const;

export const PORTAL = {
  /** Its width (CSS px): a share of the field's, within bounds; on phones, a share of the screen's. */
  share: 0.24,
  min: 260,
  max: 470,
  phoneShare: 0.7,
  /** The model's height, a share of its width. */
  height: 0.7974,
  /** How far its rock's tip tucks behind the first card's top, a share of its width. */
  tuck: 0.1,
  /**
   * How far below the field's top its spires stay on a wider screen (CSS px): the site's fixed bar
   * (80 px) covers the section's top when its link brings it into view.
   */
  clear: 88,
  /** Its centre, across the first card (a share of the card's width from its left). */
  across: 0.8,
  /** The orb in its arch, in the model's units, and its radius. */
  orb: [0, 0.414, -0.04] as const,
  orbRadius: 0.17,
} as const;

export const FIGURE = {
  /** Its height (CSS px): a share of the field's width, within bounds; on phones, of the screen's. */
  share: 0.27,
  min: 320,
  max: 560,
  phoneShare: 0.56,
  /** Where it stands across the path's column (a share of the column's width, from its left: left of it, in the margin). */
  across: -0.1,
  phoneAcross: 0.3,
  /** It faces into the world, turned this far toward the path (degrees from facing straight in). */
  turn: 24,
  /** The ledge's width, a share of the figure's height; how far its base sinks below the field's foot (a share of its width). */
  ledge: 1.3,
  ledgeSink: 0.1,
  /** The ledge's centre, right of the figure's feet (a share of the ledge's width). */
  ledgeShift: 0.12,
  /** The rock's height, a share of its width (the model's). */
  ledgeHeight: 0.3611,
  /**
   * Its coat in the wind, in the model's units (it is 1 tall): the upright line its body stands on
   * (x, z, through its boots and its head), the way its coat is blown (x, z: its tails and the scarf
   * at its shoulders fly out that way), and how far downwind of that line the wind starts to take the
   * cloth and takes it fully. Its hands and its legs stay nearer the line than the start: only the
   * cloth moves.
   */
  coat: { axis: [-0.173, 0.135], downwind: [0.81, -0.59], from: 0.16, to: 0.45 },
} as const;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What the page measured: everything the stage places is worked out from it. */
export interface PathFrame {
  /** The field's size: the section's full width, and its height (CSS px). */
  width: number;
  height: number;
  /** The path's column (its list) across the field. */
  column: { x: number; w: number };
  /** Each role's card, top first (CSS px in the field, without transforms). */
  cards: Box[];
  /** The foot of the section's header (y). */
  headerBottom: number;
  /** One column, on a phone: the gate floats between the header and the path. */
  phone: boolean;
}

export interface IslandPlace {
  /** Its centre across, and its top's centre (the card's foot). */
  cx: number;
  top: number;
  width: number;
  /** Its lowest point, and its top's front rim (y). */
  tip: number;
  front: number;
}

export interface Bolt {
  from: [number, number];
  to: [number, number];
  /** Which side of the path it runs down: +1 right, -1 left. */
  side: 1 | -1;
  seed: number;
}

export interface SceneLayout {
  islands: IslandPlace[];
  /** The gate: its centre across, its rock's tip (y) and its width. */
  portal: { cx: number; tip: number; width: number } | null;
  /** The rock at the path's foot: its centre across, its base (y) and width. */
  ledge: { cx: number; base: number; width: number };
  /** The figure on it: where its feet are across, and its height (it stands on the rock's surface there). */
  figure: { x: number; height: number; turn: number };
  /** Lightning up the path: from the rock to the lowest island, and from each island down to the one below. */
  bolts: Bolt[];
  /** Loose rocks drifting beside the path. */
  debris: { x: number; y: number; size: number; seed: number }[];
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The island under a card. */
export function islandUnder(card: Box): IslandPlace {
  const width = card.w * ISLAND.span;
  const top = card.y + card.h + ISLAND.sink;
  const height = width * ISLAND.top * ISLAND.squash[0];
  const depth = width * ISLAND.squash[1];
  return { cx: card.x + card.w / 2, top, width, tip: top + height * COS, front: top + (depth / 2) * SIN };
}

/**
 * A bolt from the island above down to the one below, on the side where the upper one reaches past
 * the lower card (so the cards do not hide it): out of the upper island's rock (its underside narrows
 * to the tip, so a little in from where it is widest) to the lower island's end.
 */
function boltBetween(upper: IslandPlace, lower: IslandPlace, i: number): Bolt {
  const dx = upper.cx - lower.cx;
  const side: 1 | -1 = Math.abs(dx) > 4 ? (dx > 0 ? 1 : -1) : i % 2 === 0 ? 1 : -1;
  return {
    from: [upper.cx + side * 0.24 * upper.width, upper.top + 0.38 * (upper.tip - upper.top)],
    to: [lower.cx + side * 0.46 * lower.width, lower.top + 8],
    side,
    seed: i + 1,
  };
}

/** Where everything goes, from what the page measured. */
export function sceneLayout(frame: PathFrame): SceneLayout {
  const { width: W, height: H, column, cards, phone } = frame;
  const islands = cards.map(islandUnder);

  // The gate over the first card (on a phone, between the header and the first card), never over the
  // header, its spires below the site's bar.
  let portal: SceneLayout['portal'] = null;
  const first = cards[0];
  if (first) {
    const wanted = phone ? PORTAL.phoneShare * W : clamp(PORTAL.share * W, PORTAL.min, PORTAL.max);
    const lift = PORTAL.height - PORTAL.tuck;
    const room = phone ? first.y - frame.headerBottom + 12 : first.y - PORTAL.clear;
    const width = Math.min(wanted, room / lift);
    if (width >= 120) {
      const cx = phone ? W * 0.5 : Math.min(first.x + PORTAL.across * first.w, W - 0.36 * width);
      portal = { cx, tip: first.y + PORTAL.tuck * width, width };
    }
  }

  // The figure on its rock at the foot, left of the path, looking up it.
  const height = phone ? clamp(FIGURE.phoneShare * W, 200, 320) : clamp(FIGURE.share * W, FIGURE.min, FIGURE.max);
  // (never so near the field's edge that its coat, flying out behind it, is cut off)
  const x = phone ? W * FIGURE.phoneAcross : Math.max(height * 0.32, column.x + FIGURE.across * column.w);
  const ledgeWidth = height * FIGURE.ledge;
  const ledge = { cx: x + FIGURE.ledgeShift * ledgeWidth, base: H + FIGURE.ledgeSink * ledgeWidth, width: ledgeWidth };
  const figure = { x, height, turn: FIGURE.turn };

  // Lightning: up from the rock to the lowest island, then between each island and the next.
  const bolts: Bolt[] = [];
  for (let i = 0; i + 1 < islands.length; i++) bolts.push(boltBetween(islands[i], islands[i + 1], i));
  const last = islands[islands.length - 1];
  if (last) {
    const rockTop = ledge.base - ledgeWidth * FIGURE.ledgeHeight * COS;
    bolts.push({
      from: [last.cx - 0.46 * last.width, last.top + 8],
      to: [ledge.cx + 0.3 * ledgeWidth, rockTop + 0.35 * (ledge.base - rockTop)],
      side: -1,
      seed: islands.length + 1,
    });
  }

  // Loose rocks beside the path: by each gap between two islands, on the side away from the cards,
  // not over the header or the figure.
  const debris: SceneLayout['debris'] = [];
  const figureTop = ledge.base - ledgeWidth * FIGURE.ledgeHeight - height;
  for (let i = 0; i + 1 < islands.length; i++) {
    const a = islands[i];
    const b = islands[i + 1];
    const y = (a.tip + b.top) / 2 - 20;
    const away = (a.cx + b.cx) / 2 > column.x + column.w / 2 ? -1 : 1;
    const size = phone ? 18 + ((i * 7) % 3) * 5 : 30 + ((i * 11) % 4) * 9;
    const across = phone
      ? (away > 0 ? W - 22 : 22)
      : away > 0
        ? Math.min(W - size, column.x + column.w * 1.02)
        : Math.max(size, column.x + column.w * 0.1 - 30 * (i % 2));
    if (y < frame.headerBottom + 40) continue;
    if (!phone && away < 0 && y > figureTop - 80) continue;
    debris.push({ x: across, y, size, seed: i + 3 });
  }

  return { islands, portal, ledge, figure, bolts, debris };
}

/** A seeded random sequence (mulberry32). */
export function seeded(seed: number) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A bolt's line: from its start to its end, bowed outward (its side) and jagged like lightning,
 * `n` + 1 points, the ends exact.
 */
export function boltPoints(bolt: Bolt, n = 28, jag = 7): [number, number][] {
  const [x0, y0] = bolt.from;
  const [x1, y1] = bolt.to;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  // Perpendicular to the chord, pointing to the bolt's side.
  let px = -dy / len;
  let py = dx / len;
  if (px * bolt.side < 0) {
    px = -px;
    py = -py;
  }
  const bow = Math.min(60, len * 0.18);
  const rand = seeded(bolt.seed * 7919);
  const points: [number, number][] = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const ends = Math.sin(Math.PI * t);
    const kink = k === 0 || k === n ? 0 : (rand() - 0.5) * 2 * jag * Math.sqrt(ends);
    const out = bow * ends + kink;
    points.push([x0 + dx * t + px * out, y0 + dy * t + py * out]);
  }
  return points;
}
