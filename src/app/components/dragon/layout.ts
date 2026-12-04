import * as THREE from 'three';
import { HERO, HERO_LAYOUT } from './hero';

/**
 * Stage layout derived from where the character image sits on screen. The DOM keeps doing
 * the responsive layout; the 3D world is fitted around it: the ground under his boots, the
 * landing spot behind him, and a dragon scale that puts its raised head above his.
 */

// Set in hero.ts (HERO.camera).
export const CAMERA_Z = HERO.camera.z;
export const CAMERA_FOV = HERO.camera.fovDeg;
export const CAMERA_PITCH = THREE.MathUtils.degToRad(HERO.camera.pitchDeg);
export const CHARACTER_DISTANCE = HERO.camera.characterDistance;

/** Unshaken camera used for all layout maths (the render camera adds shake on top). */
export function createBaseCamera(aspect: number): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(CAMERA_FOV, aspect, 0.5, 4000);
  cam.position.set(0, 0, CAMERA_Z);
  cam.rotation.set(CAMERA_PITCH, 0, 0);
  cam.updateMatrixWorld(true);
  return cam;
}

/** Pixel rect of the *visible* image inside an <img> using object-contain + object-bottom. */
export function containedImageRect(img: HTMLImageElement): DOMRect {
  const box = img.getBoundingClientRect();
  const aspect = img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : box.width / box.height;
  let w = box.width;
  let h = box.height;
  if (w / h > aspect) w = h * aspect;
  else h = w / aspect;
  return new DOMRect(box.left + (box.width - w) / 2, box.bottom - h, w, h);
}

