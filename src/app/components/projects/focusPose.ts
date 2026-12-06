import * as THREE from 'three';
import type { DeviceKind, DeviceLayer, DeviceModel, DeviceSet, Quad, Vec3 } from './devices';

/**
 * Where a device is as it flies from its card to the viewer: a camera (its focal length and
 * principal point, CSS px) and the device before it (where its glass's centre is, and how it is
 * turned). On the card, both are the picture's own (scripts/blender/devices.py), so the live model
 * stands exactly where the picture shows it; before the viewer, its screen faces them, fitted to the
 * screen. Between, the device comes nearer in depth (its distance falls; its perspective opens up)
 * and turns, the camera's lens lengthening a little and its centre moving to the screen's.
 */

export interface ViewRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** How the card had turned its device toward the pointer (the CSS tilt): radians about its x and y (CSS's sense), and the share nearer it came. */
export interface HoverTilt {
  x: number;
  y: number;
  lift: number;
}

export interface Pose {
  /** The camera's focal length (CSS px). */
  focal: number;
  /** Its principal point (CSS px, from the viewport's top left). */
  centre: THREE.Vector2;
  /** The glass's centre (the camera's space: x right, y up, looking down -z). */
  at: THREE.Vector3;
  /** The device's turn (the camera's space). */
  turn: THREE.Quaternion;
}

export interface FocusPath {
  from: Pose;
  to: Pose;
  /** The device's size (the model's own is 1). */
  scale: number;
  /** The glass's centre, in the model's own space: what the device turns about. */
  pivot: THREE.Vector3;
}

/** Before the viewer: how wide an angle the device fills (degrees; the larger its view, the stronger its perspective), and how far its top leans back. */
export const FOCUS_LOOK: Record<DeviceKind, { angle: number; tip: number }> = {
  laptop: { angle: 24, tip: 0 },
  phone: { angle: 26, tip: 0 },
};

const RAD = Math.PI / 180;
const vec = (v: Vec3) => new THREE.Vector3(v[0], v[1], v[2]);

/** The centre of the device's glass, in its own space. */
export function glassCentre(model: DeviceModel): THREE.Vector3 {
  const c = new THREE.Vector3();
  for (const p of model.screen.corners) c.add(vec(p));
  return c.multiplyScalar(1 / 4);
}

/** The device as its card's picture shows it, the picture drawn at `rect` (CSS px), turned by the card's `tilt` if it had one. */
export function cardPose(set: DeviceSet, layer: DeviceLayer, model: DeviceModel, rect: ViewRect, tilt?: HoverTilt): { pose: Pose; scale: number } {
  const k = rect.width / set.width;
  const m = new THREE.Matrix4().fromArray(layer.model as number[]);
  const position = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const size = new THREE.Vector3();
  m.decompose(position, turn, size);
  const at = glassCentre(model).applyMatrix4(m);
  if (tilt) {
    // CSS turns the picture about x then y, its y down: the same turns in the camera's space, about the glass.
    turn.premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-tilt.x, tilt.y, 0, 'XYZ')));
    at.multiplyScalar(1 - tilt.lift);
  }
  return {
    pose: { focal: set.camera.fx * k, centre: new THREE.Vector2(rect.left + set.camera.cx * k, rect.top + set.camera.cy * k), at, turn },
    scale: size.x,
  };
}

function boxCorners(model: DeviceModel): THREE.Vector3[] {
  const [a, b] = [model.box.min, model.box.max];
  const out: THREE.Vector3[] = [];
  for (const x of [a[0], b[0]]) for (const y of [a[1], b[1]]) for (const z of [a[2], b[2]]) out.push(new THREE.Vector3(x, y, z));
  return out;
}

/** The device's turn before the viewer: its glass facing them, its top up (leaning back `tip` degrees). */
export function facingTurn(model: DeviceModel, tip = 0): THREE.Quaternion {
  const basis = new THREE.Matrix4().makeBasis(vec(model.screen.right), vec(model.screen.up), vec(model.screen.normal));
  const turn = new THREE.Quaternion().setFromRotationMatrix(basis).invert();
  if (tip) turn.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -tip * RAD));
  return turn;
}

/**
 * Before the viewer: the device's glass facing them, the whole device as large as fits `area` (CSS
 * px), centred in it, seen through a lens that makes it fill FOCUS_LOOK's angle (so a phone held up
 * close and a laptop on a desk look as they would, on any screen).
 */
