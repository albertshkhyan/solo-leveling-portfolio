import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { createPortal, useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import characterImage from '@/assets/jinwoo-poster.webp';
import { HERO } from './hero';
import { EyeFlame, type EyeMix } from './EyeFlame';
import { KAMISH_RED, SHADOW_BLUE, SHADOW_VIOLET, type Director } from './director';
import type { Stage } from './layout';
import type { StageRef } from './Ground';
import { ARISE_POSE, SYSTEM_POSE, arisePose, smoothstep, systemPose } from './choreography';
import { CEL_GLSL, celUniforms, createPosterFrame, figureSpace, findBody, fitPosterFrame, type FigureSpace } from './cel';
import { NOISE_GLSL } from './glsl';
import { SweepMotes } from './Motes';
import { SCREEN_ANIM, createSystemScreen } from './systemScreen';
import { ErrorBoundary } from '../ErrorBoundary';

/**
 * Sung Jinwoo: public/models/jinwoo.glb, built by scripts/blender/wanderer.py from a Meshy AI
 * generation: a still figure (no skeleton) with a base colour texture, its creases inked in the
 * vertex colours and the wind's weights in their alpha. A model with a skeleton and the clips `idle`
 * and `arise` is also understood, and plays them. After replacing a model, bump its `?v=` here (and
 * in index.html, which preloads the standing one).
 */
export const CHARACTER_MODEL_URL = `${import.meta.env.BASE_URL}models/jinwoo.glb?v=10`;
/** Him in the ARISE pose (scripts/blender/pose.py): fetched once he is drawn, shown at the summon. */
export const ARISE_MODEL_URL = `${import.meta.env.BASE_URL}models/jinwoo-arise.glb?v=1`;
/** Him holding his phone out, the System's status on it (pose.py `system`): fetched at the summon, shown when he is clicked after it. */
export const SYSTEM_MODEL_URL = `${import.meta.env.BASE_URL}models/jinwoo-system.glb?v=1`;

const C = HERO.character;
const A = C.arise;
const S = C.system;
const W = C.wind;

/**
 * The wind: each vertex sways by COLOR_0's alpha (baked by the Blender scripts: the hem of his coat
 * and his hair). Sideways in the breeze; a gust, from the dragon behind him or the power he gathers,
 * lifts the coat toward the viewer and flutters it. In metres, from between his feet.
 */
const WIND_GLSL = /* glsl */ `
uniform mat4 uToRoot;
uniform mat3 uToMesh;
uniform float uTime;
uniform float uBreeze;
uniform float uGust;
vec3 windDisplace(vec3 p, float w) {
  if (w < 0.002) return p;
  vec3 r = (uToRoot * vec4(p, 1.0)).xyz;
  float phase = r.y * 2.4 + r.x * 1.6;
  float sway = sin(uTime * 1.9 + phase) * 0.6 + sin(uTime * 3.1 + phase * 1.7 + 1.0) * 0.4;
  float flutter = sin(uTime * 6.3 + phase * 3.0) * 0.5 + 0.5;
  vec3 d = vec3(sway * (uBreeze + uGust * 0.4), 0.0, uBreeze * 0.3 * (flutter - 0.5) + uGust * (0.6 + 0.4 * flutter));
  return p + uToMesh * (d * w * w);
}`;

/**
 * The sweep of shadow that changes him from one pose to the next. Over its band the body he leaves
 * (uKeep > 0) dissolves away, bottom to top, as the next dissolves in beneath it, a little ahead
 * (uMargin) so no pixel is left with neither: each pixel takes one body or the other by a dither
 * that is the same for both. A band of shadow lies around the sweep, with a line of light at its
 * middle. Far below him, it does nothing. A body already left (uKeep 0) is not drawn at all.
 */
const SWEEP_GLSL = /* glsl */ `
${NOISE_GLSL}
uniform float uSweep;
uniform float uKeep;
uniform float uBand;
uniform float uMargin;
uniform float uRagged;
uniform vec3 uEdge;
varying vec3 vRoot;
float dither(vec2 p) { return fract(52.9829189 * fract(0.06711056 * p.x + 0.00583715 * p.y)); }
float sweepHeight() {
  return vRoot.y - uSweep - (vnoise(vec2(vRoot.x, vRoot.z) * 9.0 + vRoot.y * 2.0) - 0.5) * uRagged;
}
bool sweepKeeps(float y) {
  if (uKeep == 0.0) return false;
  float hb = uBand * 0.5;
  float d = dither(gl_FragCoord.xy);
  return uKeep > 0.0 ? smoothstep(-hb, hb, y) > d : smoothstep(-hb, hb, y - uMargin) <= d;
}
vec3 sweepShade(vec3 col, float y) {
  col *= 1.0 - 0.9 * (1.0 - smoothstep(0.0, uBand * 0.5, abs(y)));
  return col + uEdge * (1.0 - smoothstep(0.0, 0.05, abs(y)));
}`;

const VERT = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
${WIND_GLSL}
varying vec3 vColor;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vView;
varying vec3 vRoot;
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
  vRoot = (uToRoot * vec4(transformed, 1.0)).xyz;
  vec4 mv = modelViewMatrix * vec4(transformed, 1.0);
  vNormal = normalize(normalMatrix * objectNormal);
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

/** Cel shading in his own colours (the texture, times the inked creases; see CEL_GLSL), with the edge light red from the storm behind him, blue once the shadow is summoned. */
const FRAG = /* glsl */ `
${CEL_GLSL}
${SWEEP_GLSL}
varying vec3 vColor;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  float y = sweepHeight();
  if (!sweepKeeps(y)) discard;
  vec3 base = texture2D(uMap, vUv).rgb * vColor;
  vec3 col = sweepShade(celShade(base, normalize(vNormal), normalize(vView)), y);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

/** The ink line: the body drawn again, pushed out along its normals, back faces only. */
const OUTLINE_VERT = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
${WIND_GLSL}
uniform float uThickness;
varying vec3 vRoot;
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
  vRoot = (uToRoot * vec4(transformed, 1.0)).xyz;
  vec4 mv = modelViewMatrix * vec4(transformed, 1.0);
  mv.xyz += normalize(normalMatrix * objectNormal) * uThickness;
  gl_Position = projectionMatrix * mv;
}`;

const OUTLINE_FRAG = /* glsl */ `
${SWEEP_GLSL}
uniform vec3 uColor;
void main() {
  if (!sweepKeeps(sweepHeight())) discard;
  gl_FragColor = vec4(uColor, 1.0);
  #include <colorspace_fragment>
}`;

/**
 * The phone's screen: the System's window (systemScreen.ts) laid over the model's own screen, which
 * comes with the sweep like the rest of him, lit up (uOn) once the sweep has passed it; its cyan
 * glows over the bloom's threshold.
 */
const SCREEN_VERT = /* glsl */ `
uniform mat4 uToRoot;
varying vec2 vUv;
varying vec3 vRoot;
void main() {
  vUv = uv;
  vRoot = (uToRoot * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SCREEN_FRAG = /* glsl */ `
${SWEEP_GLSL}
uniform sampler2D uMap;
uniform float uOn;
uniform float uGlow;
varying vec2 vUv;
void main() {
  float y = sweepHeight();
  if (!sweepKeeps(y)) discard;
  vec3 col = texture2D(uMap, vUv).rgb;
  float cyan = smoothstep(0.2, 0.8, (col.g + col.b) * 0.5 - col.r);
  col *= (1.0 + uGlow * cyan) * uOn;
  gl_FragColor = vec4(sweepShade(col, y), 1.0);
  #include <colorspace_fragment>
}`;

/** What one frame sets for all his models: the wind, and the sweep. */
function commonUniforms() {
  return {
    uTime: { value: 0 },
    uBreeze: { value: 0 },
    uGust: { value: 0 },
    uSweep: { value: -3 },
    uBand: { value: A.band },
    uMargin: { value: A.margin },
    uRagged: { value: A.ragged },
    uEdge: { value: SHADOW_VIOLET.clone().multiplyScalar(A.edgeGlow) },
  };
}
type CommonUniforms = ReturnType<typeof commonUniforms>;

interface FigureMaterials {
  body: THREE.ShaderMaterial;
  ink: THREE.ShaderMaterial;
}

/** Which side of the sweep a model is kept on: +1 above it, -1 below, 0 neither (gone). */
type Keep = 1 | -1 | 0;

/** The cel material and the ink line for one of his models, kept on one side of the sweep. */
function figureMaterials(common: CommonUniforms, keep: Keep): FigureMaterials {
  const own = { uToRoot: { value: new THREE.Matrix4() }, uToMesh: { value: new THREE.Matrix3() }, uKeep: { value: keep } };
  return {
    body: new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      vertexColors: true,
      uniforms: { ...celUniforms(C, KAMISH_RED), ...common, ...own },
      fog: false,
    }),
    ink: new THREE.ShaderMaterial({
      vertexShader: OUTLINE_VERT,
      fragmentShader: OUTLINE_FRAG,
      vertexColors: true,
      uniforms: { ...common, ...own, uThickness: { value: 0 }, uColor: { value: new THREE.Color(C.outlineColor) } },
      side: THREE.BackSide,
      fog: false,
    }),
  };
}

function setKeep(materials: FigureMaterials, keep: Keep) {
  materials.body.uniforms.uKeep.value = keep;
  materials.ink.uniforms.uKeep.value = keep;
}

/**
 * Dresses a loaded body in the cel material (its own texture, if it has one) and draws it a second
 * time, on the same skeleton if any, as the ink line. Returns the undoing.
 */
function dress(body: THREE.Mesh, materials: FigureMaterials, space: FigureSpace): () => void {
  const loaded = body.material;
  materials.body.uniforms.uMap.value = (loaded as THREE.MeshStandardMaterial).map ?? null;
  (materials.body.uniforms.uToRoot.value as THREE.Matrix4).copy(space.toRoot);
  (materials.body.uniforms.uToMesh.value as THREE.Matrix3).copy(space.toMesh);
  body.material = materials.body;
  body.frustumCulled = false; // its bounds are the rest pose's, and the wind moves it
  body.renderOrder = 2;
  let ink: THREE.Mesh | null = null;
  if (C.outline > 0 && body.parent) {
    const skinned = body as THREE.SkinnedMesh;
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
    ink?.removeFromParent();
  };
}

/** One of his other poses, in the same place: shown by the sweep (its materials are kept below it). */
function Figure({ url, materials, ready }: { url: string; materials: FigureMaterials; ready: MutableRefObject<boolean> }) {
  const { scene } = useGLTF(url, false, true);
  const body = useMemo(() => findBody(scene), [scene]);
  const space = useMemo(() => figureSpace(scene, body), [scene, body]);
  useLayoutEffect(() => {
    if (!body) return;
    const undress = dress(body, materials, space);
    ready.current = true;
    return () => {
      ready.current = false;
      undress();
    };
  }, [body, materials, space, ready]);
  if (!body) return null;
  return <primitive object={scene} />;
}

/** Where the phone's screen lies in his space (HERO.character.system.screen), as a quad's placement. */
function screenPlacement() {
  const right = new THREE.Vector3(...S.screen.right).normalize();
  const up = new THREE.Vector3(...S.screen.up).normalize();
  const normal = new THREE.Vector3().crossVectors(right, up).normalize();
  up.crossVectors(normal, right).normalize();
  const quaternion = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, normal));
  const position = new THREE.Vector3(...S.screen.center).addScaledVector(normal, S.screen.lift);
  const inset = 1 - 2 * S.screen.inset;
  const scale = new THREE.Vector3(S.screen.width * inset, S.screen.height * inset, 1);
  const toRoot = new THREE.Matrix4().compose(position, quaternion, scale);
  // Its top, in metres from his feet: the screen comes on once the sweep has passed it.
  const top = position.y + (up.y * scale.y) / 2;
  return { position, quaternion, scale, toRoot, top };
}

const _yaw = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const Y_AXIS = new THREE.Vector3(0, 1, 0);

interface CharacterProps {
  director: Director;
  /** Going true plays the ARISE gesture once, then he returns to idle. */
  summoned: boolean;
  /** He has been clicked after ARISE: the sweep changes him into the System pose, once that model is in. */
  system?: boolean;
  /** Called once the System's window is fully drawn on his phone. */
  onSystemOpened?: () => void;
  stage: StageRef;
  baseCamera: THREE.PerspectiveCamera;
  reducedMotion: boolean;
  onFirstFrame?: () => void;
}

/**
 * The character, standing in the 3D scene exactly where his DOM image sits (the image stays in the
 * page for layout and accessibility, hidden once this renders). Living in the scene lets the dragon
 * land *behind* him and the dust roll *in front of* him. He faces the camera and turns a little
 * toward the pointer, and the wind is in his coat and hair. If the model has a skeleton, it plays
 * the model's own clips: `idle` in a loop, and `arise` once per summon. The current model is a still
 * figure, and his poses are other models: at the summon, a sweep of shadow passes up him and behind
 * it he is in the ARISE pose, which he keeps, his army raised; clicked then, the sweep passes again
 * and he holds his phone out, the System's status window lit on it, from then on.
 */
export function Character({
  director,
  summoned,
  system = false,
  onSystemOpened,
  stage,
  baseCamera,
  reducedMotion,
  onFirstFrame,
}: CharacterProps) {
  const group = useRef<THREE.Group>(null);
  const ariseGroup = useRef<THREE.Group>(null);
  const systemGroup = useRef<THREE.Group>(null);
  const notified = useRef(false);
  const [drawn, setDrawn] = useState(false);
  const yaw = useRef(0);
  const frame = useMemo(() => createPosterFrame(), []);
  const { scene, animations } = useGLTF(CHARACTER_MODEL_URL, false, true);
  const body = useMemo(() => findBody(scene), [scene]);
  const space = useMemo(() => figureSpace(scene, body), [scene, body]);
  const skeleton = body && (body as THREE.SkinnedMesh).isSkinnedMesh ? (body as THREE.SkinnedMesh).skeleton : null;
  // Whether each pose's model is in and dressed, and where his eyes are (which pose's).
  const ariseReady = useRef(false);
  const systemReady = useRef(false);
  const eyeMix = useRef<EyeMix>({ arise: 0, system: 0 });
  // When the phone's screen came on (scene time), and whether its window has been reported drawn.
  const screenOnAt = useRef<number | null>(null);
  const opened = useRef(false);
  const onSystemOpenedRef = useRef(onSystemOpened);
  onSystemOpenedRef.current = onSystemOpened;

  const common = useMemo(() => commonUniforms(), []);
  const materials = useMemo(() => figureMaterials(common, 1), [common]);
  const ariseMaterials = useMemo(() => figureMaterials(common, -1), [common]);
  const systemMaterials = useMemo(() => figureMaterials(common, -1), [common]);
  const screen = useMemo(() => createSystemScreen(undefined, characterImage), []);
  const placement = useMemo(() => screenPlacement(), []);
  const screenMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SCREEN_VERT,
        fragmentShader: SCREEN_FRAG,
        uniforms: {
          ...common,
          uKeep: { value: -1 },
          uToRoot: { value: placement.toRoot },
          uMap: { value: screen.texture },
          uOn: { value: 0 },
          uGlow: { value: S.screen.glow },
        },
        fog: false,
      }),
    [common, placement, screen]
  );
  useEffect(
    () => () => {
      for (const m of [materials, ariseMaterials, systemMaterials]) {
        m.body.dispose();
        m.ink.dispose();
      }
      screenMaterial.dispose();
      screen.dispose();
    },
    [materials, ariseMaterials, systemMaterials, screenMaterial, screen]
  );

  useLayoutEffect(() => {
    if (!body) return;
    return dress(body, materials, space);
  }, [body, materials, space]);

  // The eyes ride on the head bone, if there is one: an anchor there whose axes are the model's own
  // at rest, so what hangs from it is placed in metres from between his feet, like everything else.
  // Without a skeleton they hang from the model itself.
  const headAnchor = useMemo(() => new THREE.Group(), []);
  useLayoutEffect(() => {
    if (!body) return;
    const head = skeleton?.getBoneByName('head');
    const parent = head ?? scene;
    scene.updateMatrixWorld(true);
    parent.add(headAnchor);
    _m.copy(scene.matrixWorld).invert().multiply(parent.matrixWorld).invert();
    _m.decompose(headAnchor.position, headAnchor.quaternion, headAnchor.scale);
    return () => {
      parent.remove(headAnchor);
    };
  }, [body, skeleton, scene, headAnchor]);

  const mixer = useMemo(() => new THREE.AnimationMixer(scene), [scene]);
  const clips = useMemo(() => {
    const action = (name: string) => {
      const clip = THREE.AnimationClip.findByName(animations, name);
      return clip ? mixer.clipAction(clip) : null;
    };
    const arise = action('arise');
    if (arise) {
      arise.setLoop(THREE.LoopOnce, 1);
      arise.clampWhenFinished = true; // it ends in the rest pose and holds it while idle fades back in
    }
    return { idle: action('idle'), arise };
  }, [mixer, animations]);

  // Idle from the start; when ARISE has played through, blend back to it.
  useEffect(() => {
    const { idle, arise } = clips;
    if (reducedMotion || !idle) return;
    idle.reset().play();
    const onFinished = (e: { action: THREE.AnimationAction }) => {
      if (e.action !== arise) return;
      idle.enabled = true;
      arise.crossFadeTo(idle, C.ariseBlendOut, false);
    };
    mixer.addEventListener('finished', onFinished);
    return () => {
      mixer.removeEventListener('finished', onFinished);
      mixer.stopAllAction();
    };
  }, [mixer, clips, reducedMotion]);

  // The summon: the gesture starts with the shout's audio. The word comes 1 s in (ARISE_AUDIO_TIMESTAMP_S
  // in HeroSection): the clip's hand opens then (ARISE_APEX in jinwoo_rig.py), the sweep ends then (ARISE_POSE).
  useEffect(() => {
    if (!summoned) return;
    const { idle, arise } = clips;
    if (reducedMotion || !arise) return;
    arise.reset().play();
    if (idle) idle.crossFadeTo(arise, C.ariseBlendIn, false);
  }, [summoned, clips, reducedMotion, director]);

  useFrame((_, rawDelta) => {
    const g = group.current;
    const s: Stage | null = stage.current;
    if (!g || !s || !body) return;
    const F = C.frame;
    const H = space.height;

    // The poster's window (C.frame, in the model's own plane) on the DOM image's box, facing the camera.
    fitPosterFrame(s, baseCamera, frame);
    const scale = frame.scale;
    const cx = (s.character.left + s.character.right) / 2;

    // Turned a little toward the pointer.
    const dt = Math.min(rawDelta, 1 / 20);
    if (!reducedMotion) mixer.update(Math.min(rawDelta, 0.25)); // real time, to stay with the audio
    const follow = THREE.MathUtils.clamp(director.pointer.x - cx, -1, 1) * THREE.MathUtils.degToRad(C.followDeg);
    const sway = Math.sin(director.time * 0.45) * THREE.MathUtils.degToRad(C.swayDeg);
    yaw.current = THREE.MathUtils.damp(yaw.current, reducedMotion ? 0 : follow + sway, 2.5, dt);
    g.quaternion.copy(frame.quaternion).multiply(_yaw.setFromAxisAngle(Y_AXIS, yaw.current));
    g.scale.setScalar(scale);
    g.position.copy(frame.origin);
    g.visible = true;

    // ARISE: the clip if the model has one; else the sweep into the pose, once that model is in,
    // which he keeps. Then the System: clicked, once its model is in, the sweep passes again, from
    // the ARISE pose (now kept above it) into him holding his phone out.
    const since = director.summonAt === null ? -1 : director.time - director.summonAt;
    let flare = 0;
    let sweep = -3; // metres from his feet: far below him, doing nothing
    let arisePosed = false;
    let systemPosed = false;
    let leaving = false; // the ARISE pose is the one being left: the standing model is gone, the ARISE one kept above the sweep
    let ariseEyes = 0;
    let systemEyes = 0;
    const eyeY = C.eyes.left[1];
    const eyesAt = (y: number) => smoothstep(eyeY - A.band * 0.5, eyeY + A.band * 0.5, y);
    const { arise } = clips;
    if (arise) {
      if (arise.isRunning()) flare = smoothstep(0.55, 1.0, arise.time) * (1 - smoothstep(2.7, 3.6, arise.time));
    } else if (since >= 0) {
      const p = arisePose(since);
      flare = p.flare;
      if (ariseReady.current) {
        if (reducedMotion) {
          // No sweep: he is in the pose from the word.
          arisePosed = since >= ARISE_POSE.up[1];
          sweep = arisePosed ? H * 1.2 : -3;
        } else {
          arisePosed = p.posed;
          sweep = arisePosed ? p.sweep * H : -3;
        }
        ariseEyes = eyesAt(sweep);
      }
      if (system && director.systemAt === null && systemReady.current && arisePosed && since >= ARISE_POSE.up[1]) {
        director.systemAt = director.time;
      }
      const sys = director.systemAt === null ? -1 : director.time - director.systemAt;
      if (sys >= 0) {
        ariseEyes = 1;
        const q = systemPose(sys);
        if (reducedMotion) {
          systemPosed = sys >= SYSTEM_POSE.up[1];
          leaving = systemPosed;
          if (systemPosed) sweep = H * 1.2;
          systemEyes = systemPosed ? 1 : 0;
        } else {
          leaving = true;
          systemPosed = q.posed;
          sweep = systemPosed ? q.sweep * H : -3;
          systemEyes = eyesAt(sweep);
        }
      }
    }
    director.arise = flare;
    common.uSweep.value = sweep;
    // The standing model stays mounted even once gone (his eyes hang from it).
    setKeep(materials, leaving ? 0 : 1);
    setKeep(ariseMaterials, leaving ? 1 : -1);
    if (ariseGroup.current) ariseGroup.current.visible = arisePosed && !(systemPosed && sweep >= H * 1.2);
    if (systemGroup.current) systemGroup.current.visible = systemPosed;
    eyeMix.current.arise = ariseEyes;
    eyeMix.current.system = systemEyes;

    // The phone's screen: on once the sweep has passed it, its window materialising from then.
    const on = systemPosed ? smoothstep(placement.top - 0.06, placement.top + 0.06, sweep) : 0;
    screenMaterial.uniforms.uOn.value = on;
    if (on > 0.5 && screenOnAt.current === null) screenOnAt.current = director.time;
    if (screenOnAt.current !== null) {
      const t = reducedMotion ? SCREEN_ANIM.done : director.time - screenOnAt.current;
      screen.draw(t);
      if (t >= SCREEN_ANIM.done && !opened.current) {
        opened.current = true;
        onSystemOpenedRef.current?.();
      }
    }

    // The wind: a breeze, the dragon's gusts, and the power he gathers (the charge, ARISE).
    common.uTime.value = director.time;
    common.uBreeze.value = reducedMotion ? 0 : W.breeze;
    common.uGust.value = reducedMotion ? 0 : W.gust * Math.min(1.5, director.gust + 0.5 * director.charge + 0.8 * flare);

    for (const m of [materials, ariseMaterials, systemMaterials]) {
      m.body.uniforms.uFlash.value = director.flash;
      (m.body.uniforms.uRimColor.value as THREE.Color).copy(KAMISH_RED).lerp(SHADOW_BLUE, director.shadow);
      m.ink.uniforms.uThickness.value = C.outline * (F.top - F.bottom) * scale;
    }

    if (!notified.current) {
      notified.current = true;
      // Hand over from the DOM image after this frame has been drawn.
      requestAnimationFrame(() => {
        onFirstFrame?.();
        setDrawn(true);
      });
    }
  });

  if (!body) return null;
  const poses = drawn && !clips.arise;
  return (
    <group ref={group} visible={false}>
      <primitive object={scene} />
      {/* The poses come in once he is drawn, so they never hold him up; without them the eyes still flare. */}
      <group ref={ariseGroup} visible={false}>
        {poses && (
          <ErrorBoundary fallback={null}>
            <Suspense fallback={null}>
              <Figure url={ARISE_MODEL_URL} materials={ariseMaterials} ready={ariseReady} />
            </Suspense>
          </ErrorBoundary>
        )}
      </group>
      {/* His phone is fetched at the summon, so it is in by the time he is clicked. */}
      <group ref={systemGroup} visible={false}>
        {poses && summoned && (
          <ErrorBoundary fallback={null}>
            <Suspense fallback={null}>
              <Figure url={SYSTEM_MODEL_URL} materials={systemMaterials} ready={systemReady} />
            </Suspense>
          </ErrorBoundary>
        )}
        <mesh
          position={placement.position}
          quaternion={placement.quaternion}
          scale={placement.scale}
          material={screenMaterial}
          renderOrder={2}
          frustumCulled={false}
        >
          <planeGeometry args={[1, 1]} />
        </mesh>
      </group>
      <SweepMotes director={director} sweep={common.uSweep} band={A.band} halfWidth={0.42} height={space.height} reducedMotion={reducedMotion} />
      {createPortal(<EyeFlame director={director} reducedMotion={reducedMotion} eyeMix={eyeMix} />, headAnchor)}
    </group>
  );
}
