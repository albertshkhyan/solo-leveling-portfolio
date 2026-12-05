import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import {
  applyPose,
  blendTowardPoses,
  boneBase,
  capturePose,
  findClip,
  mirrorPairs,
  mirrorPose,
  rotateBoneInModel,
  rotateLocal,
  snapshot,
  type Pose,
} from './poseRig';
import {
  INTRO,
  SETTLED_TIME,
  SUMMON,
  ambientFlash,
  flapRate,
  flashEnvelope,
  flightProgress,
  impactEnvelope,
  landingDip,
  ROAR,
  roarOpenness,
  roarTurn,
  smoothstep,
  wingFold,
  wingWeights,
  idleMove,
  flyAway,
  fireBreath,
  eyeGlow,
} from './choreography';
import { createDragonUniforms, createOutlineMaterial, patchDragonMaterial } from './shadowMaterial';
import { markIntroSeen } from './introMemory';
import { KAMISH_RED, SHADOW_BLUE, SHADOW_VIOLET, type Director } from './director';
import { computeStage, pointOnDepthPlane, type ScreenRect, type Stage, type StageLayout, type StandMetrics } from './layout';
import { HERO, HERO_IDLE, HERO_LOOK, HERO_POSE } from './hero';
import type { StageRef } from './Ground';

/**
 * Served from public/ at a fixed path so index.html can preload it from the very first
 * byte (in parallel with the main bundle) — see the <link rel="preload"> there.
 * Bump `v` (here and in index.html) when the model changes: the file name is not hashed.
 */
export const DRAGON_MODEL_URL = `${import.meta.env.BASE_URL}models/red-dragon.glb?v=7`;

const Y_AXIS = new THREE.Vector3(0, 1, 0);

interface Rig {
  bones: THREE.Bone[];
  basePose: Pose;
  /** Held poses, captured once from their single-frame clips. */
  flarePose: Pose;
  /** Landed pose: symmetric, wings half folded and raised, head lowered (see hero.ts). */
  standPose: Pose;
  /** The landed pose with the wings still partly spread from the landing flare. */
  spreadPose: Pose;
  /** The same at the top of a breath: wings and head lifted (chest scale is applied live). */
  breathPose: Pose;
  flapClip?: THREE.AnimationClip;
  chest?: THREE.Bone;
  neck: THREE.Bone[];
  head?: THREE.Bone;
  jaw?: THREE.Bone;
  tail: THREE.Bone[];
  /** The frontmost bone of the head: where the breath comes out. */
  snout: THREE.Bone | undefined;
  /** Turns the model so its head faces +Z, with the stance's chest at the origin (raw units). */
  fix: { rotationY: number; offset: THREE.Vector3 };
  stand: StandMetrics;
  /** Wingspan in the flight pose, raw units. */
  span: number;
}

const deg = THREE.MathUtils.degToRad;

/**
 * The landed hero pose, built from the source's stance the way scripts/blender/hero_pose.py does
 * it in Blender: one wing raised to HERO_POSE.wingElevationDeg and folded back at the elbow until
 * its reach is HERO_POSE.wingOpen of fully spread, neck and head lowered, then the posed wing
 * pasted flipped onto the other side and the centre line made symmetric.
 */
