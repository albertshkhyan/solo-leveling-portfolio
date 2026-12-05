import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject, type RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { HERO } from './hero';
import { SHADOW_BLUE, SHADOW_VIOLET, type Director } from './director';
import { IGRIS_RISE, IGRIS_STAND, guardianIdle, igrisRise, igrisStand, smoothstep } from './choreography';
import { CEL_GLSL, celUniforms, createPosterFrame, figureSpace, findBody, fitPosterFrame, type FigureSpace } from './cel';
import { SWEEP_GLSL, UV_VERT, WIND_GLSL } from './glsl';
import { Wisps, auraMaterial, contactMaterial, type WispEmitter } from './ShadowAura';
import { ErrorBoundary } from '../ErrorBoundary';
import type { StageRef } from './Ground';
import type { StageLayout } from './layout';

/**
 * Igris: two still figures (no skeleton) built from one Meshy AI generation, each with a base colour
 * texture, its creases inked in the vertex colours and the wind's weights in their alpha:
 * public/models/igris.glb standing (scripts/blender/igris.py, wind by igris_kneel.py `stand`) and
 * public/models/igris-kneel.glb kneeling (igris_kneel.py `kneel`: the standing model rigged and
 * posed). After replacing a model, bump its `?v=` here.
 */
export const IGRIS_MODEL_URL = `${import.meta.env.BASE_URL}models/igris.glb?v=2`;
export const IGRIS_KNEEL_MODEL_URL = `${import.meta.env.BASE_URL}models/igris-kneel.glb?v=3`;

const I = HERO.igris;
const CHARGE = HERO.charge;
const K = I.kneel;
const AURA = I.aura;
const IDLE = I.idle;
const REACT = I.react;
const WISP = I.wisps;
const CONTACT = I.contact;
const W = I.wind;
const EYE_COLOR = new THREE.Color(I.eyes.color);
const POOL_COLOR = new THREE.Color(I.pool.color);

/** The body of his standing model, in metres from between his feet, for the click target over him (not the sword or the cape). */
const HIT_BOX = { x: [-0.42, 0.42] as const, y: [0, 2.3] as const, z: [-0.25, 0.3] as const };

/**
 * His body, blown by the wind (WIND_GLSL) and sunk `uSinkLocal` into the ground (in the mesh's own
 * space) as he rises. `vRoot` is where each point is in metres from between his feet.
 */
const VERT = /* glsl */ `
${WIND_GLSL}
uniform vec3 uSinkLocal;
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
  vec3 p = windDisplace(position, wind) - uSinkLocal;
  vRoot = (uToRoot * vec4(p, 1.0)).xyz;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

/**
 * Cel shaded (CEL_GLSL), in a shadow's colours. Nothing below the ground is drawn. While he rises,
 * the band just above the pool is swallowed in shadow, with a line of light at its surface; when he
 * stands, the sweep (SWEEP_GLSL) changes the kneeling model into the standing one.
 */
const FRAG = /* glsl */ `
${CEL_GLSL}
${SWEEP_GLSL}
uniform float uSwallow;
uniform float uSwallowBand;
uniform vec3 uSwallowEdge;
varying vec3 vColor;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  if (vRoot.y < -0.004) discard;
  float y = sweepHeight();
  if (!sweepKeeps(y)) discard;
  vec3 base = texture2D(uMap, vUv).rgb * vColor;
  vec3 col = sweepShade(celShade(base, normalize(vNormal), normalize(vView)), y);
  col *= 1.0 - (1.0 - smoothstep(0.0, uSwallowBand, vRoot.y)) * uSwallow;
  col += uSwallowEdge * (1.0 - smoothstep(0.0, 0.06, vRoot.y)) * uSwallow;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

/** The ink line: the body again, pushed out along its normals, back faces only (blown and sunk with him). */
const OUTLINE_VERT = /* glsl */ `
${WIND_GLSL}
uniform vec3 uSinkLocal;
uniform float uThickness;
varying vec3 vRoot;
void main() {
  #ifdef USE_COLOR_ALPHA
  float wind = color.a;
  #else
  float wind = 0.0;
  #endif
  vec3 p = windDisplace(position, wind) - uSinkLocal;
  vRoot = (uToRoot * vec4(p, 1.0)).xyz;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  mv.xyz += normalize(normalMatrix * normal) * uThickness;
  gl_Position = projectionMatrix * mv;
}`;

const OUTLINE_FRAG = /* glsl */ `
${SWEEP_GLSL}
uniform vec3 uColor;
void main() {
  if (vRoot.y < -0.004) discard;
  if (!sweepKeeps(sweepHeight())) discard;
  gl_FragColor = vec4(uColor, 1.0);
  #include <colorspace_fragment>
}`;

