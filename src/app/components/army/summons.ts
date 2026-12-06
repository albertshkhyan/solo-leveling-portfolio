import type { SoldierModelName } from '@/types';

/**
 * The hero's shadow army: the skill cards (src/data/shadowArmy.ts, the source of truth for what each
 * one says) as summons that rise around the character at ARISE, one from each summoning circle. This
 * is where each summon is set up: which card it is, what rises (its model, Igris, or nothing yet),
 * where it stands, how it rises and idles, where its label hangs, what the pointer hits, its colour,
 * its circle's symbol, and which of the career's lines its window quotes.
 *
 * Igris is the Backend & APIs card: he rises where the summon scene puts him (Igris.tsx), so his
 * place is his own, not set here.
 */

/** A card's place in the army: its card's id. */
export type SummonSlot = 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** How a summon comes out of its circle. */
export type Emergence =
  /** Up out of a pool of shadow, as Igris rises (swallowed below its surface, a line of light at it). */
  | 'pool'
  /** Out of a cloud of black smoke that gathers on the circle, his body thickening out of it. */
  | 'smoke'
  /** Dark energy pours down him from above, building him head first. */
  | 'darkEnergy'
  /** Sparks drawn in from around the circle rebuild him, grain by grain. */
  | 'particles'
  /** A column of light stands up from the circle; he is in it as it fades. */
  | 'column';

/** How a summon idles once risen. */
export type IdleStyle =
  /** Feet planted: breathing, a slow sway. */
  | 'planted'
  /** Off the ground (a robe that never touches it, or wings): a slow bob and drift. */
  | 'float'
  /** A heavy beast: deep, slow breaths that lift the shoulders. */
  | 'beast';

/** What rises: a model (public/models/army), Igris (his own component), or nothing yet. */
export type SummonBody =
  | { kind: 'model'; model: SoldierModelName }
  | { kind: 'igris' }
  /** Waits for its model: in production it does not summon; in development a plain placeholder
   *  (clearly one, never another character) stands in so its place and animations can be tested. */
  | { kind: 'pending' };

/** The skill symbol at the heart of a circle: a lucide icon (rendered into the circles' atlas). */
export type CircleSymbol = 'monitor' | 'smartphone' | 'server' | 'network' | 'gauge' | 'brainCircuit' | 'shieldCheck';

/** Metres from between a figure's feet: x to its left, y up, z toward the viewer. */
export type Vec3 = readonly [number, number, number];

/** A box in metres from between a figure's feet. */
export interface Box {
  x: readonly [number, number];
  y: readonly [number, number];
  z: readonly [number, number];
}

/** Where a summon stands beside him, on desktops and tablets (formation.ts packs the army from these; phones have the carousel, carousel.ts). */
export interface Place {
  /** Its order across the army's ground: 0 its left end, 1 its right end (by the character). */
  x: number;
  /** How many times further from the camera than the character: deeper stands smaller and higher. */
  depth: number;
}

/** A line of the career (src/data/career.ts) that a summon's window quotes, word for word. */
export interface ExperienceLine {
  role: string;
  line: string;
}

export interface SummonSpec {
  slot: SummonSlot;
  /** The card it is (src/data/shadowArmy.ts): its name, title, colours, skills and tooling. */
  soldierId: number;
  body: SummonBody;
  /** Its rank in the formation, for the order it rises in and what it stands behind. */
  row: 'front' | 'middle' | 'back';
  /** Where it stands (desktop and tablet; phones have the carousel). Igris's own place is used for him. */
  place: Place;
  /** Its size, as a share of its model's own (the models are all about 2.28 m tall). */
  scale: number;
  /** Its turn, degrees (+ toward its left), on top of facing the camera. */
  yawDeg: number;
  /** How far above the ground it idles (metres; floating figures). */
  groundOffset: number;
  emergence: Emergence;
  /** Seconds after the word ARISE that it starts to rise. */
  emergeAfter: number;
  idle: IdleStyle;
  /** Where its label hangs from: above its head (metres from between its feet). */
  labelAnchor: Vec3;
  /** What the pointer hits (metres from between its feet): its body, not the space around it. */
  bounds: readonly Box[];
  /**
   * Phones: the width (metres) the carousel fits it by, when narrower than its bounds: for long,
   * thin wings that may reach past the screen's edges, so they do not shrink the body between them.
   */
  carouselWidth?: number;
  /** Its aura and its circle's light. */
  aura: string;
  symbol: CircleSymbol;
  /** Its circle's radius (metres). */
  circleRadius: number;
  /** The projects of src/data/projects.ts its window lists, by name. */
  projects: readonly string[];
  /** The career lines its window quotes. */
  experience: readonly ExperienceLine[];
}