function buildHeroPoses(
  scene: THREE.Object3D,
  bones: THREE.Bone[],
  stance: Pose,
  forward: THREE.Vector3,
  /** `stance` is already the finished pose (authored in Blender): only add the breath on top. */
  authored: boolean
): { stand: Pose; breath: Pose } {
  applyPose(bones, stance);
  scene.updateMatrixWorld(true);
  const pairs = mirrorPairs(bones);
  const by = new Map(bones.map((b) => [boneBase(b.name), b]));
  const side = HERO_POSE.mirrorFrom;
  const upper = by.get(`upperWing${side}`);
  const lower = by.get(`lowerWing${side}`);
  const hand = by.get(`wingHand${side}`);
  const head = by.get('head');
  const neck = [1, 2, 3, 4, 5].map((i) => by.get(`neck${i}`)).filter(Boolean) as THREE.Bone[];
  const at = (b: THREE.Bone) => b.getWorldPosition(new THREE.Vector3());
  const lateral = new THREE.Vector3(1, 0, 0); // the rig mirrors across model X
  const sideBones = new Set(pairs.map((p) => (side === 'L' ? p[0] : p[1])));
  const wing = bones.filter((b) => sideBones.has(b) && /^(upperWing|lowerWing|wing)/.test(boneBase(b.name)));

  // Turns `bone` by `angle` about `axis`, in whichever direction makes `better` true.
  const turn = (bone: THREE.Bone, axis: THREE.Vector3, angle: number, measure: () => number, increase: boolean) => {
    const before = measure();
    rotateBoneInModel(scene, bone, axis, angle);
    if (measure() > before !== increase) rotateBoneInModel(scene, bone, axis, -2 * angle);
  };

  if (upper && lower && !authored) {
    // Raise: swing the upper wing about the body's long axis to the target elevation.
    const elevation = () => {
      const d = at(lower).sub(at(upper));
      return Math.atan2(d.y, Math.abs(d.x));
    };
    for (let i = 0; i < 3; i++) {
      const delta = deg(HERO_POSE.wingElevationDeg) - elevation();
      turn(upper, forward, Math.abs(delta), elevation, delta > 0);
    }

    // Fold back at the elbow (and half as much at the wrist) to the target reach, never ahead of the shoulder.
    const reach = () => Math.max(...wing.map((b) => Math.abs(at(b).x)));
    const chainLength = (re: RegExp) => {
      const chain = wing.filter((b) => re.test(boneBase(b.name))).map(at);
      let len = 0;
      for (let i = 1; i < chain.length; i++) len += chain[i].distanceTo(chain[i - 1]);
      return len;
    };
    const full =
      Math.abs(at(upper).x) +
      at(upper).distanceTo(at(lower)) +
      (hand ? at(lower).distanceTo(at(hand)) : 0) +
      Math.max(...['Pointer', 'Middle', 'Ring', 'Pinky'].map((f) => chainLength(new RegExp(`^wing${f}\\d`))));
    const target = full * HERO_POSE.wingOpen;
    const shoulder = at(upper).dot(forward);
    const tuckedBack = () => Math.max(...wing.map((b) => at(b).dot(forward))) <= shoulder + 0.05 * at(upper).distanceTo(at(lower));
    const base = snapshot(bones);
    const fold = (angle: number) => {
      applyPose(bones, base);
      scene.updateMatrixWorld(true);
      const u = at(lower).sub(at(upper)).normalize();
      const l = hand ? at(hand).sub(at(lower)).normalize() : u;
      const n = new THREE.Vector3().crossVectors(u, l);
      if (n.lengthSq() < 1e-8) n.copy(Y_AXIS);
      n.normalize();
      rotateBoneInModel(scene, lower, n, angle);
      if (hand) rotateBoneInModel(scene, hand, n, angle * 0.5);
    };
    let best = { err: Infinity, angle: 0 };
    for (let step = -50; step <= 50; step++) {
      fold(deg(step * 2));
      const err = Math.abs(reach() - target) + (tuckedBack() ? 0 : 1e9);
      if (err < best.err) best = { err, angle: deg(step * 2) };
    }
    fold(best.angle);
  }

  // The snout: the head's frontmost descendant bone (its tilt is what reads as looking down).
  let snoutBone: THREE.Bone | undefined;
  head?.traverse((o) => {
    if ((o as THREE.Bone).isBone && o !== head && (!snoutBone || at(o as THREE.Bone).dot(forward) > at(snoutBone).dot(forward)))
      snoutBone = o as THREE.Bone;
  });
  const snout = () => (snoutBone ? at(snoutBone).y : 0);

  // Neck raised, then the head levelled so it looks slightly down at someone in front.
  if (head && !authored) {
    const headHeight = () => at(head).y;
    for (const b of neck) turn(b, lateral, deg(HERO_POSE.neckRaiseDeg / Math.max(1, neck.length)), headHeight, true);
    const pitch = () => {
      if (!snoutBone) return 0;
      const d = at(snoutBone).sub(at(head));
      return Math.atan2(d.y, Math.max(1e-6, d.dot(forward)));
    };
    for (let i = 0; i < 4; i++) {
      const delta = -deg(HERO_POSE.headDownDeg) - pitch();
      if (Math.abs(delta) > 1e-3) turn(head, lateral, Math.abs(delta), pitch, delta > 0);
    }
  }

  if (!authored) mirrorPose(bones, pairs);
  scene.updateMatrixWorld(true);
  const stand = snapshot(bones);

  // Top of a breath: both wings and the head lift a little.
  if (upper && lower) {
    const tip = () => at(lower).y;
    turn(upper, forward, deg(HERO_IDLE.wingLiftDeg), tip, true);
  }
  if (head) turn(head, lateral, deg(HERO_IDLE.headLiftDeg), snout, true);
  mirrorPose(bones, pairs);
  const breath = snapshot(bones);
  applyPose(bones, stance);
  return { stand, breath };
}

/**
 * The outermost skinned vertices of the current pose, in the fixed frame relative to `pivot`:
 * leftmost, rightmost and topmost in each of SLICES×SLICES height/depth cells.
 */
function measureOutline(scene: THREE.Object3D, turnY: THREE.Matrix4, pivot: THREE.Vector3, box: THREE.Box3) {
  const SLICES = 12;
  const cells = new Map<number, [THREE.Vector3, THREE.Vector3, THREE.Vector3]>();
  const size = box.getSize(new THREE.Vector3());
  const v = new THREE.Vector3();
  scene.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isMesh) return;
    const n = mesh.geometry.attributes.position.count;
    for (let i = 0; i < n; i++) {
      mesh.getVertexPosition(i, v);
      v.applyMatrix4(mesh.matrixWorld).applyMatrix4(turnY).sub(pivot);
      const yi = Math.min(SLICES - 1, Math.floor(((v.y - box.min.y) / size.y) * SLICES));
      const zi = Math.min(SLICES - 1, Math.floor(((v.z - box.min.z) / size.z) * SLICES));
      const key = yi * SLICES + zi;
      const cell = cells.get(key);
      if (!cell) cells.set(key, [v.clone(), v.clone(), v.clone()]);
      else {
        if (v.x < cell[0].x) cell[0].copy(v);
        if (v.x > cell[1].x) cell[1].copy(v);
        if (v.y > cell[2].y) cell[2].copy(v);
      }
    }
  });
  return [...cells.values()].flat();
}

