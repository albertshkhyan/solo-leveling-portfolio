import data from '@/assets/devices/devices.json';
import both0Rim from '@/assets/devices/both-0-rim.webp';
import both0 from '@/assets/devices/both-0.webp';
import both1Rim from '@/assets/devices/both-1-rim.webp';
import both1 from '@/assets/devices/both-1.webp';
import laptop0Rim from '@/assets/devices/laptop-0-rim.webp';
import laptop0 from '@/assets/devices/laptop-0.webp';
import phones0Rim from '@/assets/devices/phones-0-rim.webp';
import phones0 from '@/assets/devices/phones-0.webp';
import phones1Rim from '@/assets/devices/phones-1-rim.webp';
import phones1 from '@/assets/devices/phones-1.webp';
import type { ProjectPlatform } from '@/types';

/**
 * The devices on the project cards, from scripts/blender/devices.py: a laptop and a phone (Meshy AI
 * models), drawn as pictures, one device to a layer, each screen's glass cut out; and the same
 * models live (public/models/projects/), which a device becomes when it is chosen and flown to the
 * viewer. A card lays a screen of its own (HTML) under each cut-out, warped to its corners, so its
 * project shows on the device.
 */

export type DeviceKind = 'laptop' | 'phone';
export type DeviceSetName = 'laptop' | 'phones' | 'both';
export type Point = readonly [number, number];
/** Top left, top right, bottom right, bottom left. */
export type Quad = readonly [Point, Point, Point, Point];
export type Vec3 = readonly [number, number, number];

/** One device of a set, drawn on a layer of its own, the size of the set's picture. */
export interface DeviceLayer {
  kind: DeviceKind;
  image: string;
  /** Its edges, lit by the rim lights alone: a mask the card lights in its project's colour. */
  rim: string;
  /** Where its screen's corners are in the picture: shares of its width and height, from its top left. */
  corners: Quad;
  /** Its convex outline in the picture (the same shares): where it can be pointed at. */
  outline: readonly Point[];
  /** Where the live model stands before the set's camera (column-major, the camera's space: x right, y up, looking down -z). */
  model: readonly number[];
}

/** A light of the studio the pictures were drawn in: a soft square (three.js's RectAreaLight), in the set's camera's space. */
export interface StudioLight {
  at: Vec3;
  /** The point it faces. */
  look: Vec3;
  /** Its side. */
  size: number;
  /** Linear RGB. */
  color: Vec3;
  /** Its radiance (RectAreaLight's intensity). */
  intensity: number;
}

export interface DeviceSet {
  /** The picture's size as rendered, in its pixels. */
  width: number;
  height: number;
  /** The camera it was drawn through, in its pixels: focal lengths, and the principal point from its top left. */
  camera: { fx: number; fy: number; cx: number; cy: number };
  /** Its devices, back to front: one in front covers one behind it. */
  layers: readonly DeviceLayer[];
  /**
   * The studio it was drawn in, as its camera saw it: its lights, and the turn (3 × 3, column-major)
   * that takes the sky the metal reflects (drawn y up) into the camera's space.
   */
  studio: { lights: readonly StudioLight[]; sky: readonly number[] };
}

/** A live model: where its screen is and how big it is, in its own coordinates (y up, the glass facing +z). */
export interface DeviceModel {
  url: string;
  screen: {
    /** The glass's corners: top left, top right, bottom right, bottom left. */
    corners: readonly [Vec3, Vec3, Vec3, Vec3];
    normal: Vec3;
    right: Vec3;
    up: Vec3;
    /** Its width and height. */
    size: readonly [number, number];
    /** Its corners' radius, at the top and at the bottom. */
    radius: readonly [number, number];
  };
  box: { min: Vec3; max: Vec3 };
}

/**
 * A screen's own size in CSS px, before it is warped onto its glass: the glass's proportions (the
 * laptop's from rim to rim, the phone's inside its bezel). Its content is laid out at this size.
 */
export const SCREEN_SIZE: Record<DeviceKind, { width: number; height: number }> = {
  laptop: { width: 490, height: 300 },
  phone: { width: 220, height: 482 },
};

/**
 * Where the display is inside each screen (SCREEN_SIZE px): inside the laptop's black bezel (its
 * notch's row at the top), as LaptopScreen draws it; the phone's display is its whole glass.
 */
export const DISPLAY_INSET: Record<DeviceKind, { left: number; right: number; top: number; bottom: number }> = {
  laptop: { left: 9, right: 9, top: 12, bottom: 8 },
  phone: { left: 0, right: 0, top: 0, bottom: 0 },
};

const PICTURES: Record<DeviceSetName, readonly { image: string; rim: string }[]> = {
  laptop: [{ image: laptop0, rim: laptop0Rim }],
  phones: [
    { image: phones0, rim: phones0Rim },
    { image: phones1, rim: phones1Rim },
  ],
  both: [
    { image: both0, rim: both0Rim },
    { image: both1, rim: both1Rim },
  ],
};

