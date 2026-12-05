import { BrainCircuit, Crown, Gauge, Monitor, Network, Server, ShieldCheck, Smartphone, type LucideIcon } from 'lucide-react';
import type { CircleSymbol } from './summons';

/**
 * The summons' skill symbols: the page's own icons (lucide). The circles draw them in the scene
 * (symbolAtlas.ts, in that cell of its atlas); the label and the window draw them on the page. Kept
 * apart from the atlas so that the page does not pull in three.js. The crown is the character's own.
 */
export const SYMBOL_ICONS: Record<CircleSymbol | 'monarch', LucideIcon> = {
  monitor: Monitor,
  smartphone: Smartphone,
  server: Server,
  network: Network,
  gauge: Gauge,
  brainCircuit: BrainCircuit,
  shieldCheck: ShieldCheck,
  monarch: Crown,
};

/** Each symbol's cell in the circles' atlas (4 × 2 cells). */
export const SYMBOL_CELLS: Record<CircleSymbol | 'monarch', number> = {
  monitor: 0,
  smartphone: 1,
  server: 2,
  network: 3,
  gauge: 4,
  brainCircuit: 5,
  shieldCheck: 6,
  monarch: 7,
};