function buildRig(scene: THREE.Object3D, clips: THREE.AnimationClip[]): Rig {
  const bones: THREE.Bone[] = [];
  scene.traverse((o) => {
    if ((o as THREE.Bone).isBone) bones.push(o as THREE.Bone);
  });
  const rest = snapshot(bones);
  const pose = (name: string) => {
    const clip = findClip(clips, name);
    return clip ? capturePose(scene, bones, clip, rest) : rest;
  };
  // Clips authored in Blender (scripts/blender/wings.py): 'base' flight pose, 'flap'
  // (1 s wing-beat loop), 'flare' (back-winging brake) and 'stand' (landed, wings half open).
  const basePose = pose('base');
  const stancePose = pose('stand');

  const find = (re: RegExp) => bones.find((b) => re.test(b.name));
  const neck = [1, 2, 3, 4, 5].map((i) => find(new RegExp(`^neck${i}_\\d+$`))).filter(Boolean) as THREE.Bone[];
  const tail = bones
    .filter((b) => /^tail\d+_\d+$/.test(b.name))
    .sort((a, b) => Number(a.name.match(/^tail(\d+)/)![1]) - Number(b.name.match(/^tail(\d+)/)![1]));
  const head = find(/^head_\d+$/);
  const jaw = find(/^jaw_\d+$/);
  const pelvis = find(/^pelvis_\d+$/);
  const chest = find(/^chest_\d+$/);
  const world = (b: THREE.Object3D | undefined) => (b ? b.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3());

  // Flight pose: heading and wingspan.
  applyPose(bones, basePose);
  scene.updateMatrixWorld(true);
  const forward = world(head).sub(world(pelvis));
  forward.y = 0;
  if (forward.lengthSq() < 1e-8) forward.set(0, 0, 1);
  forward.normalize();
  const rotationY = -Math.atan2(forward.x, forward.z);
  const flightSize = new THREE.Box3().setFromObject(scene, true).getSize(new THREE.Vector3());
  const span = Math.max(flightSize.x, flightSize.z);

  // The landed pose: the 'guard' clip posed in Blender (scripts/blender/guard_pose.py) if the model
  // has it, otherwise built here from the four-legged stance.
  const guardClip = findClip(clips, HERO_POSE.clip);
  const hero = buildHeroPoses(scene, bones, guardClip ? pose(HERO_POSE.clip) : stancePose, forward, !!guardClip);
  // Landed wings: from folded (as posed) to spread wide like the landing flare, by HERO.pose.wingSpread.
  const flarePose = pose('flare');
  const isWing = (i: number) => /^(upperWing|lowerWing|wing)/.test(bones[i].name);
  const open = HERO_POSE.wingSpread;
  // Past 1 the wings keep opening, from the flare toward the flat, fully stretched flight wing.
  const wide = Math.min(1, Math.max(0, open - 1));
  const standPose = hero.stand.map((k, i) => {
    if (!isWing(i)) return k;
    const p = k.p.clone().lerp(flarePose[i].p, Math.min(1, open)).lerp(basePose[i].p, wide);
    const q = k.q.clone().slerp(flarePose[i].q, Math.min(1, open)).slerp(basePose[i].q, wide);
    return { p, q, s: k.s.clone() };
  });
  // The breath's small wing lift, carried over onto the spread wings.
  const breathPose = hero.breath.map((k, i) =>
    isWing(i)
      ? { p: standPose[i].p.clone(), q: standPose[i].q.clone().multiply(hero.stand[i].q.clone().invert().multiply(k.q)), s: k.s.clone() }
      : k
  );

  const rig: Rig = {
    bones,
    basePose,
    flarePose,
    standPose,
    spreadPose: standPose,
    breathPose,
    flapClip: findClip(clips, 'flap'),
    chest,
    neck,
    head,
    jaw,
    tail,
    snout: undefined,
    fix: { rotationY, offset: new THREE.Vector3() },
    stand: { headHeight: 1, headForward: 0, chestHeight: 0.5, outline: [], width: 1 },
    span,
  };

  // Landed pose: where the chest and head sit relative to the feet, and the whole pose's extent.
  applyPose(bones, hero.breath); // the larger of the two breath extremes
  scene.updateMatrixWorld(true);
  const standBox = new THREE.Box3().setFromObject(scene, true);
  const floor = standBox.min.y;
  const pivot = world(chest).applyAxisAngle(Y_AXIS, rotationY);
  const headPos = world(head).applyAxisAngle(Y_AXIS, rotationY);
  rig.fix.offset.copy(pivot).negate();
  // Bounds in the fixed frame (head toward +Z), relative to the chest.
  const turnY = new THREE.Matrix4().makeRotationY(rotationY);
  const box = standBox.clone().applyMatrix4(turnY).translate(pivot.clone().negate());
  rig.stand = {
    headHeight: headPos.y - floor,
    headForward: headPos.z - pivot.z,
    chestHeight: pivot.y - floor,
    outline: measureOutline(scene, turnY, pivot, box),
    width: 0,
  };
  // Footprint: the body's width with the wings folded. The outline itself is of the spread pose.
  rig.stand.width = Math.max(...rig.stand.outline.map((p) => p.x)) - Math.min(...rig.stand.outline.map((p) => p.x));
  if (open > 0) {
    applyPose(bones, breathPose);
    scene.updateMatrixWorld(true);
    const spreadBox = new THREE.Box3().setFromObject(scene, true).applyMatrix4(turnY).translate(pivot.clone().negate());
    rig.stand.outline = measureOutline(scene, turnY, pivot, spreadBox);
  }
  // The snout: the head's frontmost descendant in the landed pose.
  head?.traverse((o) => {
    if (!(o as THREE.Bone).isBone || o === head) return;
    if (!rig.snout || world(o).dot(forward) > world(rig.snout).dot(forward)) rig.snout = o as THREE.Bone;
  });
  // Landed but not yet folded: the guard pose with its wing bones part-way back to the flare.
  rig.spreadPose = rig.standPose.map((k, i) => {
    if (!/^(upperWing|lowerWing|wing)/.test(bones[i].name)) return k;
    const f = rig.flarePose[i];
    return { p: k.p.clone().lerp(f.p, INTRO.spread), q: k.q.clone().slerp(f.q, INTRO.spread), s: k.s.clone() };
  });
  applyPose(bones, rest);
  return rig;
}

/**
 * Per-vertex 0..1 "membrane" attribute: how much each vertex is skinned to the wing finger
 * bones (the webbing between them). Drives membrane translucency in the shader.
 */