export interface ScreenRect {
  /** Normalised device coordinates of the rect edges (-1..1, y up). */
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export function toNdc(rect: DOMRect, canvas: DOMRect): ScreenRect {
  const nx = (x: number) => ((x - canvas.left) / canvas.width) * 2 - 1;
  const ny = (y: number) => -(((y - canvas.top) / canvas.height) * 2 - 1);
  return { left: nx(rect.left), right: nx(rect.right), top: ny(rect.top), bottom: ny(rect.bottom) };
}

const _ray = new THREE.Raycaster();
const _ndc = new THREE.Vector2();

/** World point on the camera ray through `ndc`, at `distance` along the view direction. */
export function pointAtViewDistance(cam: THREE.PerspectiveCamera, x: number, y: number, distance: number): THREE.Vector3 {
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
  const view = new THREE.Vector3(x * tanHalf * cam.aspect * distance, y * tanHalf * distance, -distance);
  return view.applyMatrix4(cam.matrixWorld);
}

/** World point where the camera ray through `ndc` crosses the plane z = `z`. */
export function pointOnDepthPlane(cam: THREE.PerspectiveCamera, x: number, y: number, z: number): THREE.Vector3 {
  _ray.setFromCamera(_ndc.set(x, y), cam);
  const { origin, direction } = _ray.ray;
  const t = (z - origin.z) / direction.z;
  return origin.clone().addScaledVector(direction, t);
}

export interface StandMetrics {
  /** Raw model units, measured in the landed hero pose with the head facing +Z. */
  headHeight: number;
  headForward: number;
  chestHeight: number;
  /**
   * Outline of the whole pose (wings included), relative to the chest: the outermost vertices
   * in a grid of height/depth slices. Projecting these instead of a bounding box lets the
   * dragon fill the allowed width exactly (a box's corners stick out past the real wingtips).
   */
  outline: THREE.Vector3[];
  /** Width of the body with the wings folded (model units): the size of its footprint on the ground. */
  width: number;
}

export interface Stage {
  character: ScreenRect;
  /** World y of the ground plane (under the character's boots). */
  groundY: number;
  /** Where the dragon's chest ends up after landing (world). */
  landing: THREE.Vector3;
  /** World units per raw model unit. */
  dragonScale: number;
  /** Direction the landed dragon faces (0 = straight at the camera). */
  standYaw: number;
  /** False on phones (below HERO.layout.mobileBelow). */
  dragonVisible: boolean;
  /** The landed dragon's on-screen box (NDC), for checks and debugging. */
  dragonRect: ScreenRect;
}

export interface StageLayout {
  character: ScreenRect;
  /** The text column (heading, copy, buttons, badges), which the dragon must never overlap. */
  text: ScreenRect | null;
  viewportWidth: number;
}

const _corner = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

/**
 * The guardian placement: the dragon stands on the character's ground, a little behind him, in the
 * free space between the text column and the character (tucking part-way behind him, by `overlap`).
 * It is sized so feet-to-wing-tops is `heightRatio` of his on-screen height, then shrunk if needed
 * so it never crosses the text column (plus `gap`) or the top of the screen.
 */
export function computeStage(cam: THREE.PerspectiveCamera, layout: StageLayout, stand: StandMetrics): Stage {
  const L = HERO_LAYOUT;
  const { character, text, viewportWidth } = layout;
  const mobile = viewportWidth < L.mobileBelow;
  const P = viewportWidth < L.mediumBelow ? L.medium : L.desktop;
  const charW = character.right - character.left;
  const charH = character.top - character.bottom;
  const cx = (character.left + character.right) / 2;
  const feet = pointAtViewDistance(cam, cx, character.bottom, CHARACTER_DISTANCE);
  const groundY = feet.y;
  const landingZ = feet.z - P.behind;

  // Free space on screen (NDC, full width 2): from the text column to part-way behind him.
  const left = (text ? text.right : -1) + P.gap * 2;
  const right = Math.max(left + 0.1, character.left + P.overlap * charW);
  const sx = (left + right) / 2 + (P.nudge * (right - left)) / 2;
  const landingX = pointOnDepthPlane(cam, sx, character.bottom, landingZ).x;
  const place = (s: number) => new THREE.Vector3(landingX, groundY + stand.chestHeight * s, landingZ);
  const groundNdc = _corner.set(landingX, groundY, landingZ).project(cam).y;

  const yaw = THREE.MathUtils.degToRad(P.yawDeg);
  const extent = (s: number) => {
    const c = place(s);
    let minX = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of stand.outline) {
      _corner.copy(p).applyAxisAngle(_up, yaw).multiplyScalar(s).add(c).project(cam);
      minX = Math.min(minX, _corner.x);
      maxX = Math.max(maxX, _corner.x);
      maxY = Math.max(maxY, _corner.y);
    }
    return { minX, maxX, maxY };
  };
  const bisect = (ok: (s: number) => boolean, hi: number) => {
    let lo = 0.01;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (ok(mid)) lo = mid;
      else hi = mid;
    }
    return lo;
  };

  // Tallest allowed: its horn tips at heightRatio of him, never above `headTop` on screen. The
  // wings are left out of this, so spread wide they can run off the edges.
  const horns = new THREE.Vector3(0, stand.headHeight * L.hornRoom - stand.chestHeight, stand.headForward).applyAxisAngle(_up, yaw);
  const hornsY = (s: number) => _corner.copy(horns).multiplyScalar(s).add(place(s)).project(cam).y;
  const topTarget = Math.min(groundNdc + P.heightRatio * charH, L.headTop);
  let scale = bisect((s) => hornsY(s) <= topTarget, 50);
  // ...then, unless the wings may pass behind the text, narrow enough to stay out of its column.
  const e = extent(scale);
  if (!P.wingsOverText && (e.minX < left || e.maxX > right + charW)) scale = bisect((s) => extent(s).minX >= left, scale);
  const box = extent(scale);

  return {
    character,
    groundY,
    landing: place(scale),
    dragonScale: scale,
    standYaw: yaw,
    dragonVisible: !mobile,
    dragonRect: { left: box.minX, right: box.maxX, top: box.maxY, bottom: groundNdc },
  };
}
