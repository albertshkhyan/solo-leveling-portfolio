import * as THREE from 'three';
import type { SoldierModelName } from '@/types';

/**
 * The soldiers' models (public/models/army, built by scripts/blender/shadow.py) and their look: shared
 * by their cards (SoldierModel.tsx) and the hero's army (ShadowArmy.tsx), so both draw them alike.
 */

/** shadow.py's SHADOWS[name]['card'], in the same linear RGB. */
export interface CardLook {
  body: number;
  shade: [number, number, number];
  lift: [[number, number], number] | null;
  bright: [[number, number], number] | null;
  edge: [number, number, number];
  edgeStrength: number;
  rim: [number, number, number];
  rimAt: [number, number];
  rimStrength: number;
}

export const MODELS_URL = `${import.meta.env.BASE_URL}models/army/`;

const VIOLET_RIM: Pick<CardLook, 'rim' | 'rimAt' | 'rimStrength'> = { rim: [0.55, 0.38, 1.0], rimAt: [0.86, 0.95], rimStrength: 0.6 };

export const SOLDIER_MODELS: Record<SoldierModelName, { url: string; look: CardLook }> = {
  sovereign: {
    url: `${MODELS_URL}sovereign.glb?v=1`,
    look: {
      body: 0.32,
      shade: [0.06, 0.05, 0.13],
      lift: [[0.05, 0.1], 0.45],
      bright: [[0.1, 0.25], 1.8],
      edge: [0.86, 0.76, 1.0],
      edgeStrength: 1.3,
      ...VIOLET_RIM,
    },
  },
  archmage: {
    url: `${MODELS_URL}archmage.glb?v=1`,
    look: {
      body: 0.32,
      shade: [0.06, 0.05, 0.13],
      lift: [[0.035, 0.07], 0.5],
      bright: [[0.08, 0.3], 0.8],
      edge: [0.62, 0.45, 1.0],
      edgeStrength: 0.7,
      ...VIOLET_RIM,
    },
  },
  warlord: {
    url: `${MODELS_URL}warlord.glb?v=1`,
    look: {
      body: 0.36,
      shade: [0.04, 0.05, 0.14],
      lift: [[0.05, 0.2], 0.28],
      bright: null,
      edge: [0.55, 0.85, 1.0],
      edgeStrength: 1.2,
      rim: [0.35, 0.6, 1.0],
      rimAt: [0.86, 0.95],
      rimStrength: 0.9,
    },
  },
  colossus: {
    url: `${MODELS_URL}colossus.glb?v=1`,
    look: {
      body: 0.44,
      shade: [0.04, 0.05, 0.14],
      lift: [[0.02, 0.1], 0.35],
      bright: null,
      edge: [0.55, 0.85, 1.0],
      edgeStrength: 1.2,
      rim: [0.35, 0.6, 1.0],
      rimAt: [0.86, 0.95],
      rimStrength: 0.9,
    },
  },
  reaper: {
    url: `${MODELS_URL}reaper.glb?v=1`,
    look: {
      body: 0.28,
      shade: [0.07, 0.03, 0.08],
      lift: [[0.08, 0.22], 0.8],
      bright: null,
      edge: [1.0, 0.1, 0.16],
      edgeStrength: 1.8,
      rim: [1.0, 0.15, 0.25],
      rimAt: [0.86, 0.95],
      rimStrength: 1.0,
    },
  },
  voidflame: {
    url: `${MODELS_URL}voidflame.glb?v=1`,
    look: {
      body: 0.3,
      shade: [0.06, 0.05, 0.13],
      lift: [[0.15, 0.45], 0.3],
      bright: null,
      edge: [0.75, 0.6, 1.0],
      edgeStrength: 0.9,
      ...VIOLET_RIM,
    },
  },
  knight: {
    url: `${MODELS_URL}knight.glb?v=1`,
    look: {
      body: 0.32,
      shade: [0.04, 0.05, 0.14],
      lift: [[0.1, 0.2], 0.3],
      bright: [[0.2, 0.35], 1.2],
      edge: [0.55, 0.85, 1.0],
      edgeStrength: 1.2,
      rim: [0.35, 0.6, 1.0],
      rimAt: [0.86, 0.95],
      rimStrength: 0.9,
    },
  },
};


export const linear = (c: readonly [number, number, number]) => new THREE.Color().setRGB(c[0], c[1], c[2]);