function addMembraneMask(mesh: THREE.SkinnedMesh): void {
  const geo = mesh.geometry;
  if (geo.getAttribute('membrane') || !mesh.skeleton) return;
  const isFinger = mesh.skeleton.bones.map((b) => /^wing(Pointer|Middle|Ring|Pinky|Thumb)/.test(b.name));
  const idx = geo.getAttribute('skinIndex');
  const wgt = geo.getAttribute('skinWeight');
  const mask = new Float32Array(idx.count);
  for (let i = 0; i < idx.count; i++) {
    let w = 0;
    if (isFinger[idx.getX(i)]) w += wgt.getX(i);
    if (isFinger[idx.getY(i)]) w += wgt.getY(i);
    if (isFinger[idx.getZ(i)]) w += wgt.getZ(i);
    if (isFinger[idx.getW(i)]) w += wgt.getW(i);
    mask[i] = THREE.MathUtils.smoothstep(w, 0.25, 0.85);
  }
  geo.setAttribute('membrane', new THREE.BufferAttribute(mask, 1));
  // Where the chest glow may show: skinned to the chest (fading into the neck base and the belly).
  const chestWeight = mesh.skeleton.bones.map((b) => (/^chest_/.test(b.name) ? 1 : /^neck1_/.test(b.name) ? 0.7 : /^(neck2|pelvis)_/.test(b.name) ? 0.3 : 0));
  const chest = new Float32Array(idx.count);
  for (let i = 0; i < idx.count; i++) {
    const w =
      chestWeight[idx.getX(i)] * wgt.getX(i) +
      chestWeight[idx.getY(i)] * wgt.getY(i) +
      chestWeight[idx.getZ(i)] * wgt.getZ(i) +
      chestWeight[idx.getW(i)] * wgt.getW(i);
    chest[i] = THREE.MathUtils.smoothstep(w, 0.15, 0.8);
  }
  geo.setAttribute('chestGlow', new THREE.BufferAttribute(chest, 1));
}

/**
 * The approach, laid out by where it shows on screen: a small shape high in the open sky beside
 * the character, coming almost straight at the camera and growing, drifting across to its landing
 * spot. It stays out from behind the character the whole way, so the fire breath is in view.
 */
function buildPath(stage: Stage, span: number, cam: THREE.PerspectiveCamera): THREE.CatmullRomCurve3 {
  const { landing: L } = stage;
  const F = HERO.flight;
  const at = _pos.copy(L).project(cam);
  const lx = at.x;
  // Away from the character's side of the landing spot (he stands to its right on desktop).
  const away = stage.character.left + stage.character.right > 2 * lx ? -1 : 1;
  const point = (k: number) => {
    const [dx, y, back] = F.path[k];
    return pointOnDepthPlane(cam, lx + away * dx, y, L.z - back * F.distance * span);
  };
  // In wingspans, so the framing holds whatever size the stage fit gives the dragon.
  return new THREE.CatmullRomCurve3(
    [point(0), point(1), point(2), point(3), new THREE.Vector3(L.x, L.y + 0.14 * span, L.z - 0.45 * span), L.clone()],
    false,
    'centripetal'
  );
}

interface DragonProps {
  director: Director;
  summoned: boolean;
  reducedMotion: boolean;
  stage: StageRef;
  /** Where the character and the text column sit on the canvas (NDC); updated on resize by the scene. */
  layout: MutableRefObject<StageLayout | null>;
  baseCamera: THREE.PerspectiveCamera;
  onReady?: () => void;
  /** Jump to the end of the entrance (set by the hero's "Skip intro" control). */
  skipIntro?: boolean;
  /** Called once when the entrance is over (played, skipped, or not played at all). */
  onIntroEnd?: () => void;
}

const _pos = new THREE.Vector3();
const _tan = new THREE.Vector3();
const _qFlight = new THREE.Quaternion();
const _qLand = new THREE.Quaternion();
const _qTmp = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _color = new THREE.Color();
const _toChar = new THREE.Vector3();
const _chestBefore = new THREE.Vector3();
const _chestAfter = new THREE.Vector3();
const _xAxis = new THREE.Vector3(1, 0, 0);
/** Which way a positive neck local-Z rotation turns the head, relative to screen x (see roar turn). */
const ROAR_TURN_SIGN = -1;
const BACK_LIGHT_WORLD = new THREE.Vector3(-6, 4, -10).normalize();