export function focusPose(model: DeviceModel, kind: DeviceKind, scale: number, area: ViewRect): Pose {
  const look = FOCUS_LOOK[kind];
  const turn = facingTurn(model, look.tip);
  const pivot = glassCentre(model);
  const pts = boxCorners(model).map((c) => c.sub(pivot).multiplyScalar(scale).applyQuaternion(turn));
  /** The device's bounds on the screen, about the principal point, at distance `d` through focal length `f`. */
  const bounds = (f: number, d: number) => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      const depth = d - p.z;
      const x = (f * p.x) / depth;
      const y = (-f * p.y) / depth;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    return { minX, maxX, minY, maxY };
  };
  /** The distance at which it just fits the area. */
  const fit = (f: number) => {
    let d = f / 100;
    for (let i = 0; i < 8; i++) {
      const b = bounds(f, d);
      d *= Math.max((b.maxX - b.minX) / area.width, (b.maxY - b.minY) / area.height);
    }
    return d;
  };
  let f = 1000;
  let b = bounds(f, fit(f));
  const span = Math.max(b.maxX - b.minX, b.maxY - b.minY);
  f = span / 2 / Math.tan((look.angle / 2) * RAD);
  const d = fit(f);
  b = bounds(f, d);
  return {
    focal: f,
    centre: new THREE.Vector2(area.left + area.width / 2 - (b.minX + b.maxX) / 2, area.top + area.height / 2 - (b.minY + b.maxY) / 2),
    at: new THREE.Vector3(0, 0, -d),
    turn,
  };
}

export function pathFor(card: { pose: Pose; scale: number }, to: Pose, model: DeviceModel): FocusPath {
  return { from: card.pose, to, scale: card.scale, pivot: glassCentre(model) };
}

export interface PoseAt {
  focal: number;
  centre: THREE.Vector2;
  /** The model's matrix: its own space to the camera's. */
  matrix: THREE.Matrix4;
}

export function createPoseAt(): PoseAt {
  return { focal: 1, centre: new THREE.Vector2(), matrix: new THREE.Matrix4() };
}

const tmp = { at: new THREE.Vector3(), turn: new THREE.Quaternion(), size: new THREE.Vector3(), pivot: new THREE.Matrix4() };

/**
 * The device `e` of the way from its card (0) to the viewer (1). Its distance and the lens change by
 * the same share each step (so it grows on the screen evenly); it moves on the screen straight from
 * the picture's place to the middle; it turns the short way round.
 */
export function poseAt(path: FocusPath, e: number, out: PoseAt = createPoseAt()): PoseAt {
  const { from, to } = path;
  out.focal = from.focal * Math.pow(to.focal / from.focal, e);
  out.centre.lerpVectors(from.centre, to.centre, e);
  const d0 = -from.at.z;
  const d1 = -to.at.z;
  const d = d0 * Math.pow(d1 / d0, e);
  const u = from.at.x / d0 + (to.at.x / d1 - from.at.x / d0) * e;
  const v = from.at.y / d0 + (to.at.y / d1 - from.at.y / d0) * e;
  tmp.at.set(u * d, v * d, -d);
  tmp.turn.slerpQuaternions(from.turn, to.turn, e);
  tmp.pivot.makeTranslation(-path.pivot.x, -path.pivot.y, -path.pivot.z);
  out.matrix.compose(tmp.at, tmp.turn, tmp.size.setScalar(path.scale)).multiply(tmp.pivot);
  return out;
}

/** A point of the camera's space on the screen (CSS px). */
export function toScreen(p: THREE.Vector3, focal: number, centre: THREE.Vector2): [number, number] {
  return [centre.x + (focal * p.x) / -p.z, centre.y - (focal * p.y) / -p.z];
}

const corner = new THREE.Vector3();

/** The glass's corners on the screen (CSS px) at `pose`. */
export function glassQuad(model: DeviceModel, pose: PoseAt): Quad {
  const q = model.screen.corners.map((c) => toScreen(corner.set(c[0], c[1], c[2]).applyMatrix4(pose.matrix), pose.focal, pose.centre));
  return q as unknown as Quad;
}

/** The camera's projection for a viewport `width` × `height` (CSS px). */
export function projectionFor(focal: number, centre: THREE.Vector2, width: number, height: number, near: number, far: number, out: THREE.Matrix4): THREE.Matrix4 {
  const k = near / focal;
  return out.makePerspective(-centre.x * k, (width - centre.x) * k, centre.y * k, -(height - centre.y) * k, near, far);
}
