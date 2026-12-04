import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { HERO } from './hero';
import type { Director } from './director';

const E = HERO.character.eyes;
const ARISE = HERO.character.arise.eyes;
const SYSTEM = HERO.character.system.eyes;
const STAND_LEFT = new THREE.Vector3(...E.left);
const STAND_RIGHT = new THREE.Vector3(...E.right);
const ARISE_LEFT = new THREE.Vector3(...ARISE.left);
const ARISE_RIGHT = new THREE.Vector3(...ARISE.right);
const SYSTEM_LEFT = new THREE.Vector3(...SYSTEM.left);
const SYSTEM_RIGHT = new THREE.Vector3(...SYSTEM.right);

/** How far his head is each later pose's, whose eyes are elsewhere: 0..1 each, the System's after ARISE's. */
export interface EyeMix {
  arise: number;
  system: number;
}

/**
 * His eyes, and the energy that leaves his right one. The sculpt has no eyes under its fringe
 * (the hair is the surface there), so both are their own lights: drawn without depth, additive,
 * so they shine through the hair that hangs over them. Everything here is in metres from the point
 * between his feet, on an anchor that rides on the head bone.
 */

/** A billboard quad: `position` is the corner offset in metres, in the camera's plane. */
const EYE_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv * 2.0 - 1.0;
  vec4 c = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  c.xy += position.xy * vec2(length(modelViewMatrix[0].xyz), length(modelViewMatrix[1].xyz));
  gl_Position = projectionMatrix * c;
}`;

/** A narrow slit, pointed at both ends and tilted up at the outer corner, inside a soft halo. */
const EYE_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uIntensity;
uniform float uTilt;
varying vec2 vUv;
void main() {
  float c = cos(uTilt), s = sin(uTilt);
  vec2 p = mat2(c, -s, s, c) * vUv;
  float slit = 1.0 - smoothstep(0.0, 1.0, length(vec2(p.x * 2.4, p.y * 9.0 + p.x * p.x * 3.0)));
  slit *= slit;
  float halo = exp(-dot(vUv, vUv) * 2.5) * 0.5;
  vec3 col = uColor * halo + mix(uColor, vec3(1.0), 0.65) * slit * 2.6;
  gl_FragColor = vec4(col * uIntensity, 1.0);
}`;

const TRAIL_LAYERS = 4; // three of smoke, one of lightning
const TRAIL_SEGMENTS = 72;

/**
 * Ribbons leaving the eye: each vertex is a point along the ribbon (u) and across it (v). The path
 * curves away to his right and up, waving as it goes; the lightning layer follows it in jagged steps
 * that change several times a second. The ribbon faces the camera (its width lies in the view plane).
 */
const TRAIL_VERT = /* glsl */ `
uniform float uTime;
uniform float uLength;
uniform float uFlare;
attribute float aLayer;
varying vec2 vUv;
varying float vLayer;
float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
vec3 path(float u, float layer) {
  float t = uTime;
  float L = uLength * (1.0 + 0.35 * uFlare);
  float rise = u * u * 0.45 * L;
  float wave = (sin(u * 6.0 - t * 3.5 + layer * 2.1) * 0.07 + sin(u * 11.0 - t * 6.0 + layer * 1.3) * 0.025
              + sin(u * 2.5 - t * 1.6 + layer * 3.0) * 0.06 * layer) * u * L;   // the outer layers lick upward
  float depth = sin(u * 4.0 - t * 2.5 + layer) * 0.03 * u * L;
  vec3 p = vec3(-u * L, rise + wave, depth);
  if (layer >= 3.0) {   // lightning: the same way, in jolts
    float k = floor(u * 14.0), step = floor(t * 16.0);
    p.y += (hash(k + step * 7.0) - 0.5) * 0.12 * L * smoothstep(0.0, 0.15, u);
    p.z += (hash(k * 3.0 + step) - 0.5) * 0.04 * L;
  }
  return p;
}
void main() {
  vUv = uv;
  vLayer = aLayer;
  float u = uv.x;
  float v = uv.y * 2.0 - 1.0;
  vec3 p = path(u, aLayer);
  vec3 ahead = path(min(u + 0.02, 1.0), aLayer);
  vec4 pv = modelViewMatrix * vec4(p, 1.0);
  vec3 tv = (modelViewMatrix * vec4(ahead - p, 0.0)).xyz;
  vec2 side = normalize(vec2(-tv.y, tv.x) + 1e-5);
  float width = uLength * (0.03 + 0.15 * sin(u * 3.14159) * (1.0 + 0.6 * uFlare)) * (0.7 + 0.3 * aLayer);
  if (aLayer >= 3.0) width = uLength * 0.012;
  pv.xy += side * width * v;
  gl_Position = projectionMatrix * pv;
}`;