export function Dragon({ director, summoned, reducedMotion, stage, layout, baseCamera, onReady, skipIntro, onIntroEnd }: DragonProps) {
  const { scene: source, animations } = useGLTF(DRAGON_MODEL_URL, false, true);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);

  const uniforms = useMemo(() => createDragonUniforms(), []);

  // One material per part (body, eyes, teeth) so each gets its own shadow-sweep bounds.
  const { scene, materials, outline } = useMemo(() => {
    const cloned = cloneSkinned(source);
    const meshes: THREE.SkinnedMesh[] = [];
    cloned.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isMesh) meshes.push(o as THREE.SkinnedMesh);
    });
    const vertexCount = (m: THREE.Mesh) => m.geometry.attributes.position.count;
    const body = meshes.reduce((a, b) => (vertexCount(b) > vertexCount(a) ? b : a));
    addMembraneMask(body);
    const mats = meshes.map((mesh) => {
      mesh.frustumCulled = false; // bind-pose bounds don't match the posed dragon
      const mat = (mesh.material as THREE.MeshStandardMaterial).clone();
      // Fog would erase the distant silhouette; the sky behind it already does the depth cue.
      mat.fog = false;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      patchDragonMaterial(mat, uniforms, mesh === body ? { bounds: mesh.geometry.boundingBox! } : { fixedSweep: 0 });
      mesh.material = mat;
      return mat;
    });
    // Ink outline: the body again, inflated and inside out (see createOutlineMaterial).
    let outline: THREE.MeshBasicMaterial | null = null;
    if (HERO.toon.outline > 0) {
      const extent = body.geometry.boundingBox!.getSize(new THREE.Vector3()).length();
      outline = createOutlineMaterial(extent * HERO.toon.outline, HERO.toon.outlineColor);
      const hull = new THREE.SkinnedMesh(body.geometry, outline);
      hull.name = 'dragon-outline';
      hull.position.copy(body.position);
      hull.quaternion.copy(body.quaternion);
      hull.scale.copy(body.scale);
      hull.bind(body.skeleton, body.bindMatrix);
      hull.frustumCulled = false;
      body.parent?.add(hull);
    }
    return { scene: cloned, materials: mats, outline };
  }, [source, uniforms]);

  const rig = useMemo(() => buildRig(scene, animations), [scene, animations]);
  const baseEmissive = useMemo(() => materials[0]?.emissiveIntensity || 1, [materials]);

  const root = useRef<THREE.Group>(null);
  const aim = useMemo(() => new THREE.Object3D(), []);
  const mouthLight = useRef<THREE.PointLight>(null);

  // Only the wing-beat is a real animation; the flare and the stance are held poses blended in
  // by hand (the mixer would fill partial weights from a frozen snapshot, leaking the flight pose).
  const mixer = useMemo(() => {
    const m = new THREE.AnimationMixer(scene);
    const flap = rig.flapClip ? m.clipAction(rig.flapClip) : undefined;
    flap?.setLoop(THREE.LoopRepeat, Infinity).play();
    return { mixer: m, flap };
  }, [scene, rig]);
  useEffect(
    () => () => {
      mixer.mixer.stopAllAction();
    },
    [mixer]
  );
  useEffect(
    () => () => {
      materials.forEach((m) => m.dispose());
      outline?.dispose();
    },
    [materials, outline]
  );

  const state = useRef({
    roll: 0,
    heading: 0,
    lookYaw: 0,
    lookPitch: 0,
    lastRoar: 0,
    summonAt: null as number | null,
    ready: false,
    stageKey: '',
    path: null as THREE.CatmullRomCurve3 | null,
    introEnded: false,
    /** Scratch copy of the wing-beat pose, for the scroll fly-away. */
    flightPose: null as Pose | null,
    /** When the visitor skipped the intro mid-flight: a lightning flash hides the jump. */
    skipAt: -10,
    /** Half-rate posing while quiet: frames counted, and the time since the bones were last posed. */
    poseFrame: 0,
    poseDt: 0,
    /** Looking up at a strike: how far (0..1), how long it still holds, and which side (+1 = right). */
    strike: 0,
    strikeHold: 0,
    strikeSide: 1,
  });

  useEffect(() => {
    if (summoned && state.current.summonAt === null) state.current.summonAt = director.time;
  }, [summoned, director]);

  useFrame((frame, rawDelta) => {
    const g = root.current;
    const lay = layout.current;
    if (!g || !lay) return;
    const s = state.current;

    // ---- Stage: refit to the character whenever the layout changes -----
    const aspect = size.width / Math.max(1, size.height);
    const rect = (r: ScreenRect | null) => (r ? `${r.left.toFixed(4)},${r.right.toFixed(4)},${r.top.toFixed(4)},${r.bottom.toFixed(4)}` : '-');
    const key = `${aspect.toFixed(4)}|${lay.viewportWidth}|${rect(lay.character)}|${rect(lay.text)}`;
    if (key !== s.stageKey || !stage.current || !s.path) {
      s.stageKey = key;
      baseCamera.aspect = aspect;
      baseCamera.updateProjectionMatrix();
      baseCamera.updateMatrixWorld(true);
      stage.current = computeStage(baseCamera, lay, rig.stand);
      s.path = buildPath(stage.current, rig.span * stage.current.dragonScale, baseCamera);
    }
    const st = stage.current;
    const path = s.path;
    const scale = st.dragonScale;
    const span = rig.span * scale;

    // Clamp so returning from a paused (off-screen) state doesn't jump the timeline.
    const dt = Math.min(rawDelta, 1 / 20);
    director.time += dt;
    // Skipping jumps the entrance clock to its end; reduced motion starts there.
    if (skipIntro && !director.introSkipped && director.time + director.introOffset < SETTLED_TIME) {
      director.introOffset = SETTLED_TIME - director.time;
      director.introSkipped = true;
      s.skipAt = director.time;
    }
    const t = director.time + (reducedMotion ? SETTLED_TIME : director.introOffset);
    if (t >= SETTLED_TIME && !s.introEnded) {
      s.introEnded = true;
      if (!reducedMotion) markIntroSeen();
      onIntroEnd?.();
    }
    // First visit: the storm fades up as the flight begins. Later visits: a short fade-in.
    director.fadeIn = reducedMotion ? 1 : smoothstep(0, INTRO.fadeIn, director.time);
    director.dragonSpan = span;

    // ---- Beats ---------------------------------------------------------
    const sinceSummon = s.summonAt === null ? -1 : director.time - s.summonAt;
    // The Blender jaw roar: once over the character after landing, and on summon.
    const roar = Math.max(
      reducedMotion || director.introSkipped || !INTRO.roar ? 0 : roarOpenness(t - INTRO.roarAt),
      roarOpenness(sinceSummon - SUMMON.roarAt) * (reducedMotion ? 0.6 : 1)
    );
    const turn = Math.max(
      reducedMotion || director.introSkipped || !INTRO.roar ? 0 : roarTurn(t - INTRO.roarAt),
      roarTurn(sinceSummon - SUMMON.roarAt) * (reducedMotion ? 0.6 : 1)
    );
    let flash = 0;
    let flashSeed = 0;
    if (!reducedMotion) {
      INTRO.flashes.forEach((at, i) => {
        const f = flashEnvelope(t, at);
        if (f > flash) {
          flash = f;
          flashSeed = i + 1;
        }
      });
      const LT = HERO.storm.lightning;
      const amb = LT.brightness > 0 ? ambientFlash(t, LT.every[0], LT.every[1], LT.doubleChance) : { amount: 0, seed: 0 };
      if (amb.amount > flash) {
        flash = amb.amount;
        flashSeed = amb.seed + 10;
      }
      const kf = flashEnvelope(director.time - s.skipAt, 0);
      if (kf > flash) {
        flash = kf;
        flashSeed = 1;
      }
      const sf = flashEnvelope(sinceSummon, SUMMON.flashAt);
      if (sf > flash) {
        flash = sf;
        flashSeed = 0;
      }
    }
    // The big strike: it comes down behind the dragon as it lands.
    const landingFlash = reducedMotion || director.introSkipped ? 0 : flashEnvelope(t, INTRO.landAt);
    const bigStrike = landingFlash > 0 && landingFlash >= flash;
    if (bigStrike) {
      flash = landingFlash;
      flashSeed = 5;
    }
    director.flashSeed = flashSeed;
    director.flashBig = bigStrike;
    const shadow = sinceSummon < 0 ? 0 : smoothstep(SUMMON.shadowStart, SUMMON.shadowEnd, sinceSummon);
    if (roar > 0 && s.lastRoar === 0) director.roarId++;
    s.lastRoar = roar;
    director.roar = roar;
    director.flash = flash;
    director.shadow = shadow;

    // The strike it looks up at: held a moment after the flash, on the side of the sky it lit.
    if (flash > 0.3 && s.strikeHold <= 0) s.strikeSide = director.flashDir.x >= 0 ? 1 : -1;
    s.strikeHold = flash > 0.3 ? HERO_IDLE.strikeHoldS : Math.max(0, s.strikeHold - dt);
    s.strike = THREE.MathUtils.damp(s.strike, s.strikeHold > 0 && !reducedMotion ? 1 : 0, s.strikeHold > 0 ? 3 : 1.2, dt);
    const landed = t >= INTRO.landAt;
    if (landed && director.impactTime < 0 && !reducedMotion && !director.introSkipped) director.impactTime = director.time - (t - INTRO.landAt);
    const impact = reducedMotion || director.introSkipped ? 0 : impactEnvelope(t);
    // Fire breath on the way in: a breath in, the jet, then smoke.
    const FIRE = HERO.fx.fire;
    const breathFire =
      FIRE.enabled && !reducedMotion && !director.introSkipped ? fireBreath(t) : { inhale: 0, fire: 0, smoke: 0 };
    const fireFlicker = breathFire.fire * (0.8 + 0.2 * Math.sin(t * 41) * Math.sin(t * 17.3));
    director.fire = breathFire.fire;
    director.fireSmoke = breathFire.smoke;
    director.shake = reducedMotion ? 0 : impact * 0.09 + roar * 0.06 + flash * 0.015 + breathFire.fire * 0.012;

    // ---- Flight path ---------------------------------------------------
    const u = flightProgress(t);
    path.getPointAt(u, _pos);
    path.getTangentAt(Math.min(u, 0.995), _tan);
    // Keep the body flatter than the dive so it reads as flying, not falling.
    _tan.y *= 0.45;
    _tan.normalize();

    const heading = Math.atan2(_tan.x, _tan.z);
    let dHeading = heading - s.heading;
    dHeading = Math.atan2(Math.sin(dHeading), Math.cos(dHeading));
    s.heading = heading;
    const rollTarget = THREE.MathUtils.clamp((-dHeading / Math.max(dt, 1e-3)) * 0.9, -0.7, 0.7);
    s.roll = THREE.MathUtils.damp(s.roll, landed ? 0 : rollTarget, 2.5, dt);

    aim.position.copy(_pos);
    aim.lookAt(_tan.add(_pos));
    _qFlight.copy(aim.quaternion).multiply(_qTmp.setFromAxisAngle(_tan.set(0, 0, 1), s.roll));
    // Flare: rear up (nose high) and swing round to the final stance, then settle level.
    const brake = smoothstep(INTRO.flareStart - 0.5, INTRO.landAt, t);
    const rearUp = brake * (1 - smoothstep(INTRO.landAt - 0.15, INTRO.landAt + 0.5, t)) * 0.5;
    // Scroll fly-away: once landed, the page scroll lifts it off (wings first) and brings it back.
    const flyTarget = reducedMotion || !HERO.scroll.enabled || t < SETTLED_TIME ? 0 : director.flyTarget;
    director.fly = THREE.MathUtils.damp(director.fly, flyTarget, HERO.scroll.speed, dt);
    if (Math.abs(director.fly - flyTarget) < 0.002) director.fly = flyTarget;
    const fly = flyAway(director.fly);
    _euler.set(-rearUp - fly.lift * 0.5, st.standYaw, 0);
    _qLand.setFromEuler(_euler);
    g.quaternion.slerpQuaternions(_qFlight, _qLand, brake);

    // ---- Wings -----------------------------------------------------------
    const w = wingWeights(t, reducedMotion);
    if (mixer.flap) mixer.flap.timeScale = flapRate(t);
    // Flap clip: 1 s cycle, frame 0 = wings at the top, downstroke over the first 55%.
    const phase = mixer.flap ? (mixer.flap.time / mixer.flap.getClip().duration) % 1 : 0;
    const downstroke = phase < 0.55 ? Math.sin((Math.PI * phase) / 0.55) : 0;
    // The body lifts late in the downstroke, once the wings have pushed the air down.
    const bob = Math.cos((phase - 0.6) * Math.PI * 2) * span * 0.012 * w.flap;
    const breathe = landed ? (1 - Math.cos((2 * Math.PI * t) / HERO_IDLE.period)) * span * 0.001 : 0;

    const flyBob = Math.cos((phase - 0.6) * Math.PI * 2) * span * 0.02 * fly.wings;
    g.position.set(_pos.x, _pos.y + bob + breathe + landingDip(t) * span + fly.lift * span * HERO.scroll.height + flyBob, _pos.z);
    g.scale.setScalar(scale);
    g.visible = st.dragonVisible;
    director.dragonPosition.copy(g.position);
    director.dragonAltitude = Math.max(0, g.position.y - st.groundY - rig.stand.chestHeight * scale);
    // Contact shadow: the flight silhouette while airborne, the landed footprint once down.
    director.footprint = THREE.MathUtils.lerp(span * 0.75, rig.stand.width * scale * HERO_LOOK.shadowSize, w.stand);

    // Wind at the character: downstrokes nearby, the flare's back-wash and the touchdown blast.
    _toChar.copy(g.position).sub(st.landing);
    const near = 1 - smoothstep(span * 0.5, span * 5, _toChar.length());
    const settled = landed ? Math.max(0, Math.sin(t * 0.6)) * 0.08 : 0;
    director.gust = Math.min(1.4, downstroke * fly.wings * (1 - fly.lift) * 0.9 + downstroke * w.flap * near * 0.9 + w.flare * near * (0.5 + downstroke * 0.4) + impact * 1.2 + settled);

    const fold = wingFold(t, reducedMotion);
    // Idle breath once landed: chest swells, wings and head lift a little (both sides alike).
    const breath = (1 - Math.cos((2 * Math.PI * t) / HERO_IDLE.period)) / 2;
    const idle = w.stand * fold * (1 - fly.wings);
    director.idle = idle;

    // Standing still far back, the bones are posed every other frame (the pose math over its 266
    // bones is most of the dragon's CPU time); anything that moves fast poses every frame.
    const quiet =
      HERO_IDLE.halfRate && idle >= 1 && fly.wings === 0 && director.flyTarget === 0 && roar === 0 && turn === 0 &&
      sinceSummon < 0 && breathFire.inhale === 0 && breathFire.fire === 0;
    s.poseDt += dt;
    s.poseFrame++;
    const poseNow = !quiet || s.poseFrame % 2 === 0;
    const pdt = s.poseDt;
    if (poseNow) {
      s.poseDt = 0;
      const held = w.flare + w.stand;
      // The wing-beat pose for the fly-away is taken first, before the landed pose is laid over it.
      if (fly.wings > 0 && held >= 1) {
        applyPose(rig.bones, rig.basePose);
        mixer.mixer.update(pdt);
        if (!s.flightPose) s.flightPose = snapshot(rig.bones);
        else
          for (let i = 0; i < rig.bones.length; i++) {
            s.flightPose[i].p.copy(rig.bones[i].position);
            s.flightPose[i].q.copy(rig.bones[i].quaternion);
            s.flightPose[i].s.copy(rig.bones[i].scale);
          }
      }
      if (held < 1) {
        applyPose(rig.bones, rig.basePose);
        mixer.mixer.update(pdt);
      } else {
        applyPose(rig.bones, rig.standPose);
      }
      // Touch down with the wings still out, hold, then fold them into the guard pose.
      blendTowardPoses(rig.bones, rig.flarePose, rig.spreadPose, held > 0 ? w.stand / held : 0, held);
      blendTowardPoses(rig.bones, rig.standPose, rig.standPose, 0, fold * w.stand);

      // The summon roar throws the wings open again; they fold back as it ends.
      const summonOpen = sinceSummon < 0 ? 0 : roarTurn(sinceSummon - SUMMON.roarAt) * HERO.summonWings * (reducedMotion ? 0.4 : 1);
      if (summonOpen > 0) blendTowardPoses(rig.bones, rig.spreadPose, rig.spreadPose, 0, summonOpen);
      // Now and then, standing quiet, it settles its wings: they ease part-way open and fold again.
      const settle = reducedMotion ? 0 : idleMove(t - SETTLED_TIME - HERO_IDLE.wingSettleEvery[0] / 2, HERO_IDLE.wingSettleEvery[0], HERO_IDLE.wingSettleEvery[1]).amount;
      if (settle > 0) blendTowardPoses(rig.bones, rig.spreadPose, rig.spreadPose, 0, settle * HERO_IDLE.wingSettle * idle);

      // ---- Head: loom over the character, then glance after the pointer --------
      blendTowardPoses(rig.bones, rig.breathPose, rig.breathPose, 0, breath * w.stand * fold);
      rig.chest?.scale.multiplyScalar(1 + (HERO_IDLE.breathScale - 1) * breath * w.stand + (FIRE.chestSwell - 1) * breathFire.inhale);
      const loom = reducedMotion ? 1 : smoothstep(INTRO.loomStart, INTRO.loomEnd, t);
      const lookWeight = loom * (1 - turn);
      // Roar: swing the head away from the character (toward screen centre), into profile.
      const away = st.landing.x >= 0 ? 1 : -1;
      const roarYaw = away * ROAR_TURN_SIGN * THREE.MathUtils.degToRad(ROAR.turnDeg) * turn;
      // A strike makes it look up toward the bolt, then back, the way the pointer does.
      const strike = s.strike * idle;
      s.lookYaw = THREE.MathUtils.damp(s.lookYaw, (director.pointer.x * deg(HERO_IDLE.followDeg) + s.strikeSide * deg(HERO_IDLE.strikeDeg) * strike) * lookWeight, 2, pdt);
      s.lookPitch = THREE.MathUtils.damp(s.lookPitch, (director.pointer.y * deg(HERO_IDLE.followPitchDeg) + deg(HERO_IDLE.strikeLiftDeg) * strike) * lookWeight, 2, pdt);
      // Idling: now and then it looks over at the character (the opposite way to the roar's turn).
      const move = idleMove(t - SETTLED_TIME, HERO_IDLE.moveEvery[0], HERO_IDLE.moveEvery[1]);
      const moveAmount = reducedMotion || sinceSummon >= 0 ? 0 : move.amount * (1 - turn) * (1 - fly.wings);
      const glanceYaw = move.kind === 0 ? -away * ROAR_TURN_SIGN * THREE.MathUtils.degToRad(HERO_IDLE.glanceDeg) * moveAmount : 0;
      const tilt = move.kind === 1 ? THREE.MathUtils.degToRad(HERO_IDLE.tiltDeg) * moveAmount : 0;
      const neckCount = Math.max(1, rig.neck.length);
      for (let i = 0; i < rig.neck.length; i++) {
        const bone = rig.neck[i];
        const k = (i + 1) / neckCount;
        rotateLocal(bone, 0, 0, 1, ((-s.lookYaw + roarYaw + glanceYaw) / neckCount) * (0.6 + k * 0.8));
        rotateLocal(bone, 1, 0, 0, -s.lookPitch / neckCount);
      }
      if (rig.head) {
        rotateLocal(rig.head, 1, 0, 0, deg(ROAR.headLiftDeg) * roar + deg(FIRE.headRaiseDeg) * Math.max(breathFire.inhale * 0.6, breathFire.fire));
        rotateLocal(rig.head, 0, 1, 0, tilt);
      }
      if (rig.jaw) {
        // The flight pose roars open-mouthed; once landed the jaw shuts (the stance clip leaves it
        // hanging open), and the roar opens it from there. The jaw is a pure local-X hinge.
        const q = rig.jaw.quaternion;
        const posed = 2 * Math.atan2(q.x, q.w);
        // With the fire breath on, it flies in with its mouth shut and opens it only for the flame.
        const closed = THREE.MathUtils.lerp(posed, THREE.MathUtils.degToRad(ROAR.closedJawDeg), FIRE.enabled ? 1 : w.stand);
        q.setFromAxisAngle(_xAxis, closed - THREE.MathUtils.degToRad(ROAR.openDeg) * Math.max(roar, breathFire.fire * FIRE.jawOpen));
      }

      // Fly-away: the whole body eases into the wing-beat.
      if (fly.wings > 0 && s.flightPose && held >= 1) {
        // The flight pose sits elsewhere in the model than the landed one: hold the chest where it
        // is while the body changes shape, so only `fly.lift` moves the dragon.
        rig.chest?.updateWorldMatrix(true, false);
        rig.chest?.getWorldPosition(_chestBefore);
        blendTowardPoses(rig.bones, s.flightPose, s.flightPose, 0, fly.wings);
        rig.chest?.updateWorldMatrix(true, false);
        rig.chest?.getWorldPosition(_chestAfter);
        if (rig.chest) g.position.add(_chestBefore.sub(_chestAfter));
      }

      // ---- Tail: travelling wave, livelier in flight, a heavy sway at rest ------
      const tailEnergy = landed ? 0.6 * HERO_IDLE.tailSway : 1.4;
      for (let i = 0; i < rig.tail.length; i++) {
        const falloff = 0.4 + (i / rig.tail.length) * 0.9;
        rotateLocal(rig.tail[i], 0, 0, 1, Math.sin(t * 1.2 - i * 0.42) * 0.05 * falloff * tailEnergy);
        rotateLocal(rig.tail[i], 1, 0, 0, Math.sin(t * 0.8 - i * 0.35) * 0.025 * falloff);
      }
    }

    // ---- Material ------------------------------------------------------
    uniforms.uTime.value = t;
    uniforms.uBackLightDir.value.copy(BACK_LIGHT_WORLD).transformDirection(camera.matrixWorldInverse);
    // With no sun, light only comes through the wing membranes when lightning is behind them.
    uniforms.uBackLightColor.value.copy(KAMISH_RED).lerp(SHADOW_BLUE, shadow).multiplyScalar(HERO.storm.wingGlow + flash * 1.6);
    uniforms.uShadow.value = shadow;
    // A black silhouette against the storm while far away; lit as it comes close.
    // Once landed it steps back visually: darker, less saturated, sinking into the ground haze.
    uniforms.uGroundY.value = st.groundY;
    uniforms.uGroundFade.value = span * HERO_LOOK.groundFade;
    uniforms.uDesaturate.value = HERO_LOOK.desaturate * w.stand;
    uniforms.uDim.value = 1 - (1 - HERO_LOOK.dim) * w.stand;
    uniforms.uHaze.value = HERO_LOOK.haze * w.stand;
    // The edges fade with the distance as the body does, and flare back as lightning strikes. As a
    // shadow soldier it keeps half of its blue edge light: that light is what shapes it then.
    uniforms.uRimHaze.value = HERO_LOOK.rimHaze * w.stand * (1 - flash) * (1 - 0.5 * shadow);
    // The same darkening as the body, so its edges and wings are lit like its torso; a strike lifts it.
    uniforms.uAddDim.value = THREE.MathUtils.lerp(1, uniforms.uDim.value, 1 - flash);
    uniforms.uEyeGlow.value = THREE.MathUtils.lerp(1, eyeGlow(t, HERO_IDLE.blinkEvery), idle);
    uniforms.uBackRim.value = HERO.fx.backRim;
    uniforms.uToon.value = HERO.toon.amount;
    uniforms.uToonRange.value = HERO.toon.range;
    uniforms.uToonTones.value.fromArray(HERO.toon.tones);
    uniforms.uLava.value =
      THREE.MathUtils.lerp(HERO.lava.low, HERO.lava.high, breath) * w.stand * (1 - shadow) + roar * 2 * HERO.roarGlow + breathFire.inhale * 3 + fireFlicker * 2;
    uniforms.uLavaColor.value.set(HERO.lava.color);
    const fog = frame.scene.fog as THREE.FogExp2 | null;
    if (fog) uniforms.uHazeColor.value.copy(fog.color);
    uniforms.uReveal.value = reducedMotion ? 1 : Math.max(smoothstep(0.45, 0.85, u), flash * 0.5) * director.fadeIn;
    uniforms.uRimStrength.value =
      HERO.storm.restRim * (0.45 + smoothstep(0.3, 0.9, u) * 0.55) + roar * 1.4 * HERO.roarGlow + flash * HERO.storm.lightning.rim + impact * 0.6 + shadow * 0.35;
    const emissive = baseEmissive * (1 + roar * 1.2 * HERO.roarGlow + shadow * 0.5 + fireFlicker * 2);
    for (const m of materials) m.emissiveIntensity = emissive;
    _color.copy(KAMISH_RED).lerp(SHADOW_VIOLET, shadow * 0.5).lerp(SHADOW_BLUE, shadow * 0.7);

    if (rig.snout && rig.head) {
      rig.head.updateWorldMatrix(true, true);
      rig.snout.getWorldPosition(director.mouth);
      rig.head.getWorldPosition(director.mouthDir);
      director.mouthDir.subVectors(director.mouth, director.mouthDir).normalize();
    }
    if (mouthLight.current && rig.jaw) {
      rig.jaw.updateWorldMatrix(true, false);
      rig.jaw.getWorldPosition(mouthLight.current.position);
      mouthLight.current.intensity = roar * 40 * HERO.roarGlow + fireFlicker * FIRE.light;
      mouthLight.current.distance = span * 0.8;
      mouthLight.current.color.copy(_color);
    }

    if (!s.ready) {
      s.ready = true;
      onReady?.();
    }
  });

  return (
    <>
      <group ref={root}>
        <group rotation-y={rig.fix.rotationY} position={rig.fix.offset}>
          <primitive object={scene} />
        </group>
      </group>
      <pointLight ref={mouthLight} distance={9} decay={2} intensity={0} />
    </>
  );
}