type SetData = (typeof data.sets)[DeviceSetName];

function setFrom(name: DeviceSetName, d: SetData): DeviceSet {
  return {
    width: d.width,
    height: d.height,
    camera: d.camera,
    studio: d.studio as unknown as DeviceSet['studio'],
    layers: d.layers.map((layer, i) => ({
      kind: layer.kind as DeviceKind,
      ...PICTURES[name][i],
      corners: layer.corners as unknown as Quad,
      outline: layer.outline as unknown as Point[],
      model: layer.model,
    })),
  };
}

/** The pictures' sets (src/assets/devices/devices.json, from scripts/blender/devices.py). */
export const DEVICE_SETS: Record<DeviceSetName, DeviceSet> = {
  laptop: setFrom('laptop', data.sets.laptop),
  phones: setFrom('phones', data.sets.phones),
  both: setFrom('both', data.sets.both),
};

const modelUrl = (kind: DeviceKind) => `${import.meta.env.BASE_URL}models/projects/${kind}.glb?v=2`;

/** The live models (public/models/projects/, packed by scripts/models/pack-glb.mjs). */
export const DEVICE_MODELS: Record<DeviceKind, DeviceModel> = {
  laptop: { url: modelUrl('laptop'), ...(data.models.laptop as unknown as Omit<DeviceModel, 'url'>) },
  phone: { url: modelUrl('phone'), ...(data.models.phone as unknown as Omit<DeviceModel, 'url'>) },
};

/** The devices a project is shown on: a laptop for the web, phones for mobile, the laptop and a phone for both. */
export function deviceSetFor(platforms: readonly ProjectPlatform[]): DeviceSetName {
  const web = platforms.includes('web');
  const mobile = platforms.includes('mobile');
  if (web && mobile) return 'both';
  return mobile ? 'phones' : 'laptop';
}

/** Where a set's picture is drawn in a `width` × `height` box: fitted inside it, centred (as `object-fit: contain`). */
export function pictureIn(set: DeviceSet, width: number, height: number): { left: number; top: number; width: number; height: number } {
  const aspect = set.width / set.height;
  const w = Math.min(width, height * aspect);
  const h = w / aspect;
  return { left: (width - w) / 2, top: (height - h) / 2, width: w, height: h };
}

/**
 * The projective map that takes a `width` × `height` box (CSS px, from its top left) onto `quad`
 * (CSS px), as a CSS matrix3d (with transform-origin 0 0). Heckbert's square-to-quad map, with the
 * box scaled to the unit square first.
 */
export function quadTransform(width: number, height: number, quad: Quad): string {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = quad;
  const sx = x0 - x1 + x2 - x3;
  const sy = y0 - y1 + y2 - y3;
  let g = 0;
  let h = 0;
  if (sx !== 0 || sy !== 0) {
    const dx1 = x1 - x2;
    const dx2 = x3 - x2;
    const dy1 = y1 - y2;
    const dy2 = y3 - y2;
    const det = dx1 * dy2 - dx2 * dy1;
    g = (sx * dy2 - dx2 * sy) / det;
    h = (dx1 * sy - sx * dy1) / det;
  }
  const a = x1 - x0 + g * x1;
  const b = x3 - x0 + h * x3;
  const d = y1 - y0 + g * y1;
  const e = y3 - y0 + h * y3;
  // Columns of the 4 × 4 matrix acting on (x, y, 0, 1): x' = (a x/w + b y/h + x0) / (g x/w + h y/h + 1).
  const m = [a / width, d / width, 0, g / width, b / height, e / height, 0, h / height, 0, 0, 1, 0, x0, y0, 0, 1];
  return `matrix3d(${m.map((v) => +v.toPrecision(12)).join(',')})`;
}

/** Where `quad`'s share-of-the-picture corners fall in a picture drawn `width` × `height` CSS px. */
export function quadIn(quad: Quad, width: number, height: number): Quad {
  const at = ([x, y]: Point): Point => [x * width, y * height];
  return [at(quad[0]), at(quad[1]), at(quad[2]), at(quad[3])];
}

/** An outline as a CSS clip-path polygon, its points shares of the box. */
export function outlinePath(outline: readonly Point[]): string {
  return `polygon(${outline.map(([x, y]) => `${(x * 100).toFixed(2)}% ${(y * 100).toFixed(2)}%`).join(', ')})`;
}

/** How far a device's glass's centre is before its set's camera (its depth: the camera's -z). */
export function glassDepth(layer: DeviceLayer): number {
  const c = DEVICE_MODELS[layer.kind].screen.corners;
  const [x, y, z] = [0, 1, 2].map((k) => (c[0][k] + c[1][k] + c[2][k] + c[3][k]) / 4);
  const m = layer.model;
  return -(m[2] * x + m[6] * y + m[10] * z + m[14]);
}

/** A device's key in a carousel: its project's place and its layer. */
export function deviceKey(project: number, layer: number): string {
  return `${project}:${layer}`;
}
