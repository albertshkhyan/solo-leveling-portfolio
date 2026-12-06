import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import { createPortal, useFrame, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { HERO } from './hero';
import { EyeFlame } from './EyeFlame';
import { SKY_CYAN, SHADOW_BLUE, type Director } from './director';
import type { Stage } from './layout';
import type { StageRef } from './Ground';
import { RIG, SYSTEM_OPEN, isGesture, nextRigState, rigFlare, systemOpen, smoothstep, type RigState } from './choreography';
import { CEL_GLSL, celUniforms, createPosterFrame, figureSpace, findBody, fitPosterFrame, type FigureSpace } from './cel';
import { WIND_GLSL } from './glsl';
import { PalmEnergy } from './PalmEnergy';
import { placeSystemWindow, type SystemDom } from './systemDom';
import { skinnedRaycast } from './skinnedRaycast';

/**
 * Sung Jinwoo: public/models/jinwoo-rig.glb, one skinned model with its skeleton and clips, built by
 * scripts/blender/rig_character.py from the standing model (sources/models/jinwoo.glb), its left hand
 * grafted from the ARISE pose's model, and packed by scripts/models/pack-rig.mjs. A base colour
 * texture, his creases inked in the vertex colours and the wind's weights in their alpha. After
 * replacing it, bump its `?v=` here and in index.html, which preloads it.
 */
export const CHARACTER_MODEL_URL = `${import.meta.env.BASE_URL}models/jinwoo-rig.glb?v=1`;

const C = HERO.character;
const INK = new THREE.Color(C.outlineColor);
const CHARGED_INK = new THREE.Color(...HERO.charge.outline);
const inkColor = new THREE.Color();
const S = C.system;
const W = C.wind;

const VERT = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
${WIND_GLSL}
varying vec3 vColor;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vColor = color.rgb;
  vUv = uv;
  #ifdef USE_COLOR_ALPHA
  float wind = color.a;
  #else
  float wind = 0.0;
  #endif
  // position and normal as his skeleton has moved them: transformed, objectNormal
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  transformed = windDisplace(transformed, wind);
  vec4 mv = modelViewMatrix * vec4(transformed, 1.0);
  vNormal = normalize(normalMatrix * objectNormal);
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

/** Cel shading in his own colours (the texture, times the inked creases; see CEL_GLSL), with the edge light cyan from the night sky behind him, deeper blue once the shadow is summoned. */
const FRAG = /* glsl */ `
${CEL_GLSL}
varying vec3 vColor;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vec3 base = texture2D(uMap, vUv).rgb * vColor;
  gl_FragColor = vec4(celShade(base, normalize(vNormal), normalize(vView)), 1.0);
  #include <colorspace_fragment>
}`;

/** The ink line: the body drawn again, pushed out along its normals, back faces only. */
const OUTLINE_VERT = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
${WIND_GLSL}
uniform float uThickness;
void main() {
  #ifdef USE_COLOR_ALPHA
  float wind = color.a;
  #else
  float wind = 0.0;
  #endif
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  transformed = windDisplace(transformed, wind);
  vec4 mv = modelViewMatrix * vec4(transformed, 1.0);
  mv.xyz += normalize(normalMatrix * objectNormal) * uThickness;
  gl_Position = projectionMatrix * mv;
}`;

const OUTLINE_FRAG = /* glsl */ `
uniform vec3 uColor;
void main() {
  gl_FragColor = vec4(uColor, 1.0);
  #include <colorspace_fragment>
}`;

interface FigureMaterials {
  body: THREE.ShaderMaterial;
  ink: THREE.ShaderMaterial;
  /** Shared by both: the wind, set each frame. */
  wind: { uTime: { value: number }; uBreeze: { value: number }; uGust: { value: number } };
}

/** His cel material and his ink line, which move with the same wind. */
function figureMaterials(): FigureMaterials {
  const wind = { uTime: { value: 0 }, uBreeze: { value: 0 }, uGust: { value: 0 } };
  const space = { uToRoot: { value: new THREE.Matrix4() }, uToMesh: { value: new THREE.Matrix3() } };
  return {
    wind,
    body: new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      vertexColors: true,
      uniforms: { ...celUniforms(C, SKY_CYAN), ...wind, ...space },
      fog: false,
    }),
    ink: new THREE.ShaderMaterial({
      vertexShader: OUTLINE_VERT,
      fragmentShader: OUTLINE_FRAG,
      vertexColors: true,
      uniforms: { ...wind, ...space, uThickness: { value: 0 }, uColor: { value: new THREE.Color(C.outlineColor) } },
      side: THREE.BackSide,
      fog: false,
    }),
  };
}

/**
 * Dresses the loaded body in the cel material (its own texture) and draws it a second time, on the
 * same skeleton, as the ink line. Returns the undoing.
 */
function dress(body: THREE.Mesh, materials: FigureMaterials, space: FigureSpace): () => void {
  const loaded = body.material;
  materials.body.uniforms.uMap.value = (loaded as THREE.MeshStandardMaterial).map ?? null;
  (materials.body.uniforms.uToRoot.value as THREE.Matrix4).copy(space.toRoot);
  (materials.body.uniforms.uToMesh.value as THREE.Matrix3).copy(space.toMesh);
  body.material = materials.body;
  body.frustumCulled = false; // the clips and the wind move him past the bounds of his rest pose
  body.renderOrder = 2;
  body.userData.actor = 'jinwoo'; // for the clicks on him (the army's picker, DragonScene's hitTest)
  const skinned = body as THREE.SkinnedMesh;
  if (skinned.isSkinnedMesh) {
    // Those clicks: his bounds, in metres from between his feet, round every pose (three.js would
    // measure them once, in whatever pose he was in at the first click), and a quicker raycast.
    skinned.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0.25), 1.25);
    skinned.raycast = skinnedRaycast;
  }
  let ink: THREE.Mesh | null = null;
  if (C.outline > 0 && body.parent) {
    if (skinned.isSkinnedMesh) {
      const twin = new THREE.SkinnedMesh(body.geometry, materials.ink);
      twin.bind(skinned.skeleton, skinned.bindMatrix);
      ink = twin;
    } else {
      ink = new THREE.Mesh(body.geometry, materials.ink);
    }
    ink.position.copy(body.position);
    ink.quaternion.copy(body.quaternion);
    ink.scale.copy(body.scale);
    ink.frustumCulled = false;
    ink.renderOrder = 2;
    body.parent.add(ink);
  }
  return () => {
    body.material = loaded;
    delete body.userData.actor;
    Reflect.deleteProperty(body, 'raycast'); // three.js's own again
    ink?.removeFromParent();
  };
}

const _m = new THREE.Matrix4();
const IDENTITY = new THREE.Matrix4();

/**
 * Each object's own transform as loaded (his rest pose), taken the first time his model is seen:
 * the loader's cache hands the same objects to every mount, which his clips have moved since.
 */
const REST = new WeakMap<THREE.Object3D, Map<THREE.Object3D, THREE.Matrix4>>();
function restPose(scene: THREE.Object3D): Map<THREE.Object3D, THREE.Matrix4> {
  let rest = REST.get(scene);
  if (!rest) {
    const own = new Map<THREE.Object3D, THREE.Matrix4>();
    scene.traverse((o) => own.set(o, new THREE.Matrix4().compose(o.position, o.quaternion, o.scale)));
    REST.set(scene, own);
    rest = own;
  }
  return rest;
}

/**
 * Hangs `anchor` from `bone` (from the model itself without one) so that its axes are the model's
 * own at rest: what hangs from it is placed in metres from between his feet as in his rest pose,
 * and moves with the bone. Returns the undoing.
 */
function hangAtRest(scene: THREE.Object3D, bone: THREE.Object3D | undefined, anchor: THREE.Object3D, rest: Map<THREE.Object3D, THREE.Matrix4>) {
  const parent = bone ?? scene;
  _m.identity();
  for (let o: THREE.Object3D | null = parent; o && o !== scene; o = o.parent) _m.premultiply(rest.get(o) ?? IDENTITY);
  _m.invert().decompose(anchor.position, anchor.quaternion, anchor.scale);
  parent.add(anchor);
  return () => {
    parent.remove(anchor);
  };
}

const _yaw = new THREE.Quaternion();
const _palm = new THREE.Vector3();
const _burstScale = new THREE.Vector3();
const PALM = new THREE.Vector3(...S.palm);
// His face (between his eyes, on the head bone), and a point S.face to its side: how big it shows.
const FACE = new THREE.Vector3(...C.eyes.left).add(new THREE.Vector3(...C.eyes.right)).multiplyScalar(0.5);
const FACE_SIDE = FACE.clone().add(new THREE.Vector3(S.face, 0, 0));
const _face = new THREE.Vector3();
const _faceSide = new THREE.Vector3();
const Y_AXIS = new THREE.Vector3(0, 1, 0);

/** Under reduced motion he holds still poses, each its loop's first frame: a gesture shows where it goes. */
const STILL: Record<RigState, RigState> = { idle: 'idle', toArise: 'idle', arise: 'arise', toSystem: 'system', system: 'system', toIdle: 'idle' };

type Actions = Record<RigState, THREE.AnimationAction>;

/** Where his clips are: the state, and the blend into it from what was showing. */
interface RigPlay {
  state: RigState;
  /** ARISE has been played for the summon. */
  risen: boolean;
  /** The burst from his open hand (AriseBurst.tsx) is still to come: set with the summon's ARISE, spent at its apex. */
  burst: boolean;
  /** Seconds of his clips' time (the mixer's), for the blends. */
  clock: number;
  blend: { to: THREE.AnimationAction; from: [THREE.AnimationAction, number][]; start: number; seconds: number } | null;
}

const restingPlay = (): RigPlay => ({ state: 'idle', risen: false, burst: false, clock: 0, blend: null });

interface CharacterProps {
  director: Director;
  /** The System is wanted open (he has been clicked after ARISE, and it is not closed): he turns his palm up and the energy gathers there (SYSTEM_OPEN). */
  system?: boolean;
  /** Called when the System's window is to come in beside his palm (the page materialises it). */
  onSystemOpened?: () => void;
  /** The System's window on the page, which this places beside his palm each frame. */
  systemDom?: RefObject<SystemDom>;
  stage: StageRef;
  baseCamera: THREE.PerspectiveCamera;
  reducedMotion: boolean;
  onFirstFrame?: () => void;
}

/**
 * The character, standing in the 3D scene exactly where his DOM image sits (the image stays in the
 * page for layout and accessibility, hidden once this renders). Living in the scene lets the dragon
 * land *behind* him and the dust roll *in front of* him. He faces the camera and turns a little
 * toward the pointer, and the wind is in his coat and hair.
 *
 * One model, on one skeleton, for every pose: his clips (RIG in choreography.ts) blend from one to
 * the next. He idles, hand in his coat's pocket; at the summon (director.summonAt) he draws the hand
 * out and thrusts it forward, open on the shout's word, and holds the ARISE pose, his army raised.
 * Clicked then, he turns the hand over, palm up, and calls up the System: the shadow's energy gathers
 * at his palm (PalmEnergy, on his hand's bone) as it turns, and the page materialises the System's
 * profile window beside it (SystemProfileWindow), which this keeps placed there. Closed, the energy
 * fades as he lowers the hand into the pocket again; clicked again, he raises it and turns it up.
 */
export function Character({ director, system = false, onSystemOpened, systemDom, stage, baseCamera, reducedMotion, onFirstFrame }: CharacterProps) {
  const group = useRef<THREE.Group>(null);
  const notified = useRef(false);
  const yaw = useRef(0);
  const frame = useMemo(() => createPosterFrame(), []);
  const { scene, animations } = useGLTF(CHARACTER_MODEL_URL, false, true);
  const body = useMemo(() => findBody(scene), [scene]);
  const space = useMemo(() => figureSpace(scene, body), [scene, body]);
  const rest = useMemo(() => restPose(scene), [scene]);
  const skeleton = body && (body as THREE.SkinnedMesh).isSkinnedMesh ? (body as THREE.SkinnedMesh).skeleton : null;
  // Whether the System's window has been called in since it was last opened.
  const windowCalled = useRef(false);
  const { camera, size } = useThree();
  const onSystemOpenedRef = useRef(onSystemOpened);
  onSystemOpenedRef.current = onSystemOpened;
  const systemRef = useRef(system);
  systemRef.current = system;

  const materials = useMemo(() => figureMaterials(), []);
  useEffect(
    () => () => {
      materials.body.dispose();
      materials.ink.dispose();
    },
    [materials]
  );

  useLayoutEffect(() => {
    if (!body) return;
    return dress(body, materials, space);
  }, [body, materials, space]);

  // His eyes ride on the head bone, the System's energy on his left hand's (at his palm).
  const headAnchor = useMemo(() => new THREE.Group(), []);
  const palmAnchor = useMemo(() => new THREE.Group(), []);
  useLayoutEffect(() => {
    if (!body) return;
    const unhangHead = hangAtRest(scene, skeleton?.getBoneByName('head'), headAnchor, rest);
    const unhangPalm = hangAtRest(scene, skeleton?.getBoneByName('hand_L'), palmAnchor, rest);
    return () => {
      unhangHead();
      unhangPalm();
    };
  }, [body, skeleton, scene, rest, headAnchor, palmAnchor]);

  // His clips: the loops hold a pose, the gestures play once and hold their last frame.
  const mixer = useMemo(() => new THREE.AnimationMixer(scene), [scene]);
  const actions = useMemo<Actions | null>(() => {
    const out: Partial<Actions> = {};
    for (const [state, name] of Object.entries(RIG.clips) as [RigState, string][]) {
      const clip = THREE.AnimationClip.findByName(animations, name);
      if (!clip) return null; // a still figure: he stands as modelled
      const action = mixer.clipAction(clip);
      if (isGesture(state)) {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      }
      out[state] = action;
    }
    return out as Actions;
  }, [mixer, animations]);
  const play = useRef<RigPlay>(restingPlay());

  /**
   * Goes to `state`, its clip from `at` seconds in, blending in over `seconds` from whatever shows
   * (every other clip giving way in proportion to its share, so the shares always sum to one and no
   * part of him falls back to his rest pose).
   */
  const enter = (state: RigState, at: number, seconds: number) => {
    if (!actions) return;
    const p = play.current;
    const to = actions[reducedMotion ? STILL[state] : state];
    const from: [THREE.AnimationAction, number][] = [];
    for (const a of Object.values(actions)) if (a !== to && a.isScheduled() && a.getEffectiveWeight() > 0) from.push([a, a.getEffectiveWeight()]);
    to.reset();
    to.time = reducedMotion ? 0 : at;
    to.setEffectiveWeight(seconds > 0 ? 0 : 1);
    to.play();
    to.paused = reducedMotion;
    if (seconds > 0) p.blend = { to, from, start: p.clock, seconds };
    else {
      for (const [a] of from) a.stop();
      p.blend = null;
    }
    p.state = state;
  };
  const enterRef = useRef(enter);
  enterRef.current = enter;

  /**
   * The System opens with the gesture that turns his palm up, `at` seconds into it: its energy and
   * its window are timed from that gesture's start (SYSTEM_OPEN). Igris stands at the first call
   * (director.systemAt).
   */
  const openSystem = (at: number) => {
    director.systemOpenAt = director.time - at;
    if (director.systemAt === null) director.systemAt = director.time;
    windowCalled.current = false;
  };

  // Posed before he is first drawn (his rest pose has the hand out of the pocket): idle, or under
  // reduced motion, the still pose of where he is.
  useLayoutEffect(() => {
    if (!actions) return;
    enterRef.current(play.current.state, 0, 0);
    mixer.update(0);
  }, [actions, mixer, reducedMotion]);
  useEffect(
    () => () => {
      mixer.stopAllAction(); // which puts every bone back as loaded
      play.current = restingPlay();
    },
    [mixer]
  );

  useFrame((_, rawDelta) => {
    const g = group.current;
    const s: Stage | null = stage.current;
    if (!g || !s || !body) return;

    // The poster's window (C.frame, in the model's own plane) on the DOM image's box, facing the camera.
    fitPosterFrame(s, baseCamera, frame);
    const scale = frame.scale;
    const cx = (s.character.left + s.character.right) / 2;

    // Turned a little toward the pointer.
    const dt = Math.min(rawDelta, 1 / 20);
    const follow = THREE.MathUtils.clamp(director.pointer.x - cx, -1, 1) * THREE.MathUtils.degToRad(C.followDeg);
    const sway = Math.sin(director.time * 0.45) * THREE.MathUtils.degToRad(C.swayDeg);
    yaw.current = THREE.MathUtils.damp(yaw.current, reducedMotion ? 0 : follow + sway, 2.5, dt);
    g.quaternion.copy(frame.quaternion).multiply(_yaw.setFromAxisAngle(Y_AXIS, yaw.current));
    g.scale.setScalar(scale);
    g.position.copy(frame.origin);
    g.visible = true;

    // His clips: where they go next (the summon, the System wanted or not, a gesture played through).
    const wanted = systemRef.current;
    const since = director.summonAt === null ? null : director.time - director.summonAt;
    const p = play.current;
    let flare = 0;
    if (actions) {
      const step = reducedMotion ? 0 : Math.min(rawDelta, 0.25); // real time, to stay with the audio
      p.clock += step;
      const shown = actions[reducedMotion ? STILL[p.state] : p.state];
      let done = false;
      if (isGesture(p.state)) {
        // Under reduced motion ARISE comes with the word; the rest at once.
        if (reducedMotion) done = p.state !== 'toArise' || since === null || since >= RIG.apex;
        else done = shown.time >= shown.getClip().duration - 1e-3;
      }
      const ariseDue = since !== null && !p.risen;
      const next = nextRigState(p.state, ariseDue, wanted, done);
      if (next !== p.state) {
        let at = 0;
        if (next === 'toArise' && ariseDue) {
          // The summon: from where the shout is (its word at RIG.apex), unless that has gone by
          // while his model was loading, so he is never seen to jump into the gesture.
          p.risen = true;
          p.burst = !reducedMotion;
          if (since !== null && since <= RIG.lateS) at = since;
        }
        enter(next, at, reducedMotion ? 0 : isGesture(next) ? RIG.blendIn : RIG.blendOut);
        if (next === 'toSystem' && wanted) openSystem(0);
      }
      // The blend into the clip now showing.
      const b = p.blend;
      if (b) {
        const k = smoothstep(0, 1, (p.clock - b.start) / b.seconds);
        b.to.setEffectiveWeight(k);
        for (const [a, w] of b.from) a.setEffectiveWeight(w * (1 - k));
        if (k >= 1) {
          for (const [a] of b.from) a.stop();
          p.blend = null;
        }
      }
      mixer.update(step);
      // The burst from his open hand as the thrust ends (RIG.apex), from where his palm is then.
      if (p.burst && p.state === 'toArise' && actions.toArise.time >= RIG.apex) {
        p.burst = false;
        g.updateMatrixWorld();
        director.ariseBurstPoint.copy(PALM).applyMatrix4(palmAnchor.matrixWorld);
        director.ariseBurstScale = _burstScale.setFromMatrixScale(palmAnchor.matrixWorld).x;
        director.ariseBurstAt = director.time - (actions.toArise.time - RIG.apex);
      }
      const t = reducedMotion ? (p.state === 'toArise' && since !== null ? since : 0) : actions[p.state].time;
      flare = rigFlare(p.state, t);
    }
    director.arise = flare;

    // The System: closed, its energy fades (PalmEnergy) as he lowers the hand. Called again while the
    // hand is still turning up (closed meanwhile), it opens from where the gesture is.
    if (!wanted && director.systemOpenAt !== null) director.systemOpenAt = null;
    if (wanted && director.systemOpenAt === null && actions && (p.state === 'toSystem' || p.state === 'system'))
      openSystem(p.state === 'toSystem' && !reducedMotion ? actions.toSystem.time : SYSTEM_OPEN.gather[0]);
    if (director.systemOpenAt !== null) {
      const open = systemOpen(reducedMotion ? SYSTEM_OPEN.windowAt : director.time - director.systemOpenAt);
      if (open.window && !windowCalled.current) {
        windowCalled.current = true;
        onSystemOpenedRef.current?.();
      }
      // The window beside his palm, where the palm shows on the screen this frame, off his face.
      const dom = systemDom?.current;
      if (dom?.window) {
        g.updateMatrixWorld();
        _palm.copy(PALM).applyMatrix4(palmAnchor.matrixWorld).project(camera);
        _face.copy(FACE).applyMatrix4(headAnchor.matrixWorld).project(camera);
        _faceSide.copy(FACE_SIDE).applyMatrix4(headAnchor.matrixWorld).project(camera);
        const palm = { x: ((_palm.x + 1) / 2) * size.width, y: ((1 - _palm.y) / 2) * size.height };
        const face = { x: ((_face.x + 1) / 2) * size.width, y: ((1 - _face.y) / 2) * size.height, r: (Math.abs(_faceSide.x - _face.x) / 2) * size.width };
        const at = placeSystemWindow(palm, dom.size, size, S.window, face);
        dom.window.style.transform = `translate3d(${at.left.toFixed(1)}px, ${at.top.toFixed(1)}px, 0)`;
        dom.window.style.setProperty('--palm-x', `${(palm.x - at.left).toFixed(1)}px`);
        dom.window.style.setProperty('--palm-y', `${(palm.y - at.top).toFixed(1)}px`);
      }
    }

    // The wind: a breeze, the dragon's gusts, and the power he gathers (the charge, ARISE).
    const wind = materials.wind;
    wind.uTime.value = director.time;
    wind.uBreeze.value = reducedMotion ? 0 : W.breeze;
    wind.uGust.value = reducedMotion ? 0 : W.gust * Math.min(1.5, director.gust + 0.5 * director.charge + 0.8 * flare);

    // Charged, his ink line turns into a thin electric-blue edge (gone again as ARISE takes over).
    const charged = reducedMotion ? 0 : director.charge * (1 - flare);
    inkColor.copy(INK).lerp(CHARGED_INK, charged);
    materials.body.uniforms.uFlash.value = director.flash;
    (materials.body.uniforms.uRimColor.value as THREE.Color).copy(SKY_CYAN).lerp(SHADOW_BLUE, director.shadow);
    materials.ink.uniforms.uThickness.value = C.outline * (C.frame.top - C.frame.bottom) * scale * (1 + HERO.charge.outlineGrow * charged);
    (materials.ink.uniforms.uColor.value as THREE.Color).copy(inkColor);

    if (!notified.current) {
      notified.current = true;
      // Hand over from the DOM image after this frame has been drawn.
      requestAnimationFrame(() => onFirstFrame?.());
    }
  });

  if (!body) return null;
  return (
    <group ref={group} visible={false}>
      <primitive object={scene} />
      {/* The System's energy, at his palm (HERO.character.system.palm), on his hand. */}
      {createPortal(
        <group position={PALM}>
          <PalmEnergy director={director} reducedMotion={reducedMotion} />
        </group>,
        palmAnchor
      )}
      {createPortal(<EyeFlame director={director} reducedMotion={reducedMotion} />, headAnchor)}
    </group>
  );
}