const TRAIL_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uIntensity;
varying vec2 vUv;
varying float vLayer;
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  float u = vUv.x;
  float v = vUv.y * 2.0 - 1.0;
  float across = 1.0 - v * v;
  float along = smoothstep(0.0, 0.06, u) * (1.0 - smoothstep(0.45, 1.0, u));
  vec3 col = mix(uColor, vec3(1.0), smoothstep(0.4, 0.0, u) * 0.6);
  float a;
  if (vLayer >= 3.0) {
    // lightning: there and gone
    float flick = smoothstep(0.55, 0.7, noise2(vec2(uTime * 14.0, vLayer)));
    a = across * along * flick * 2.5;
    col = mix(uColor, vec3(1.0), 0.7);
  } else {
    // smoke: streaks of light drifting away from the eye
    float n = noise2(vec2(u * 5.0 - uTime * 2.2, vLayer * 3.7 + v * 1.4)) * 0.65
            + noise2(vec2(u * 13.0 - uTime * 4.5, vLayer * 7.1 + v * 3.0)) * 0.35;
    a = across * across * along * smoothstep(0.28, 0.8, n) * 1.4;
  }
  gl_FragColor = vec4(col * a * uIntensity, 1.0);
}`;

function trailGeometry() {
  const geometry = new THREE.BufferGeometry();
  const n = TRAIL_SEGMENTS + 1;
  const position = new Float32Array(TRAIL_LAYERS * n * 2 * 3); // unused by the shader; present so the geometry is valid
  const uv = new Float32Array(TRAIL_LAYERS * n * 2 * 2);
  const layer = new Float32Array(TRAIL_LAYERS * n * 2);
  const index: number[] = [];
  for (let l = 0; l < TRAIL_LAYERS; l++) {
    for (let i = 0; i < n; i++) {
      for (let side = 0; side < 2; side++) {
        const k = (l * n + i) * 2 + side;
        uv[k * 2] = i / TRAIL_SEGMENTS;
        uv[k * 2 + 1] = side;
        layer[k] = l;
      }
      if (i < TRAIL_SEGMENTS) {
        const a = (l * n + i) * 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setAttribute('aLayer', new THREE.BufferAttribute(layer, 1));
  geometry.setIndex(index);
  return geometry;
}

interface EyeFlameProps {
  director: Director;
  reducedMotion: boolean;
  /** Which pose's eyes to be at (HERO.character.arise.eyes, .system.eyes), written each frame by Character. */
  eyeMix: MutableRefObject<EyeMix>;
}

export function EyeFlame({ director, reducedMotion, eyeMix }: EyeFlameProps) {
  const leftMesh = useRef<THREE.Mesh>(null);
  const rightMesh = useRef<THREE.Mesh>(null);
  const trailMesh = useRef<THREE.Mesh>(null);
  const { eyeGeometry, trailGeo, left, right, trail } = useMemo(() => {
    const color = new THREE.Color(E.color);
    const eye = (tilt: number) =>
      new THREE.ShaderMaterial({
        vertexShader: EYE_VERT,
        fragmentShader: EYE_FRAG,
        uniforms: { uColor: { value: color }, uIntensity: { value: 1 }, uTilt: { value: tilt } },
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        fog: false,
      });
    return {
      eyeGeometry: new THREE.PlaneGeometry(E.size, E.size),
      trailGeo: trailGeometry(),
      left: eye(-E.tilt),
      right: eye(E.tilt),
      trail: new THREE.ShaderMaterial({
        vertexShader: TRAIL_VERT,
        fragmentShader: TRAIL_FRAG,
        uniforms: {
          uColor: { value: color },
          uTime: { value: 0 },
          uLength: { value: E.trail },
          uFlare: { value: 0 },
          uIntensity: { value: 1 },
        },
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      }),
    };
  }, []);
  useEffect(
    () => () => {
      eyeGeometry.dispose();
      trailGeo.dispose();
      left.dispose();
      right.dispose();
      trail.dispose();
    },
    [eyeGeometry, trailGeo, left, right, trail]
  );

  const time = useRef(Math.random() * 100);
  useFrame((_, delta) => {
    if (!reducedMotion) time.current += Math.min(delta, 0.1);
    const t = time.current;
    // The flare of ARISE (with his gesture: director.arise), and most of the way there while Summon is charged.
    const flare = Math.max(director.arise, director.charge * HERO.charge.eyes);
    // The eyes go with his head: each pose's eyes are elsewhere.
    const mix = eyeMix.current;
    leftMesh.current?.position.copy(STAND_LEFT).lerp(ARISE_LEFT, mix.arise).lerp(SYSTEM_LEFT, mix.system);
    rightMesh.current?.position.copy(STAND_RIGHT).lerp(ARISE_RIGHT, mix.arise).lerp(SYSTEM_RIGHT, mix.system);
    trailMesh.current?.position.copy(STAND_RIGHT).lerp(ARISE_RIGHT, mix.arise).lerp(SYSTEM_RIGHT, mix.system);
    const flicker = reducedMotion ? 1 : 0.92 + 0.08 * Math.sin(t * 17) * Math.sin(t * 7.3);
    const glow = E.intensity * flicker * (1 + flare * E.flare + director.flash * 0.3);
    left.uniforms.uIntensity.value = glow;
    right.uniforms.uIntensity.value = glow;
    trail.uniforms.uTime.value = t;
    trail.uniforms.uFlare.value = flare;
    trail.uniforms.uIntensity.value = E.trailIntensity * (1 + flare * E.flare * 0.6);
  });

  return (
    <group>
      <mesh ref={leftMesh} geometry={eyeGeometry} material={left} position={E.left} renderOrder={3} frustumCulled={false} />
      <mesh ref={rightMesh} geometry={eyeGeometry} material={right} position={E.right} renderOrder={3} frustumCulled={false} />
      <mesh ref={trailMesh} geometry={trailGeo} material={trail} position={E.right} renderOrder={3} frustumCulled={false} />
    </group>
  );
}
