import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { HERO } from './hero';
import type { Director } from './director';

const M = HERO.character.arise.motes;

/**
 * Motes of shadow shed by the sweep that changes the character from one pose to the next
 * (Character.tsx): while the sweep crosses him, they leave its line, bright, rise and drift, and
 * darken as they fade. In metres from between his feet, inside his group, so they scale and turn
 * with him. Each lives on the GPU from its start time: the CPU only writes where a new one starts.
 */

const VERT = /* glsl */ `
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
  p.y += 0.18 * age * age;
  p.x += sin(age * 5.0 + aSeed * 6.2832) * 0.035 * k;
  p.z += cos(age * 4.0 + aSeed * 9.0) * 0.02 * k;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float metres = length(modelViewMatrix[1].xyz);
  gl_PointSize = uSize * metres * (0.6 + 0.9 * aSeed) * (1.0 - 0.5 * k) * uScale / -mv.z;
  vLife = (1.0 - k) * smoothstep(0.0, 0.08, k);
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform vec3 uBright;
uniform vec3 uDark;
varying float vLife;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r2 = dot(d, d);
  if (r2 > 0.25) discard;
  float disc = 1.0 - smoothstep(0.04, 0.25, r2);
  // Bright as it leaves him, a wisp of shadow as it goes.
  vec3 col = mix(uDark, uBright, smoothstep(0.35, 0.95, vLife));
  gl_FragColor = vec4(col, disc * vLife * 0.9);
  #include <colorspace_fragment>
}`;

export interface SweepMotesProps {
  director: Director;
  /** The sweep's height this frame (metres from his feet), or far below him when there is none. */
  sweep: { value: number };
  /** The sweep's band (metres): the motes leave from within it. */
  band: number;
  /** How wide he is at the sweep (metres either side of the point between his feet), and his height. */
  halfWidth: number;
  height: number;
  reducedMotion: boolean;
}

const COUNT = 480;

export function SweepMotes({ director, sweep, band, halfWidth, height, reducedMotion }: SweepMotesProps) {
  const points = useRef<THREE.Points>(null);
  const next = useRef(0);
  const owed = useRef(0);
  const drawingHeight = useThree((s) => s.size.height * s.viewport.dpr);

  const { geometry, material } = useMemo(() => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3));
    geometry.setAttribute('aVel', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3));
    const start = new Float32Array(COUNT).fill(-1e9);
    geometry.setAttribute('aStart', new THREE.BufferAttribute(start, 1));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(new Float32Array(COUNT).map(() => Math.random()), 1));
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 4);
    const material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uTime: { value: 0 },
        uLife: { value: M.life },
        uSize: { value: M.size },
        uScale: { value: 400 },
        uBright: { value: new THREE.Color(M.bright) },
        uDark: { value: new THREE.Color(M.dark) },
      },
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    return { geometry, material };
  }, []);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material]
  );

  useFrame((_, rawDelta) => {
    material.uniforms.uTime.value = director.time;
    material.uniforms.uScale.value = drawingHeight * 0.5;
    const y = sweep.value;
    if (reducedMotion || y < -band || y > height + band) return;
    // New motes along the sweep's line, as many as the rate owes this frame.
    const dt = Math.min(rawDelta, 1 / 20);
    owed.current += M.rate * dt;
    const n = Math.floor(owed.current);
    if (n === 0) return;
    owed.current -= n;
    const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
    const vel = geometry.getAttribute('aVel') as THREE.BufferAttribute;
    const start = geometry.getAttribute('aStart') as THREE.BufferAttribute;
    for (let k = 0; k < n; k++) {
      const i = next.current;
      next.current = (i + 1) % COUNT;
      const across = (Math.random() * 2 - 1) * halfWidth;
      // Few leave from the middle of his body; most from his edges, where shadow would.
      pos.setXYZ(i, across, y + (Math.random() - 0.5) * band, 0.05 + Math.random() * 0.2);
      vel.setXYZ(
        i,
        (Math.random() - 0.5) * M.drift * 2 + Math.sign(across) * M.drift * 0.5,
        M.rise[0] + Math.random() * (M.rise[1] - M.rise[0]),
        Math.random() * 0.15
      );
      start.setX(i, director.time);
    }
    pos.needsUpdate = true;
    vel.needsUpdate = true;
    start.needsUpdate = true;
  });

  return <points ref={points} geometry={geometry} material={material} renderOrder={3} frustumCulled={false} />;
}