/** The pool on the ground: a dark core (it darkens what is under it) and a glowing rim (added). */
const POOL_FRAG = /* glsl */ `
uniform vec3 uRim;
uniform float uStrength;
varying vec2 vUv;
void main() {
  float r = length(vUv - 0.5) * 2.0;
  float core = 1.0 - smoothstep(0.45, 1.0, r);
  float ring = smoothstep(0.6, 0.85, r) * (1.0 - smoothstep(0.85, 1.0, r));
  gl_FragColor = vec4(uRim * ring * uStrength, core * 0.92 * uStrength);
}`;

/**
 * Puffs or sparks rising out of the pool. Each is born at `aLife.x` (seconds into the summon) at a
 * spot on the pool (`aSpot`, metres), rises at `aLife.z` m/s, slowed by drag and lifted, wavers,
 * and fades over `aLife.y` seconds. Sized in metres.
 */
const RISE_VERT = /* glsl */ `
attribute vec4 aLife;
attribute vec2 aSpot;
uniform float uTime;
uniform float uSize;
uniform float uGrow;
uniform float uScale;
uniform float uProj;
uniform float uDrag;
uniform float uLift;
uniform float uFadeIn;
varying float vLife;
void main() {
  float age = uTime - aLife.x;
  float k = age / aLife.y;
  float seed = aLife.w;
  vLife = (age < 0.0 || k > 1.0) ? 0.0 : pow(1.0 - k, 1.3) * smoothstep(0.0, uFadeIn, age);
  age = max(age, 0.0);
  vec3 p = vec3(aSpot.x, 0.04, aSpot.y);
  p.y += aLife.z * (1.0 - exp(-uDrag * age)) / uDrag + 0.5 * uLift * age * age;
  p.x += (sin(age * 1.7 + seed * 20.0) * 0.6 + sin(age * 3.1 + seed * 7.0) * 0.3) * 0.25 * age;
  p.z += cos(age * 1.3 + seed * 13.0) * 0.2 * age;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = vLife > 0.0 ? uSize * (0.6 + seed * 0.8) * (1.0 + uGrow * k) * uScale * uProj / -mv.z : 0.0;
}`;

const SMOKE_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying float vLife;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  gl_FragColor = vec4(uColor, (1.0 - smoothstep(0.25, 1.0, d)) * vLife * uOpacity);
}`;

const MOTE_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying float vLife;
void main() {
  float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5));
  gl_FragColor = vec4(uColor * (1.5 + a), a * a * vLife * uOpacity);
}`;

/** A glow facing the camera: `position` is its corner, in metres. */
const EYE_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv * 2.0 - 1.0;
  vec4 c = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  c.xy += position.xy * vec2(length(modelViewMatrix[0].xyz), length(modelViewMatrix[1].xyz));
  gl_Position = projectionMatrix * c;
}`;

const EYE_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uIntensity;
varying vec2 vUv;
void main() {
  float r2 = dot(vUv, vUv);
  vec3 col = mix(uColor, vec3(1.0), 0.6) * exp(-r2 * 20.0) * 2.6 + uColor * exp(-r2 * 3.5) * 0.35;
  gl_FragColor = vec4(col * uIntensity, 1.0);
}`;

/** A small seeded random generator, so the smoke rises the same way every time. */
function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Particles born between `born` (seconds) on the pool (within `spread` of its radius). */
function risingGeometry(count: number, born: readonly [number, number], life: [number, number], speed: [number, number], spread: number, seed: number) {
  const rnd = random(seed);
  const lerp = (a: number, b: number) => a + (b - a) * rnd();
  const aLife = new Float32Array(count * 4);
  const aSpot = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const ang = rnd() * Math.PI * 2;
    const rad = Math.sqrt(rnd()) * I.pool.radius * spread;
    aSpot[i * 2] = Math.cos(ang) * rad;
    aSpot[i * 2 + 1] = Math.sin(ang) * rad * 0.8;
    aLife.set([lerp(...born), lerp(...life), lerp(...speed), rnd()], i * 4);
  }
  const geo = new THREE.BufferGeometry();
  // Positions are made in the shader: this only gives each point an index and the bounds a size.
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('aLife', new THREE.BufferAttribute(aLife, 4));
  geo.setAttribute('aSpot', new THREE.BufferAttribute(aSpot, 2));
  return geo;
}

function risingMaterial(fragmentShader: string, color: THREE.Color, size: number, grow: number, drag: number, lift: number, fadeIn: number, additive: boolean) {
  return new THREE.ShaderMaterial({
    vertexShader: RISE_VERT,
    fragmentShader,
    uniforms: {
      uTime: { value: -10 },
      uSize: { value: size },
      uGrow: { value: grow },
      uScale: { value: 1 },
      uProj: { value: 800 },
      uDrag: { value: drag },
      uLift: { value: lift },
      uFadeIn: { value: fadeIn },
      uColor: { value: color.clone() },
      uOpacity: { value: 1 },
    },
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    fog: false,
  });
}

