import * as THREE from 'three';

/**
 * Pose utilities for the Red Dragon rig. Wing motion comes from the Blender-authored
 * 'flap' / 'glide' clips (scripts/blender/wings.py); these helpers capture the 'base'
 * flight pose and add procedural rotation (neck, jaw, tail) on top each frame.
 */

export interface BoneSnapshot {
  p: THREE.Vector3;
  q: THREE.Quaternion;
  s: THREE.Vector3;
}

/** One entry per bone, indexed like the `bones` array it was captured from. */
export type Pose = BoneSnapshot[];

export function snapshot(bones: THREE.Bone[]): Pose {
  return bones.map((b) => ({ p: b.position.clone(), q: b.quaternion.clone(), s: b.scale.clone() }));
}

export function applyPose(bones: THREE.Bone[], pose: Pose): void {
  for (let i = 0; i < bones.length; i++) {
    const b = bones[i];
    const k = pose[i];
    b.position.copy(k.p);
    b.quaternion.copy(k.q);
    b.scale.copy(k.s);
  }
}

const _qb = new THREE.Quaternion();
const _pb = new THREE.Vector3();

/**
 * Moves the bones' current values toward the blend of two held poses: `amount` of the way to
 * mix(a, b, `towardB`). Used to ease the animated flap into the flare and stance poses.
 */
export function blendTowardPoses(bones: THREE.Bone[], a: Pose, b: Pose, towardB: number, amount: number): void {
  if (amount <= 0) return;
  for (let i = 0; i < bones.length; i++) {
    const bone = bones[i];
    _qb.slerpQuaternions(a[i].q, b[i].q, towardB);
    _pb.lerpVectors(a[i].p, b[i].p, towardB);
    bone.quaternion.slerp(_qb, amount);
    bone.position.lerp(_pb, amount);
  }
}

/** Evaluates a single-frame clip on `root` and returns the resulting pose, leaving `root` in `restPose`. */
export function capturePose(root: THREE.Object3D, bones: THREE.Bone[], clip: THREE.AnimationClip, restPose: Pose): Pose {
  applyPose(bones, restPose);
  const mixer = new THREE.AnimationMixer(root);
  const action = mixer.clipAction(clip);
  action.play();
  mixer.update(0);
  const pose = snapshot(bones);
  action.stop();
  mixer.uncacheRoot(root);
  applyPose(bones, restPose);
  return pose;
}

const _q = new THREE.Quaternion();
const _axis = new THREE.Vector3();

/** Post-multiplies a rotation around a bone-local axis (additive procedural motion). */
export function rotateLocal(bone: THREE.Object3D, x: number, y: number, z: number, angle: number): void {
  if (angle === 0) return;
  _axis.set(x, y, z);
  bone.quaternion.multiply(_q.setFromAxisAngle(_axis, angle));
}

/** Finds a clip by the part of its name after the armature prefix ("RedDragon_Armature|aura" → "aura"). */
export function findClip(clips: THREE.AnimationClip[], name: string): THREE.AnimationClip | undefined {
  return clips.find((c) => c.name === name || c.name.endsWith(`|${name}`));
}

const _m = new THREE.Matrix4();
const _r = new THREE.Matrix4();
const _t = new THREE.Matrix4();

/**
 * Rotates a bone by `angle` around a model-space axis through `pivot` (default: the bone's own
 * origin), keeping its children attached. `root` is the model whose space the axis is in.
 */
export function rotateBoneInModel(
  root: THREE.Object3D,
  bone: THREE.Bone,
  axis: THREE.Vector3,
  angle: number,
  pivot?: THREE.Vector3
): void {
  root.updateMatrixWorld(true);
  const p = pivot ?? bone.getWorldPosition(new THREE.Vector3());
  _r.makeTranslation(p.x, p.y, p.z)
    .multiply(_m.makeRotationAxis(axis, angle))
    .multiply(_t.makeTranslation(-p.x, -p.y, -p.z));
  const world = _r.multiply(bone.matrixWorld);
  const local = bone.parent ? _m.copy(bone.parent.matrixWorld).invert().multiply(world) : world;
  local.decompose(bone.position, bone.quaternion, bone.scale);
  root.updateMatrixWorld(true);
}

/** Name without the exporter's numeric suffix: 'upperWingL_084' → 'upperWingL'. */
export function boneBase(name: string): string {
  return name.replace(/_\d+$/, '');
}

/**
 * Left/right bone pairs, found by swapping an 'L' for an 'R' in the base name (GLTFLoader strips
 * the dot from 'upperWing.L'). The rig's bind pose is an exact mirror across model X, so a pose
 * pastes flipped with q → (x, −y, −z, w) and p → (−x, y, z).
 */
export function mirrorPairs(bones: THREE.Bone[]): [THREE.Bone, THREE.Bone][] {
  const byBase = new Map(bones.map((b) => [boneBase(b.name), b]));
  const pairs: [THREE.Bone, THREE.Bone][] = [];
  for (const [base, bone] of byBase) {
    for (let i = base.length - 1; i >= 0; i--) {
      if (base[i] !== 'L') continue;
      const twin = byBase.get(base.slice(0, i) + 'R' + base.slice(i + 1));
      if (twin) {
        pairs.push([bone, twin]);
        break;
      }
    }
  }
  return pairs;
}

/** Pastes each left bone's pose flipped onto its right twin, and makes the centre line symmetric. */
export function mirrorPose(bones: THREE.Bone[], pairs: [THREE.Bone, THREE.Bone][]): void {
  const sided = new Set<THREE.Bone>();
  for (const [l, r] of pairs) {
    r.quaternion.set(l.quaternion.x, -l.quaternion.y, -l.quaternion.z, l.quaternion.w);
    r.position.set(-l.position.x, l.position.y, l.position.z);
    r.scale.copy(l.scale);
    sided.add(l).add(r);
  }
  for (const b of bones) {
    if (sided.has(b)) continue;
    // Average with its own mirror image: only the pitch (x) part of the rotation survives.
    b.quaternion.set(b.quaternion.x, 0, 0, b.quaternion.w).normalize();
    b.position.x = 0;
  }
}
