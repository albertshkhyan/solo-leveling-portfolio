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

export { containedImageRect } from './imageRect';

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

/** The plane the character stands in: its origin (the point between his feet), its axes (facing the camera), and world units per metre. */
export interface PosterFrame {
  origin: THREE.Vector3;
  quaternion: THREE.Quaternion;
  scale: number;
}

export function createPosterFrame(): PosterFrame {
  return { origin: new THREE.Vector3(), quaternion: new THREE.Quaternion(), scale: 1 };
}

const _center = new THREE.Vector3();
const _offset = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _look = new THREE.Matrix4();

/**
 * Fits the poster's window (HERO.character.frame, in the character's own plane) onto the character
 * image's box on screen, using the unshaken camera: same centre, same height, facing the camera.
 */
export function fitPosterFrameTo(character: ScreenRect, camera: THREE.PerspectiveCamera, out: PosterFrame): PosterFrame {
  const F = HERO.character.frame;
  const cx = (character.left + character.right) / 2;
  _center.copy(pointAtViewDistance(camera, cx, (character.top + character.bottom) / 2, CHARACTER_DISTANCE));
  const top = pointAtViewDistance(camera, cx, character.top, CHARACTER_DISTANCE);
  const bottom = pointAtViewDistance(camera, cx, character.bottom, CHARACTER_DISTANCE);
  out.scale = top.distanceTo(bottom) / (F.top - F.bottom);
  _camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
  _look.lookAt(camera.position, _center, _camUp);
  out.quaternion.setFromRotationMatrix(_look);
  _offset.set((F.left + F.right) / 2, (F.top + F.bottom) / 2, 0).multiplyScalar(out.scale).applyQuaternion(out.quaternion);
  out.origin.copy(_center).sub(_offset);
  return out;
}

/** A point of the character's plane (metres, x to the screen's right, y up) in the world. */
export function posterPoint(frame: PosterFrame, x: number, y: number, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(x, y, 0).multiplyScalar(frame.scale).applyQuaternion(frame.quaternion).add(frame.origin);
}

const _corner = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _frame = createPosterFrame();
const _probe = new THREE.Vector3();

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
  if (P.anchored) return anchoredStage(cam, layout, stand, groundY, mobile);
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

/**
 * The anchored placement: where the summon video leaves the dragon (HERO.layout.place, printed by
 * `summon.py build` as DRAGON), so the live dragon and the video's are one. The ground under its
 * chest is seen through the camera on the character's plane; the live one stands on the ground
 * along that same line of sight, grown to look the same size there. Then two clamps, which move it
 * sideways only: its head stays right of the text column (its wings may still pass behind the
 * text), and clear of the character's head and the trail from his eye.
 */
/** A point of the poster's window (metres on his plane, HERO.character.frame) on the character image's box (NDC). */
function onImage(character: ScreenRect, cam: THREE.PerspectiveCamera, x: number, y: number) {
  const F = HERO.character.frame;
  const perY = (character.top - character.bottom) / (F.top - F.bottom);
  const perX = perY / cam.aspect;
  return { x: (character.left + character.right) / 2 + (x - (F.left + F.right) / 2) * perX, y: character.bottom + (y - F.bottom) * perY };
}

function anchoredStage(cam: THREE.PerspectiveCamera, layout: StageLayout, stand: StandMetrics, groundY: number, mobile: boolean): Stage {
  const L = HERO_LAYOUT;
  const A = L.place;
  const K = L.keepClear;
  const { character, text } = layout;
  const frame = fitPosterFrameTo(character, cam, _frame);
  const yaw = THREE.MathUtils.degToRad(A.yawDeg);
  // The video's ground point (under its chest) and head, seen on his plane: the video is a flat
  // picture laid over the character image's box, so on screen they sit where `onImage` puts them.
  // The live dragon stands at the video's depth (`depth` times the plane's distance, along the line
  // of sight), under that point on screen, sized so its head is as high above its feet as the
  // video's. Its feet are on the page's ground, which lies a little lower than the video's at that
  // depth (the cross-fade at the summon covers the difference).
  const target = onImage(character, cam, A.x, A.y);
  const height = onImage(character, cam, A.x, A.headY).y - target.y;
  const depthZ = posterPoint(frame, A.x, A.y).sub(cam.position).multiplyScalar(A.depth).add(cam.position).z;
  const head = new THREE.Vector3(0, stand.headHeight - stand.chestHeight, stand.headForward).applyAxisAngle(_up, yaw);
  const pose = (nx: number, scale: number) => {
    const feet = pointOnDepthPlane(cam, nx, target.y, depthZ).setY(groundY);
    const landing = feet.clone().setY(groundY + stand.chestHeight * scale);
    return { feet, landing, scale };
  };
  const tall = (nx: number, scale: number) => {
    const { feet, landing } = pose(nx, scale);
    return _probe.copy(head).multiplyScalar(scale).add(landing).project(cam).y - _corner.copy(feet).project(cam).y;
  };
  const at = (nx: number) => {
    let scale = 1;
    for (let i = 0; i < 3; i++) scale *= height / Math.max(1e-6, tall(nx, scale));
    return pose(nx, scale);
  };
  const headNdc = (nx: number) => {
    const { scale, landing } = at(nx);
    return _probe.copy(head).multiplyScalar(scale).add(landing).project(cam);
  };
  // Screen width per step of the clamps below (NDC).
  const step = 0.01;

  let nx = target.x;
  // Clear of the character's head: a box round his eyes, `head` metres out (the eye trail included).
  const E = HERO.character.eyes;
  const ex = (E.left[0] + E.right[0]) / 2;
  const ey = (E.left[1] + E.right[1]) / 2;
  const box = {
    left: onImage(character, cam, ex - K.head, ey).x,
    right: onImage(character, cam, ex + K.head, ey).x,
    bottom: onImage(character, cam, ex, ey - K.head).y,
    top: onImage(character, cam, ex, ey + K.head).y,
  };
  const inHead = (p: THREE.Vector3) => p.x > box.left && p.x < box.right && p.y > box.bottom && p.y < box.top;
  for (let i = 0; i < 100 && inHead(headNdc(nx)); i++) nx -= step;
  // Right of the text column (its head only), which wins over the above.
  const limit = text && text.right < character.left ? text.right + K.textGap * 2 : -1;
  for (let i = 0; i < 300 && headNdc(nx).x < limit; i++) nx += step;

  const { landing, feet, scale } = at(nx);
  let minX = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of stand.outline) {
    _corner.copy(p).applyAxisAngle(_up, yaw).multiplyScalar(scale).add(landing).project(cam);
    minX = Math.min(minX, _corner.x);
    maxX = Math.max(maxX, _corner.x);
    maxY = Math.max(maxY, _corner.y);
  }
  const bottom = _corner.copy(feet).project(cam).y;
  return {
    character,
    groundY,
    landing,
    dragonScale: scale,
    standYaw: yaw,
    dragonVisible: !mobile,
    dragonRect: { left: minX, right: maxX, top: maxY, bottom },
  };
}