/** What one frame sets for both his models: the wind, the shadow of the rise, the sweep of the stand, the lightning. */
function commonUniforms() {
  return {
    uTime: { value: 0 },
    uBreeze: { value: 0 },
    uGust: { value: 0 },
    uSweep: { value: -3 },
    uBand: { value: K.band },
    uMargin: { value: K.margin },
    uRagged: { value: K.ragged },
    uEdge: { value: SHADOW_VIOLET.clone().multiplyScalar(K.edgeGlow) },
    uSwallow: { value: 1 },
    uSwallowBand: { value: I.band },
    uSwallowEdge: { value: SHADOW_VIOLET.clone().multiplyScalar(I.edgeGlow) },
    uFlash: { value: 0 },
  };
}
type CommonUniforms = ReturnType<typeof commonUniforms>;

/** Which side of the sweep a model is kept on: +1 above it, -1 below, 0 neither (gone). */
type Keep = 1 | -1 | 0;

/** The cel material, the ink line and the aura for one of his models, and what is its own. */
interface FigureMaterials {
  body: THREE.ShaderMaterial;
  ink: THREE.ShaderMaterial;
  aura: THREE.ShaderMaterial;
  own: { uToRoot: { value: THREE.Matrix4 }; uToMesh: { value: THREE.Matrix3 }; uSinkLocal: { value: THREE.Vector3 }; uKeep: { value: number } };
  /** The mesh's own units in a metre, for the aura's shell. */
  meshPerMetre: number;
  space: FigureSpace | null;
}

function figureMaterials(common: CommonUniforms, keep: Keep): FigureMaterials {
  const own = {
    uToRoot: { value: new THREE.Matrix4() },
    uToMesh: { value: new THREE.Matrix3() },
    uSinkLocal: { value: new THREE.Vector3() },
    uKeep: { value: keep as number },
  };
  return {
    body: new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      vertexColors: true,
      uniforms: { ...celUniforms(I, SHADOW_BLUE), ...common, ...own },
      fog: false,
    }),
    ink: new THREE.ShaderMaterial({
      vertexShader: OUTLINE_VERT,
      fragmentShader: OUTLINE_FRAG,
      vertexColors: true,
      uniforms: { ...common, ...own, uThickness: { value: 0 }, uColor: { value: new THREE.Color(I.outlineColor) } },
      side: THREE.BackSide,
      fog: false,
    }),
    aura: auraMaterial(common, own, AURA, 2.3),
    own,
    meshPerMetre: 1,
    space: null,
  };
}

function setKeep(m: FigureMaterials, keep: Keep) {
  m.own.uKeep.value = keep;
}

function disposeMaterials(m: FigureMaterials) {
  m.body.dispose();
  m.ink.dispose();
  m.aura.dispose();
}

/**
 * Dresses a loaded body in the cel material (its own texture), and draws it twice more: as the ink
 * line and as the aura's shell. Marks it as his, for the click over him. Returns the undoing.
 */
function dress(body: THREE.Mesh, m: FigureMaterials, space: FigureSpace): () => void {
  const loaded = body.material;
  m.body.uniforms.uMap.value = (loaded as THREE.MeshStandardMaterial).map ?? null;
  m.own.uToRoot.value.copy(space.toRoot);
  m.own.uToMesh.value.copy(space.toMesh);
  m.meshPerMetre = new THREE.Vector3(1, 0, 0).applyMatrix3(space.toMesh).length();
  m.aura.uniforms.uHeight.value = space.height;
  m.space = space;
  body.material = m.body;
  body.frustumCulled = false; // it is moved in the shader
  body.renderOrder = 2;
  body.userData.actor = 'igris';
  const twins: THREE.Mesh[] = [];
  if (body.parent) {
    const twin = (material: THREE.Material, renderOrder: number) => {
      const t = new THREE.Mesh(body.geometry, material);
      t.position.copy(body.position);
      t.quaternion.copy(body.quaternion);
      t.scale.copy(body.scale);
      t.frustumCulled = false;
      t.renderOrder = renderOrder;
      body.parent!.add(t);
      twins.push(t);
    };
    if (I.outline > 0) twin(m.ink, 2);
    twin(m.aura, 3);
  }
  return () => {
    body.material = loaded;
    delete body.userData.actor;
    for (const t of twins) t.removeFromParent();
  };
}