/** The placeholder's height (metres): a plain figure, smaller than the soldiers. */
export const PLACEHOLDER_HEIGHT = 1.8;

export const SUMMONS: readonly SummonSpec[] = [
  {
    slot: 1,
    soldierId: 1,
    body: { kind: 'model', model: 'sovereign' },
    row: 'front',
    place: { x: 0.74, depth: 2.7 },
    scale: 1,
    yawDeg: 14,
    groundOffset: 0,
    emergence: 'column',
    emergeAfter: 0.1,
    idle: 'planted',
    labelAnchor: [0, 2.3, 0],
    bounds: [
      { x: [-0.45, 0.45], y: [0, 2.25], z: [-0.35, 0.35] },
      { x: [-0.95, 0.95], y: [1.15, 2.2], z: [-0.4, 0.3] },
    ],
    aura: '#9b7bff',
    symbol: 'monitor',
    circleRadius: 0.8,
    projects: ['Sigma', 'Unico', 'Postcards', 'Vendo', 'GiftReggies'],
    experience: [
      { role: 'past-2', line: 'Implemented Sigma Marketplace UI, including product discovery, filters, and checkout with React and TypeScript' },
      { role: 'past-fullstack', line: 'Developed admin SPA with React 18, Vite, TypeScript, RTK Query, and route guards' },
      { role: 'past-3', line: 'Developed responsive React interfaces for dashboards, forms, and product catalogues' },
    ],
  },
  {
    // The Crimson Winged Reaper: shorter than the others (1.75 m), his wings wider (2.28 m); he
    // hovers on his toes. In the formation he stands mid-line, between the Warlord and the
    // Colossus, a rank behind the one and before the other (more than FORMATION.tuckDepth from
    // each, so his wings may tuck): they pass behind the Warlord and over the Colossus.
    slot: 2,
    soldierId: 2,
    body: { kind: 'model', model: 'reaper' },
    row: 'back',
    place: { x: 0.45, depth: 4.1 },
    scale: 1,
    yawDeg: 18,
    groundOffset: 0.25,
    emergence: 'particles',
    emergeAfter: 0.75,
    idle: 'float',
    labelAnchor: [0, 1.85, 0],
    bounds: [
      { x: [-0.42, 0.42], y: [0, 1.75], z: [-0.3, 0.3] },
      // His wings, behind him.
      { x: [-1.15, 1.15], y: [0.25, 1.15], z: [-0.36, -0.1] },
    ],
    // In front on a phone about as tall as the character, as the others are: his wingtips pass the
    // screen's edges.
    carouselWidth: 1.6,
    aura: '#ff2d55',
    symbol: 'smartphone',
    circleRadius: 0.7,
    projects: ['My Fits', 'TeeSheet', 'Mementix', 'Reserve-Me', 'MooMovesYou'],
    experience: [
      { role: 'current', line: 'Designed and implemented core flows for My Fits, Tee Sheet, and Mementix using React Native, TypeScript, and Expo' },
      { role: 'current', line: 'Implemented deep linking, sharing, and push notification systems for re-engagement and real-time updates' },
      { role: 'past-1', line: 'Implemented core app flows for MooMovesYou and Vendo using React Native and Redux' },
    ],
  },
  {
    slot: 3,
    soldierId: 3,
    body: { kind: 'igris' },
    row: 'front',
    place: { x: 1, depth: 1.3 },
    scale: 1,
    yawDeg: 0,
    groundOffset: 0,
    emergence: 'pool',
    emergeAfter: 0,
    idle: 'planted',
    // Kneeling (he stands only once the System is called); Igris.tsx moves it as he stands.
    labelAnchor: [0, 1.85, 0],
    bounds: [{ x: [-0.55, 0.75], y: [0, 1.75], z: [-0.6, 0.4] }],
    aura: '#7b5cff',
    symbol: 'server',
    circleRadius: 0.75,
    projects: ['MooMovesYou', 'Postcards', 'TeeSwap', 'GiftReggies'],
    experience: [
      { role: 'past-fullstack', line: 'Built NestJS admin API with secure auth and protected endpoints' },
      { role: 'past-1', line: 'Integrated REST APIs for quotes, orders, notifications, and real-time logistics data' },
      { role: 'past-3', line: 'Integrated REST APIs for authentication, orders, and profile management' },
    ],
  },
  {
    slot: 4,
    soldierId: 4,
    body: { kind: 'model', model: 'warlord' },
    row: 'middle',
    place: { x: 0.36, depth: 3.3 },
    scale: 1,
    yawDeg: 22,
    groundOffset: 0,
    emergence: 'darkEnergy',
    emergeAfter: 0.3,
    idle: 'planted',
    labelAnchor: [0, 2.35, 0],
    bounds: [
      { x: [-0.5, 0.5], y: [0, 2.25], z: [-0.4, 0.45] },
      { x: [-0.95, 1.15], y: [0.3, 1.7], z: [-0.45, 0.6] },
    ],
    aura: '#3ba4ff',
    symbol: 'network',
    circleRadius: 0.85,
    projects: [],
    experience: [{ role: 'current', line: 'Set up and maintained CI/CD pipelines and app configuration for iOS and Android releases' }],
  },
  {
    slot: 5,
    soldierId: 5,
    body: { kind: 'model', model: 'archmage' },
    row: 'middle',
    place: { x: 0.97, depth: 3.7 },
    scale: 1,
    yawDeg: -6,
    groundOffset: 0.22,
    emergence: 'smoke',
    emergeAfter: 0.5,
    idle: 'float',
    labelAnchor: [0, 2.35, 0],
    bounds: [{ x: [-0.6, 0.6], y: [0, 2.25], z: [-0.3, 0.4] }],
    aura: '#c06bff',
    symbol: 'gauge',
    circleRadius: 0.8,
    projects: [],
    experience: [
      { role: 'past-2', line: 'Raised performance and Lighthouse scores through code splitting and asset optimization' },
      { role: 'current', line: 'Improved launch performance and navigation responsiveness through lazy loading and profiling' },
      { role: 'past-1', line: 'Improved load times and interaction latency on key screens with memoization and virtualization' },
    ],
  },
  {
    slot: 6,
    soldierId: 6,
    body: { kind: 'model', model: 'colossus' },
    row: 'back',
    place: { x: 0.55, depth: 4.6 },
    scale: 1.08,
    yawDeg: 10,
    groundOffset: 0,
    emergence: 'pool',
    emergeAfter: 0.95,
    idle: 'beast',
    labelAnchor: [0, 2.3, 0],
    bounds: [{ x: [-0.72, 0.68], y: [0, 2.2], z: [-0.45, 0.45] }],
    aura: '#38bdf8',
    symbol: 'brainCircuit',
    circleRadius: 0.85,
    projects: [],
    experience: [],
  },
  {
    // The Voidflame Titan, standing: his legs, his shoulders and forearms with their streaming fire
    // (his widest), and his skull under its crown of fire.
    slot: 7,
    soldierId: 7,
    body: { kind: 'model', model: 'voidflame' },
    row: 'back',
    place: { x: 0.02, depth: 4.6 },
    scale: 1,
    yawDeg: 12,
    groundOffset: 0,
    emergence: 'smoke',
    emergeAfter: 1.15,
    idle: 'beast',
    labelAnchor: [0, 2.35, 0],
    bounds: [
      { x: [-0.4, 0.43], y: [0, 0.75], z: [-0.3, 0.26] },
      { x: [-0.58, 0.53], y: [0.75, 1.75], z: [-0.33, 0.19] },
      { x: [-0.38, 0.32], y: [1.75, 2.29], z: [-0.26, 0.07] },
    ],
    aura: '#b44dff',
    symbol: 'shieldCheck',
    circleRadius: 0.8,
    projects: ['MooMovesYou'],
    experience: [
      { role: 'past-3', line: 'Contributed unit and integration tests to keep regressions low' },
      { role: 'past-3', line: 'Achieved 80% code coverage with tests' },
      { role: 'past-1', line: 'Helped stabilize release quality by fixing crashers, edge cases, and platform-specific issues' },
    ],
  },
];

/** A summon of this build: whether it rises with its real body, or a placeholder (development only). */
export interface ActiveSummon {
  spec: SummonSpec;
  placeholder: boolean;
}

/**
 * The summons that rise in a build. A summon still waiting for its model rises as the placeholder in
 * development builds only; in production it stays down until its model is added (set its `body`).
 */
export function activeSummons(dev: boolean, specs: readonly SummonSpec[] = SUMMONS): ActiveSummon[] {
  return specs
    .filter((spec) => spec.body.kind !== 'pending' || dev)
    .map((spec) => ({ spec, placeholder: spec.body.kind === 'pending' }));
}

export function summonSpec(slot: SummonSlot, specs: readonly SummonSpec[] = SUMMONS): SummonSpec {
  const spec = specs.find((s) => s.slot === slot);
  if (!spec) throw new Error(`No summon in slot ${slot}`);
  return spec;
}
