import { useEffect, useLayoutEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { HERO } from './hero';
import { SHADOW_BLUE, SHADOW_VIOLET, type Director } from './director';
import { IGRIS_RISE, igrisRise } from './choreography';
import { CEL_GLSL, OUTLINE_FRAG, celUniforms, createPosterFrame, fitPosterFrame } from './cel';
import type { StageRef } from './Ground';
import type { StageLayout } from './layout';
import { UV_VERT } from './glsl';

/**
 * Igris: public/models/igris.glb, built by scripts/blender/igris.py from a Meshy AI generation: a
 * still figure (no skeleton) with a base colour texture, its creases inked in the vertex colours.
 * After replacing the model, bump `?v=` here.
 */
export const IGRIS_MODEL_URL = `${import.meta.env.BASE_URL}models/igris.glb?v=1`;

const I = HERO.igris;
const CHARGE = HERO.charge;
const EYE_COLOR = new THREE.Color(I.eyes.color);
const POOL_COLOR = new THREE.Color(I.pool.color);

/**
 * His body, sunk `uSinkLocal` into the ground (in the mesh's own space) as he rises: nothing below
 * the pool's surface is drawn, and `vY` is the height above it, in metres.
 */
const VERT = /* glsl */ `
uniform mat4 uToRoot;
uniform vec3 uSinkLocal;
varying vec3 vColor;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vView;
varying float vY;
void main() {
  vColor = color.rgb;
  vUv = uv;
  vec3 p = position - uSinkLocal;
  vY = (uToRoot * vec4(p, 1.0)).y;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

/** Cel shaded (CEL_GLSL); while he rises, the band just above the pool is swallowed in shadow, with a line of light at its surface. */
const FRAG = /* glsl */ `
${CEL_GLSL}
uniform float uSwallow;
uniform float uBand;
uniform vec3 uEdge;
varying vec3 vColor;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vView;
varying float vY;
void main() {
  if (vY < -0.004) discard;
  vec3 base = texture2D(uMap, vUv).rgb * vColor;
  vec3 col = celShade(base, normalize(vNormal), normalize(vView));
  col *= 1.0 - (1.0 - smoothstep(0.0, uBand, vY)) * uSwallow;
  col += uEdge * (1.0 - smoothstep(0.0, 0.06, vY)) * uSwallow;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

/** The ink line: the body again, pushed out along its normals, back faces only (sunk with him). */
const OUTLINE_VERT = /* glsl */ `
uniform mat4 uToRoot;
uniform vec3 uSinkLocal;
uniform float uThickness;
varying float vY;
void main() {
  vec3 p = position - uSinkLocal;
  vY = (uToRoot * vec4(p, 1.0)).y;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  mv.xyz += normalize(normalMatrix * normal) * uThickness;
  gl_Position = projectionMatrix * mv;
}`;

const OUTLINE_CLIP_FRAG = OUTLINE_FRAG.replace('void main() {', 'varying float vY;\nvoid main() {\n  if (vY < -0.004) discard;');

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

const _target = new THREE.Vector3();
const _normal = new THREE.Vector3();
const _toCamera = new THREE.Vector3();
const _sink = new THREE.Vector3();
const _yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(I.place.yawDeg));
const _box = new THREE.Box3();
const _probe = new THREE.Vector3();

interface IgrisProps {
  director: Director;
  stage: StageRef;
  /** Where the text column is: he never stands over it. */
  layout: MutableRefObject<StageLayout | null>;
  baseCamera: THREE.PerspectiveCamera;
  reducedMotion: boolean;
}

/**
 * Igris, who rises out of a pool of shadow at ARISE and then stands behind the character, on the
 * camera's side of him. He is placed where the summon video leaves him (HERO.igris.place: his feet
 * in the character's plane), then pushed back along the camera's ray to his own depth and scaled to
 * match, so the character hides his sword and cape. Where that would put him over the text column
 * (narrower screens, where the video is not played) or off the screen (phones), he moves in behind
 * the character instead. He is not drawn until summoned (director.igrisAt); before that, only his
 * pool shows, dimly, while Summon is charged (director.charge).
 */
export function Igris({ director, stage, layout, baseCamera, reducedMotion }: IgrisProps) {
  const root = useRef<THREE.Group>(null);
  const eyeL = useRef<THREE.Mesh>(null);
  const eyeR = useRef<THREE.Mesh>(null);
  const poolMesh = useRef<THREE.Mesh>(null);
  const frame = useMemo(() => createPosterFrame(), []);
  const gl = useThree((s) => s.gl);
  const { scene } = useGLTF(IGRIS_MODEL_URL, false, true);

  const body = useMemo(() => {
    let mesh: THREE.Mesh | null = null;
    scene.traverse((o) => {
      if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh;
    });
    return mesh as THREE.Mesh | null;
  }, [scene]);

  // From the mesh's own space (quantised, in the compressed file) to metres from between his feet;
  // his height and how far he reaches to his right (the screen's left) in those metres.
  const space = useMemo(() => {
    const toRoot = new THREE.Matrix4();
    const toMesh = new THREE.Matrix3();
    let height = 2.3;
    let left = -0.6;
    if (body) {
      scene.updateMatrixWorld(true);
      toRoot.copy(scene.matrixWorld).invert().multiply(body.matrixWorld);
      toMesh.setFromMatrix4(toRoot).invert();
      body.geometry.computeBoundingBox();
      _box.copy(body.geometry.boundingBox!).applyMatrix4(toRoot);
      height = _box.max.y;
      left = _box.min.x;
    }
    return { toRoot, toMesh, height, left };
  }, [scene, body]);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        vertexColors: true,
        uniforms: {
          ...celUniforms(I, SHADOW_BLUE),
          uToRoot: { value: new THREE.Matrix4() },
          uSinkLocal: { value: new THREE.Vector3() },
          uSwallow: { value: 1 },
          uBand: { value: I.band },
          uEdge: { value: SHADOW_VIOLET.clone().multiplyScalar(I.edgeGlow) },
        },
        fog: false,
      }),
    []
  );
  const outline = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: OUTLINE_VERT,
        fragmentShader: OUTLINE_CLIP_FRAG,
        uniforms: {
          uToRoot: material.uniforms.uToRoot,
          uSinkLocal: material.uniforms.uSinkLocal,
          uThickness: { value: 0 },
          uColor: { value: new THREE.Color(I.outlineColor) },
        },
        side: THREE.BackSide,
        fog: false,
      }),
    [material]
  );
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
  const poolGeometry = useMemo(() => new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), []);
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
      material: new THREE.ShaderMaterial({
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
  useEffect(
    () => () => {
      for (const m of [material, outline, pool, smoke.material, motes.material, eye.material]) m.dispose();
      for (const g of [poolGeometry, smoke.geometry, motes.geometry, eye.geometry]) g.dispose();
    },
    [material, outline, pool, poolGeometry, smoke, motes, eye]
  );

  // Dress the loaded mesh in the cel material (its own texture) and draw it again as the ink line.
  useLayoutEffect(() => {
    if (!body) return;
    const loaded = body.material;
    material.uniforms.uMap.value = (loaded as THREE.MeshStandardMaterial).map ?? null;
    (material.uniforms.uToRoot.value as THREE.Matrix4).copy(space.toRoot);
    body.material = material;
    body.frustumCulled = false; // it is moved in the shader
    body.renderOrder = 2;
    let ink: THREE.Mesh | null = null;
    if (I.outline > 0 && body.parent) {
      ink = new THREE.Mesh(body.geometry, outline);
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
  }, [body, material, outline, space]);

  useFrame(() => {
    const g = root.current;
    const s = stage.current;
    if (!g) return;
    if (!s || !body) {
      g.visible = false;
      return;
    }
    const at = director.igrisAt;
    const charge = reducedMotion ? 0 : director.charge;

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
    const edge = ndcX(x + space.left * P.scale, P.y + space.height * P.scale * 0.5);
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
    director.igrisFeet.copy(g.position);
    g.visible = at !== null || charge > 0.001;
    if (!g.visible) return;

    // The rise: in reduced motion he is simply there from ARISE on, without the pool or the smoke.
    // Not summoned yet (only the charge's pool shows): as before the rise, with the particles unborn.
    let t = at === null ? -10 : director.time - at;
    if (reducedMotion) t = t >= IGRIS_RISE.rise[0] ? Infinity : -1;
    const r = igrisRise(t);
    const sink = r.sink * space.height * 1.03;
    (material.uniforms.uSinkLocal.value as THREE.Vector3).copy(_sink.set(0, sink, 0).applyMatrix3(space.toMesh));
    material.uniforms.uSwallow.value = r.swallow;
    material.uniforms.uFlash.value = director.flash;
    outline.uniforms.uThickness.value = I.outline * space.height * scale;
    body.visible = r.sink < 1;
    // The charge's glow hands over to the rise's as the summon starts.
    const pulse = 0.85 + 0.15 * Math.sin(director.time * 4);
    pool.uniforms.uStrength.value = Math.max(r.pool, charge * CHARGE.pool * pulse);
    const poolSize = Math.max(r.poolSize, charge * CHARGE.poolSize);
    poolMesh.current?.scale.set(I.pool.radius * poolSize, 1, I.pool.radius * poolSize);

    const proj = gl.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(baseCamera.fov / 2)));
    for (const m of [smoke.material, motes.material]) {
      m.uniforms.uTime.value = Number.isFinite(t) ? t : 100;
      m.uniforms.uScale.value = scale;
      m.uniforms.uProj.value = proj;
    }
    const lit = r.eyes * I.eyes.intensity * (1 + I.eyes.flare * r.eyeFlare);
    eye.material.uniforms.uIntensity.value = lit;
    for (const [mesh, p] of [
      [eyeL.current, I.eyes.left],
      [eyeR.current, I.eyes.right],
    ] as const) {
      if (!mesh) continue;
      mesh.position.set(p[0], p[1] - sink, p[2]);
      mesh.visible = lit > 0.001 && p[1] - sink > 0;
    }
  });

  if (!body) return null;
  return (
    <group ref={root} visible={false}>
      <primitive object={scene} />
      {!reducedMotion && (
        <>
          <mesh ref={poolMesh} geometry={poolGeometry} material={pool} position={[0, 0.005, 0]} renderOrder={1} />
          <points geometry={smoke.geometry} material={smoke.material} frustumCulled={false} renderOrder={3} />
          <points geometry={motes.geometry} material={motes.material} frustumCulled={false} renderOrder={4} />
        </>
      )}
      <mesh ref={eyeL} geometry={eye.geometry} material={eye.material} renderOrder={4} visible={false} />
      <mesh ref={eyeR} geometry={eye.geometry} material={eye.material} renderOrder={4} visible={false} />
    </group>
  );
}