/** His kneeling model, dressed once it is in. */
function Figure({ url, materials, ready, onDressed }: { url: string; materials: FigureMaterials; ready: MutableRefObject<boolean>; onDressed: () => void }) {
  const { scene } = useGLTF(url, false, true);
  const body = useMemo(() => findBody(scene), [scene]);
  const space = useMemo(() => figureSpace(scene, body), [scene, body]);
  useLayoutEffect(() => {
    if (!body) return;
    const undress = dress(body, materials, space);
    ready.current = true;
    onDressed();
    return () => {
      ready.current = false;
      undress();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [body, materials, space, ready]);
  if (!body) return null;
  return <primitive object={scene} />;
}

/** Rendered in place of a model that failed to load: says so. */
function Failed({ onFail }: { onFail: () => void }) {
  useEffect(onFail, [onFail]);
  return null;
}

const _target = new THREE.Vector3();
const _normal = new THREE.Vector3();
const _toCamera = new THREE.Vector3();
const _sink = new THREE.Vector3();
const _yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(I.place.yawDeg));
const _probe = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _corner = new THREE.Vector3();

/** The click target over him, on the page (CSS px from the canvas's top left), or hidden. */
interface TargetBox {
  left: number;
  top: number;
  width: number;
  height: number;
  shown: boolean;
}

interface IgrisProps {
  director: Director;
  stage: StageRef;
  /** Where the text column is: he never stands over it. */
  layout: MutableRefObject<StageLayout | null>;
  baseCamera: THREE.PerspectiveCamera;
  reducedMotion: boolean;
  /** Full effects, or the lighter aura and fewer wisps (phones, or a frame rate that fell). */
  highQuality?: boolean;
  /** An element on the page to lay over him once he stands (the click that opens his status): its box is written here. */
  target?: RefObject<HTMLElement>;
  /** Called once he has stood up (the sweep is done) and can be clicked. */
  onStood?: () => void;
  /** Hidden while the summon video plays him: not to be picked then. */
  actorsHidden?: boolean;
}

/** His place in the shadow army (army/summons.ts): the Backend & APIs card. */
const ARMY_SLOT = 3;

/**
 * Igris, who rises out of a pool of shadow at ARISE, kneeling, one fist on his raised knee, his
 * sword's point on the ground, and kneels behind the character, on the camera's side of him, until
 * his master calls up the System: then he stirs, a sweep of shadow passes up him and behind it he
 * is standing, and he stands guard from then on, breathing, swaying a little, turning toward the
 * pointer, his eyes answering the lightning, in an aura of shadow flame (ShadowAura.tsx).
 *
 * He is placed where the summon video leaves him (HERO.igris.place: his feet in the character's
 * plane), then pushed back along the camera's ray to his own depth and scaled to match, so the
 * character hides his sword and cape. Where that would put him over the text column (narrower
 * screens, where the video is not played), he moves in behind the character instead. On phones he
 * stands in the army's row behind the character (army/carousel.ts; ShadowArmy places him there,
 * director.igrisCarousel), and rises standing. He is not drawn until summoned (director.igrisAt);
 * before that, only his pool shows, dimly, while Summon is charged (director.charge).
 *
 * His poses are two models (no skeleton; see IGRIS_MODEL_URL). If the kneeling one is not in by
 * the time the rise starts (or failed to load), he rises standing instead, and the stand is skipped.
 */
export function Igris({ director, stage, layout, baseCamera, reducedMotion, highQuality = true, target, onStood, actorsHidden = false }: IgrisProps) {
  const root = useRef<THREE.Group>(null);
  const figure = useRef<THREE.Group>(null);
  const kneelGroup = useRef<THREE.Group>(null);
  const standGroup = useRef<THREE.Group>(null);
  const eyes = useRef<(THREE.Mesh | null)[]>([null, null, null, null]);
  const poolMesh = useRef<THREE.Mesh>(null);
  const contactMesh = useRef<THREE.Mesh>(null);
  const wisps = useRef<WispEmitter>(null);
  const frame = useMemo(() => createPosterFrame(), []);
  const { gl, camera, scene: world, size } = useThree();
  // Both models are fetched together, once he is mounted (after the character is drawn).
  useGLTF.preload(IGRIS_KNEEL_MODEL_URL, false, true);
  const { scene } = useGLTF(IGRIS_MODEL_URL, false, true);
  const body = useMemo(() => findBody(scene), [scene]);
  const space = useMemo(() => figureSpace(scene, body), [scene, body]);

  const common = useMemo(() => commonUniforms(), []);
  const stand = useMemo(() => figureMaterials(common, -1), [common]);
  const kneel = useMemo(() => figureMaterials(common, 1), [common]);
  const kneelReady = useRef(false);
  const [kneelFailed, setKneelFailed] = useState(false);
  // Which model he rose in, decided as the rise starts; and the one-offs of the stand.
  const riseWith = useRef<'kneel' | 'stand' | null>(null);
  const burstDone = useRef(false);
  const stoodTold = useRef(false);
  const yaw = useRef(0);
  const owed = useRef(0);
  const box = useRef<TargetBox>({ left: 0, top: 0, width: 0, height: 0, shown: false });
  const onStoodRef = useRef(onStood);
  onStoodRef.current = onStood;
  const actorsHiddenRef = useRef(actorsHidden);
  actorsHiddenRef.current = actorsHidden;
  // How far the pointer's highlight is on him (eased).
  const focus = useRef(0);

  const pool = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: UV_VERT,
        fragmentShader: POOL_FRAG,
        uniforms: { uRim: { value: POOL_COLOR.clone().multiplyScalar(I.pool.glow) }, uStrength: { value: 0 } },
        transparent: true,
        depthWrite: false,
        // The core darkens (its alpha), the rim adds light (its colour).
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        fog: false,
      }),
    []
  );
  const contact = useMemo(() => contactMaterial(SHADOW_VIOLET.clone().multiplyScalar(CONTACT.glow)), []);
  const planeGeometry = useMemo(() => new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), []);
  const smoke = useMemo(
    () => ({
      geometry: risingGeometry(I.smoke, IGRIS_RISE.smoke, [0.95, 1.35], [0.5, 1.1], 0.75, 11),
      material: risingMaterial(SMOKE_FRAG, new THREE.Color(0.02, 0.012, 0.05), 0.42, 0.8, 0.6, 0.5, 0.2, false),
    }),
    []
  );
  const motes = useMemo(
    () => ({
      geometry: risingGeometry(I.motes, IGRIS_RISE.motes, [0.6, 1.15], [0.8, 2.2], 0.9, 23),
      material: risingMaterial(MOTE_FRAG, SHADOW_BLUE, 0.03, 0, 0.5, 0.8, 0.1, true),
    }),
    []
  );
  const eye = useMemo(
    () => ({
      geometry: new THREE.PlaneGeometry(I.eyes.size, I.eyes.size),
      kneel: new THREE.ShaderMaterial({
        vertexShader: EYE_VERT,
        fragmentShader: EYE_FRAG,
        uniforms: { uColor: { value: EYE_COLOR.clone() }, uIntensity: { value: 0 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      }),
    }),
    []
  );
  const eyeStand = useMemo(() => eye.kneel.clone(), [eye]);
  useEffect(
    () => () => {
      disposeMaterials(stand);
      disposeMaterials(kneel);
      for (const m of [pool, contact, smoke.material, motes.material, eye.kneel, eyeStand]) m.dispose();
      for (const g of [planeGeometry, smoke.geometry, motes.geometry, eye.geometry]) g.dispose();
    },
    [stand, kneel, pool, contact, planeGeometry, smoke, motes, eye, eyeStand]
  );

  // The shaders are compiled as soon as a model is dressed, not on the frame he first shows.
  const precompile = () => {
    const g = root.current;
    if (!g || typeof gl.compileAsync !== 'function') return;
    gl.compileAsync(g, camera, world).catch(() => {});
  };

  useLayoutEffect(() => {
    if (!body) return;
    const undress = dress(body, stand, space);
    precompile();
    return undress;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [body, stand, space]);

  useFrame((_, rawDelta) => {
    const g = root.current;
    const f = figure.current;
    const s = stage.current;
    if (!g || !f) return;
    if (!s || !body) {
      g.visible = false;
      return;
    }
    const at = director.igrisAt;
    const charge = reducedMotion ? 0 : director.charge;
    const dt = Math.min(rawDelta, 1 / 20);
    const H = space.height;

    // He is placed even before he is summoned: his master's shadow reaches to where he will rise.
    // Where the summon video leaves him: his feet seen in the character's plane...
    const P = I.place;
    fitPosterFrame(s, baseCamera, frame);
    const ndcX = (x: number, y: number) =>
      _probe.set(x, y, 0).multiplyScalar(frame.scale).applyQuaternion(frame.quaternion).add(frame.origin).project(baseCamera).x;
    let x = P.x;
    // ...unless his right side (the screen's left) would then be over the text beside him, or (on
    // phones, where the text is above) off the screen.
    const text = layout.current?.text;
    const beside = text && text.right < (s.character.left + s.character.right) / 2;
    const limit = (beside ? text.right : -1) + I.textGap * 2;
    const edge = ndcX(x + space.left * P.scale, P.y + H * P.scale * 0.5);
    if (edge < limit) x += (limit - edge) / (ndcX(1, 0) - ndcX(0, 0));
    _target.set(x, P.y, 0).multiplyScalar(frame.scale).applyQuaternion(frame.quaternion).add(frame.origin);
    // ...pushed back along the camera's ray to his own depth, and grown to look the same size there.
    _normal.set(0, 0, 1).applyQuaternion(frame.quaternion);
    const near = _toCamera.copy(baseCamera.position).sub(frame.origin).dot(_normal);
    const k = (near + P.behind * frame.scale) / near;
    g.position.copy(baseCamera.position).lerp(_target, k);
    g.quaternion.copy(frame.quaternion).multiply(_yaw);
    const scale = frame.scale * P.scale * k;
    g.scale.setScalar(scale);
    // Phones: he stands in the army's row behind the character instead (army/carousel.ts), where ShadowArmy puts him.
    const inRow = director.igrisCarousel.on;
    if (inRow) director.igrisCarousel.matrix.decompose(g.position, g.quaternion, g.scale);
    director.igrisFeet.copy(g.position);
    // For the army (army/ShadowArmy.tsx): his circle, his label and what the pointer hits go by these.
    director.igrisFrame.compose(g.position, g.quaternion, g.scale);
    director.igrisPlaneX = x;
    director.igrisShown = false;
    g.visible = at !== null || charge > 0.001;
    if (!g.visible) {
      if (target?.current && box.current.shown) {
        box.current.shown = false;
        target.current.style.visibility = 'hidden';
      }
      return;
    }

    // The rise: in reduced motion he is simply there from ARISE on, without the pool or the smoke.
    // Not summoned yet (only the charge's pool shows): as before the rise, with the particles unborn.
    let t = at === null ? -10 : director.time - at;
    if (reducedMotion) t = t >= IGRIS_RISE.rise[0] ? Infinity : -1;
    // He rises kneeling if that model is in by then; else standing (and the stand below is skipped).
    // After the video (which showed him kneeling) he waits for that model instead, unless it failed.
    if (riseWith.current === null && t >= IGRIS_RISE.rise[0] - 0.05) {
      // In the row he rises standing: kneeling, the character would hide him.
      if (inRow) riseWith.current = 'stand';
      else if (kneelReady.current && !kneelFailed) riseWith.current = 'kneel';
      else if (kneelFailed || Number.isFinite(at)) riseWith.current = 'stand';
      else {
        g.visible = false;
        return;
      }
    }
    const kneeling = riseWith.current === 'kneel';
    const r = igrisRise(t);
    const riseHeight = kneeling && kneel.space ? kneel.space.height : H;
    const sink = r.sink * riseHeight * 1.03;
    for (const m of [stand, kneel]) m.own.uSinkLocal.value.copy(_sink.set(0, sink, 0).applyMatrix3(m.own.uToMesh.value));
    common.uSwallow.value = r.swallow;
    common.uFlash.value = director.flash;
    const risen = t >= IGRIS_RISE.rise[1] + IGRIS_RISE.settle;

    // The stand: from the System's call (director.systemAt), once he has risen, if he rose kneeling.
    let st = igrisStand(-1);
    let u = -1;
    let sweep = -3; // metres from his feet: far below him, doing nothing
    let standPosed = false;
    let done = false;
    if (kneeling && director.systemAt !== null && risen) {
      const standAt = Math.max(director.systemAt, at === null ? -Infinity : at + IGRIS_RISE.rise[1] + IGRIS_RISE.settle);
      u = director.time - standAt;
      if (u >= 0) {
        st = igrisStand(u);
        if (reducedMotion) {
          standPosed = u >= IGRIS_STAND.up[1];
          done = standPosed;
        } else {
          standPosed = st.posed;
          done = standPosed && st.progress >= 1;
          if (standPosed && !done) sweep = st.sweep * H;
        }
      }
    }
    common.uSweep.value = sweep;
    setKeep(kneel, 1);
    setKeep(stand, !kneeling || done ? 1 : -1);
    if (kneelGroup.current) kneelGroup.current.visible = kneeling && !done && r.sink < 1;
    if (standGroup.current) standGroup.current.visible = kneeling ? standPosed : r.sink < 1;
    // How far he is standing: the standing model's share of him (its shadow, its eyes, his idle).
    const standMix = !kneeling ? 1 : done ? 1 : standPosed ? st.progress : 0;
    const stood = !kneeling ? smoothstep(IGRIS_RISE.rise[1], IGRIS_RISE.rise[1] + IGRIS_RISE.settle, t) : done ? 1 : 0;
    if (stood >= 1 && !stoodTold.current) {
      stoodTold.current = true;
      onStoodRef.current?.();
    }
    director.igrisStand = standMix;
    director.igrisShown = !actorsHiddenRef.current && t >= IGRIS_RISE.rise[1];
    // Under the pointer (he is the army's Backend & APIs): his edge light and his aura brighten.
    focus.current = THREE.MathUtils.damp(focus.current, director.armyFocus === ARMY_SLOT ? 1 : 0, 10, dt);

    // The guardian's idle, once he stands: breath, sway, the pointer; the glance toward the phone.
    const idle = guardianIdle(director.time, IDLE.breathS);
    const life = reducedMotion ? 0 : stood;
    const follow = inRow ? 0 : THREE.MathUtils.clamp(director.pointer.x - ndcX(x, P.y + H * P.scale * 0.5), -1, 1) * THREE.MathUtils.degToRad(IDLE.followDeg);
    const attend = reducedMotion ? 0 : st.attend * THREE.MathUtils.degToRad(REACT.attendDeg);
    yaw.current = THREE.MathUtils.damp(yaw.current, life * (follow + idle.sway * THREE.MathUtils.degToRad(IDLE.swayDeg)) + attend, 2.5, dt);
    const breath = life * idle.breath;
    f.quaternion.setFromEuler(_euler.set(-breath * THREE.MathUtils.degToRad(IDLE.nodDeg), yaw.current, 0));
    f.scale.set(1 - breath * IDLE.breath * 0.3, 1 + breath * IDLE.breath, 1 - breath * IDLE.breath * 0.3);

    // The pool: the charge's glow hands over to the rise's as the summon starts.
    const pulse = 0.85 + 0.15 * Math.sin(director.time * 4);
    pool.uniforms.uStrength.value = Math.max(r.pool, charge * CHARGE.pool * pulse);
    const poolSize = Math.max(r.poolSize, charge * CHARGE.poolSize);
    poolMesh.current?.scale.set(I.pool.radius * poolSize, 1, I.pool.radius * poolSize);
    // His shadow on the ground takes over as the pool closes: wide while he kneels, under him standing.
    const [c0, c1] = IGRIS_RISE.poolClose;
    const grounded = reducedMotion ? (t >= IGRIS_RISE.rise[0] ? 1 : 0) : smoothstep(c0, c1, t);
    contact.uniforms.uOpacity.value = CONTACT.opacity * grounded;
    contact.uniforms.uTime.value = director.time;
    if (contactMesh.current) {
      const w = THREE.MathUtils.lerp(CONTACT.kneel[0], CONTACT.stand[0], standMix);
      const d = THREE.MathUtils.lerp(CONTACT.kneel[1], CONTACT.stand[1], standMix);
      contactMesh.current.scale.set(w / 2, 1, d / 2);
      contactMesh.current.position.set(THREE.MathUtils.lerp(0.25, 0.05, standMix), 0.006, THREE.MathUtils.lerp(0.08, 0, standMix));
      contactMesh.current.visible = grounded > 0.001;
    }

    const proj = gl.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(baseCamera.fov / 2)));
    for (const m of [smoke.material, motes.material]) {
      m.uniforms.uTime.value = Number.isFinite(t) ? t : 100;
      m.uniforms.uScale.value = scale;
      m.uniforms.uProj.value = proj;
    }

    // The wind in his plume and cape: the breeze, the dragon's gusts, and the power of the stand.
    common.uTime.value = reducedMotion ? 0 : director.time;
    common.uBreeze.value = reducedMotion ? 0 : W.breeze;
    common.uGust.value = reducedMotion ? 0 : W.gust * Math.min(1.5, director.gust + 0.5 * director.charge + 0.9 * st.surge);

    // The aura: faint while he is under, surging as he rises and as he stands, a shimmer at rest;
    // lightning brightens it. The shell reaches further out in a surge.
    const riseSurge = smoothstep(IGRIS_RISE.rise[0], IGRIS_RISE.rise[1], t) * (1 - smoothstep(IGRIS_RISE.rise[1] + IGRIS_RISE.settle, IGRIS_RISE.rise[1] + IGRIS_RISE.settle + 1.6, t));
    const surge = reducedMotion ? 0 : Math.max(st.surge, riseSurge);
    const auraOn = r.eyes * (0.35 + 0.65 * (1 - r.sink)) * (reducedMotion ? 0.6 : 1);
    const intensity = (AURA.intensity * (0.75 + 0.5 * idle.shimmer) + AURA.surge * surge) * (1 + 0.6 * director.flash + AURA.focus * focus.current) * auraOn;
    const shell = AURA.shell + (AURA.shellSurge - AURA.shell) * surge;
    for (const m of [stand, kneel]) {
      m.aura.uniforms.uIntensity.value = intensity;
      m.aura.uniforms.uShimmer.value = idle.shimmer;
      m.aura.uniforms.uDetail.value = highQuality ? 1 : 0;
      m.aura.uniforms.uShellLocal.value = shell * m.meshPerMetre;
      m.ink.uniforms.uThickness.value = I.outline * H * scale;
      m.body.uniforms.uRim.value = I.rim + I.focusRim * focus.current;
    }

    // Wisps of shadow: a burst at his feet as he comes up, and a trickle off him while he stands.
    if (!reducedMotion && wisps.current) {
      if (st.burst > 0 && !burstDone.current) {
        burstDone.current = true;
        wisps.current.emit(highQuality ? REACT.burst : REACT.burst >> 1, { x: [-0.6, 0.6], y: [0, 0.3], z: [-0.4, 0.4] }, 1.7);
      }
      owed.current += WISP.rate * (highQuality ? 1 : 0.5) * dt * life;
      const n = Math.floor(owed.current);
      if (n > 0) {
        owed.current -= n;
        wisps.current.emit(n, { x: [-0.45, 0.45], y: [0.15, H * 0.95], z: [-0.25, 0.25] });
      }
    }

    // His eyes: on as he finishes rising (a flash), flaring as he stirs for the stand and with the
    // lightning. The kneeling model's until the sweep passes them, the standing one's after.
    const stir = u >= 0 ? st.rouse * (1 - smoothstep(IGRIS_STAND.up[1], IGRIS_STAND.up[1] + 0.8, u)) : 0;
    const lightning = reducedMotion ? 0 : I.eyes.lightning * director.flash;
    const lit = r.eyes * I.eyes.intensity * (1 + I.eyes.flare * r.eyeFlare) * (1 + I.eyes.stir * stir + lightning);
    const hb = K.band * 0.5;
    const passed = (y: number) => (done ? 1 : standPosed ? smoothstep(y - hb, y + hb, sweep) : 0);
    const kneelEyes = kneeling && K.eyesLit ? 1 - passed(K.eyes.left[1]) : 0;
    const standEyes = kneeling ? passed(I.eyes.left[1]) : 1;
    eye.kneel.uniforms.uIntensity.value = lit * kneelEyes;
    eyeStand.uniforms.uIntensity.value = lit * standEyes;
    const places = [
      [K.eyes.left, kneelEyes],
      [K.eyes.right, kneelEyes],
      [I.eyes.left, standEyes],
      [I.eyes.right, standEyes],
    ] as const;
    places.forEach(([p, on], i) => {
      const mesh = eyes.current[i];
      if (!mesh) return;
      mesh.position.set(p[0], p[1] - sink, p[2]);
      mesh.visible = lit * on > 0.001 && p[1] - sink > 0;
    });

    // The click target over him, on the page: his body's box (not the sword or the cape), projected.
    const el = target?.current;
    if (el) {
      const b = box.current;
      const shown = stood >= 1;
      if (shown) {
        f.updateMatrixWorld(true);
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const cx of HIT_BOX.x)
          for (const cy of HIT_BOX.y)
            for (const cz of HIT_BOX.z) {
              _corner.set(cx, cy, cz).applyMatrix4(f.matrixWorld).project(camera);
              minX = Math.min(minX, _corner.x);
              maxX = Math.max(maxX, _corner.x);
              minY = Math.min(minY, _corner.y);
              maxY = Math.max(maxY, _corner.y);
            }
        const left = ((minX + 1) / 2) * size.width;
        const right = ((maxX + 1) / 2) * size.width;
        const top = ((1 - maxY) / 2) * size.height;
        const bottom = ((1 - minY) / 2) * size.height;
        const moved = Math.abs(left - b.left) > 1 || Math.abs(top - b.top) > 1 || Math.abs(right - left - b.width) > 1 || Math.abs(bottom - top - b.height) > 1;
        if (moved) {
          b.left = left;
          b.top = top;
          b.width = right - left;
          b.height = bottom - top;
          el.style.left = `${left.toFixed(1)}px`;
          el.style.top = `${top.toFixed(1)}px`;
          el.style.width = `${(right - left).toFixed(1)}px`;
          el.style.height = `${(bottom - top).toFixed(1)}px`;
        }
      }
      if (shown !== b.shown) {
        b.shown = shown;
        el.style.visibility = shown ? 'visible' : 'hidden';
      }
    }
  });

  if (!body) return null;
  const wispCapacity = highQuality ? 240 : 120;
  return (
    <group ref={root} visible={false}>
      <group ref={figure}>
        {/* The standing model: the one this component loads (his placement is measured on it). */}
        <group ref={standGroup} visible={false}>
          <primitive object={scene} />
        </group>
        {/* The kneeling model, in which he rises: fetched with the other; if it fails, he rises standing. */}
        <group ref={kneelGroup} visible={false}>
          {!kneelFailed && (
            <ErrorBoundary fallback={<Failed onFail={() => setKneelFailed(true)} />}>
              <Suspense fallback={null}>
                <Figure url={IGRIS_KNEEL_MODEL_URL} materials={kneel} ready={kneelReady} onDressed={precompile} />
              </Suspense>
            </ErrorBoundary>
          )}
        </group>
        {[0, 1, 2, 3].map((i) => (
          <mesh
            key={i}
            ref={(m) => {
              eyes.current[i] = m;
            }}
            geometry={eye.geometry}
            material={i < 2 ? eye.kneel : eyeStand}
            renderOrder={4}
            visible={false}
          />
        ))}
      </group>
      <mesh ref={contactMesh} geometry={planeGeometry} material={contact} position={[0, 0.006, 0]} renderOrder={1} visible={false} />
      {!reducedMotion && (
        <>
          <mesh ref={poolMesh} geometry={planeGeometry} material={pool} position={[0, 0.005, 0]} renderOrder={1} />
          <points geometry={smoke.geometry} material={smoke.material} frustumCulled={false} renderOrder={3} />
          <points geometry={motes.geometry} material={motes.material} frustumCulled={false} renderOrder={4} />
          <Wisps ref={wisps} director={director} look={WISP} capacity={wispCapacity} />
        </>
      )}
    </group>
  );
}
