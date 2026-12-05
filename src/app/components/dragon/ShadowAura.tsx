import { useEffect, useImperativeHandle, useMemo, forwardRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { Director } from './director';
import { NOISE_GLSL, SWEEP_GLSL, UV_VERT, WIND_GLSL } from './glsl';

/**
 * What a shadow soldier wears besides his cel shading (Igris.tsx): the aura of shadow flame on his
 * armour, the wisps of shadow that leave him, and the soft shadow he casts on the ground. All in
 * metres from between his feet, inside his group, so they scale and turn with him.
 */

/** The look of an aura (HERO.igris.aura). */
export interface AuraLook {
  shell: number;
  shellSurge: number;
  intensity: number;
  surge: number;
  core: string;
  tip: string;
  climb: number;
  scale: number;
}

/**
 * The aura: the body drawn once more as a hull pushed out along its normals (uShellLocal, in the
 * mesh's own units), its back faces only, so that, depth-tested against the body, it shows only
 * past his silhouette, never over the armour, like the ink line. The hull is ragged by a noise that
 * climbs him (the flames' tongues), licking upward; sunk, swept and blown like the body itself.
 */
const AURA_VERT = /* glsl */ `
${WIND_GLSL}
${NOISE_GLSL}
uniform vec3 uSinkLocal;
uniform float uShellLocal;
uniform float uClimb;
uniform float uScaleN;
varying vec3 vRoot;
varying float vLick;
void main() {
  #ifdef USE_COLOR_ALPHA
  float wind = color.a;
  #else
  float wind = 0.0;
  #endif
  vec3 r0 = (uToRoot * vec4(position, 1.0)).xyz;
  float lick = vnoise(vec2((r0.x + r0.z * 0.6) * uScaleN * 0.6, r0.y * uScaleN * 0.6 - uTime * uClimb * 0.7));
  vLick = lick;
  vec3 up = uToMesh * vec3(0.0, 1.0, 0.0);
  vec3 p = position + normal * uShellLocal * (0.4 + lick) + up * uShellLocal * lick * 0.8;
  p = windDisplace(p, wind) - uSinkLocal;
  vRoot = (uToRoot * vec4(p, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

/**
 * Shadow flame on the hull: tongues of fbm noise climbing up him (uClimb m/s), violet in their body
 * and blue at their tips, thicker low on him where the shadow is deepest. Added to what is behind
 * (additive blending); past 1 the bloom takes it. uDetail 0 drops the second noise layer (phones).
 */
const AURA_FRAG = /* glsl */ `
${SWEEP_GLSL}
uniform float uTime;
uniform float uIntensity;
uniform vec3 uCore;
uniform vec3 uTip;
uniform float uClimb;
uniform float uScaleN;
uniform float uShimmer;
uniform float uHeight;
uniform float uDetail;
varying float vLick;
void main() {
  if (vRoot.y < -0.004) discard;
  float y = sweepHeight();
  if (!sweepKeeps(y)) discard;
  vec2 q = vec2((vRoot.x + vRoot.z * 0.7) * uScaleN, vRoot.y * uScaleN - uTime * uClimb);
  float f = fbm(q);
  float f2 = uDetail > 0.5 ? fbm(q * 2.3 + vec2(5.1, -uTime * uClimb * 0.8)) : 0.5;
  float tongues = smoothstep(0.42, 0.8, f * 0.6 + f2 * 0.4 + vLick * 0.3 + uShimmer * 0.08 - 0.12);
  float low = 1.0 - 0.5 * smoothstep(0.2, 1.0, vRoot.y / max(uHeight, 0.1));
  float a = tongues * low * (0.4 + 0.6 * vLick) * uIntensity;
  vec3 col = mix(uCore, uTip, smoothstep(0.45, 0.9, f2 * 0.6 + f * 0.5));
  // The sweep's own band of shadow puts the flames out as it passes.
  col *= 1.0 - 0.9 * (1.0 - smoothstep(0.0, uBand * 0.5, abs(y)));
  gl_FragColor = vec4(col * a, 1.0);
  #include <colorspace_fragment>
}`;

/** The aura's material for one of his models, sharing `common` (the frame's uniforms) and `own` (the model's). */
export function auraMaterial(
  common: Record<string, THREE.IUniform>,
  own: Record<string, THREE.IUniform>,
  look: AuraLook,
  height: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: AURA_VERT,
    fragmentShader: AURA_FRAG,
    vertexColors: true,
    uniforms: {
      ...common,
      ...own,
      uShellLocal: { value: 0 },
      uIntensity: { value: look.intensity },
      uCore: { value: new THREE.Color(look.core) },
      uTip: { value: new THREE.Color(look.tip) },
      uClimb: { value: look.climb },
      uScaleN: { value: look.scale },
      uShimmer: { value: 0.5 },
      uHeight: { value: height },
      uDetail: { value: 1 },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
}

/** The look of the wisps (HERO.igris.wisps). */
export interface WispLook {
  rate: number;
  life: number;
  size: number;
  bright: string;
  dark: string;
  rise: readonly [number, number];
  drift: number;
}

const WISP_VERT = /* glsl */ `
uniform float uTime;
uniform float uLife;
uniform float uSize;
uniform float uScale;
attribute float aStart;
attribute vec3 aVel;
attribute float aSeed;
varying float vLife;
void main() {
  float age = uTime - aStart;
  float k = age / uLife;
  if (age < 0.0 || k > 1.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    vLife = 0.0;
    return;
  }
  vec3 p = position + aVel * age;
  p.y += 0.12 * age * age;
  p.x += sin(age * 3.0 + aSeed * 6.2832) * 0.04 * k;
  p.z += cos(age * 2.6 + aSeed * 9.0) * 0.03 * k;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float metres = length(modelViewMatrix[1].xyz);
  gl_PointSize = uSize * metres * (0.6 + 0.9 * aSeed) * (1.0 - 0.4 * k) * uScale / -mv.z;
  vLife = (1.0 - k) * smoothstep(0.0, 0.12, k);
  gl_Position = projectionMatrix * mv;
}`;

const WISP_FRAG = /* glsl */ `
uniform vec3 uBright;
uniform vec3 uDark;
varying float vLife;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r2 = dot(d, d);
  if (r2 > 0.25) discard;
  float disc = 1.0 - smoothstep(0.03, 0.25, r2);
  vec3 col = mix(uDark, uBright, smoothstep(0.3, 0.95, vLife));
  gl_FragColor = vec4(col, disc * vLife * 0.85);
  #include <colorspace_fragment>
}`;

/** A box in metres from between his feet, where new wisps start. */
export interface WispBox {
  x: readonly [number, number];
  y: readonly [number, number];
  z: readonly [number, number];
}

export interface WispEmitter {
  /** Starts `n` wisps inside `box`, rising at the look's speed (times `speed`) and drifting outward. */
  emit(n: number, box: WispBox, speed?: number): void;
}

export interface WispsProps {
  director: Director;
  look: WispLook;
  /** How many wisps can be alive at once (fewer on phones). */
  capacity: number;
}

/**
 * Wisps of shadow: each lives on the GPU from its start time; the CPU writes only where a new one
 * starts, when told to by `emit` (Igris's trickle while he stands, and the burst at his feet when
 * he rises to the System).
 */
export const Wisps = forwardRef<WispEmitter, WispsProps>(function Wisps({ director, look, capacity }, ref) {
  const drawingHeight = useThree((s) => s.size.height * s.viewport.dpr);
  const { geometry, material, state } = useMemo(() => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(capacity * 3), 3));
    geometry.setAttribute('aVel', new THREE.BufferAttribute(new Float32Array(capacity * 3), 3));
    geometry.setAttribute('aStart', new THREE.BufferAttribute(new Float32Array(capacity).fill(-1e9), 1));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(new Float32Array(capacity).map(() => Math.random()), 1));
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 4);
    const material = new THREE.ShaderMaterial({
      vertexShader: WISP_VERT,
      fragmentShader: WISP_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uLife: { value: look.life },
        uSize: { value: look.size },
        uScale: { value: 400 },
        uBright: { value: new THREE.Color(look.bright) },
        uDark: { value: new THREE.Color(look.dark) },
      },
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    return { geometry, material, state: { next: 0 } };
  }, [capacity, look]);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material]
  );

  useImperativeHandle(
    ref,
    () => ({
      emit(n, box, speed = 1) {
        if (n <= 0) return;
        const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
        const vel = geometry.getAttribute('aVel') as THREE.BufferAttribute;
        const start = geometry.getAttribute('aStart') as THREE.BufferAttribute;
        const span = (r: readonly [number, number]) => r[0] + Math.random() * (r[1] - r[0]);
        for (let k = 0; k < n; k++) {
          const i = state.next;
          state.next = (i + 1) % capacity;
          const x = span(box.x);
          pos.setXYZ(i, x, span(box.y), span(box.z));
          vel.setXYZ(
            i,
            ((Math.random() - 0.5) * 2 + Math.sign(x) * 0.6) * look.drift * speed,
            span(look.rise) * speed,
            (Math.random() - 0.3) * 0.12 * speed
          );
          start.setX(i, director.time);
        }
        pos.needsUpdate = true;
        vel.needsUpdate = true;
        start.needsUpdate = true;
      },
    }),
    [geometry, capacity, look, director, state]
  );

  useFrame(() => {
    material.uniforms.uTime.value = director.time;
    material.uniforms.uScale.value = drawingHeight * 0.5;
  });

  return <points geometry={geometry} material={material} renderOrder={4} frustumCulled={false} />;
});

/**
 * The shadow on the ground under him: a soft, slightly ragged ellipse, dark with a breath of
 * violet at its edge, that darkens what is under it (never a hard disc). Its colour's alpha
 * darkens, its glow is added, like the pool's (custom blending: One, OneMinusSrcAlpha).
 */
const CONTACT_FRAG = /* glsl */ `
${NOISE_GLSL}
uniform float uOpacity;
uniform vec3 uGlow;
uniform float uTime;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float ragged = (fbm(p * 2.5 + vec2(uTime * 0.05, 0.0)) - 0.5) * 0.25;
  float core = 1.0 - smoothstep(0.25, 1.0 + ragged, r);
  core = core * core;
  float edge = smoothstep(0.55, 0.85 + ragged, r) * (1.0 - smoothstep(0.85 + ragged, 1.0 + ragged, r));
  gl_FragColor = vec4(uGlow * edge * uOpacity, core * uOpacity);
}`;

export function contactMaterial(glow: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: UV_VERT,
    fragmentShader: CONTACT_FRAG,
    uniforms: { uOpacity: { value: 0 }, uGlow: { value: glow.clone() }, uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    fog: false,
  });
}
