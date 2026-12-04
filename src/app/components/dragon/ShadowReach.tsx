import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { HERO } from './hero';
import { SHADOW_VIOLET, type Director } from './director';
import { IGRIS_RISE, smoothstep } from './choreography';
import { createPosterFrame, fitPosterFrame } from './cel';
import { NOISE_GLSL, UV_VERT } from './glsl';
import type { StageRef } from './Ground';

const R = HERO.igris.reach;

/**
 * A streak of shadow along the ground: `u` runs from his feet (0) to the pool (1), `v` across it. It
 * is narrow at the feet, widening toward the pool, ragged at its sides, and creeps out to `uReach`
 * with a line of light at its edge. Drawn like Igris's pool: its alpha darkens the ground, its
 * colour is added.
 */
const REACH_FRAG = /* glsl */ `
${NOISE_GLSL}
uniform float uReach;
uniform float uOpacity;
uniform float uTime;
uniform float uNarrow;
uniform vec3 uGlow;
varying vec2 vUv;
void main() {
  float u = vUv.x;
  float v = vUv.y * 2.0 - 1.0;
  float ragged = fbm(vec2(u * 5.0 - uTime * 0.4, v * 2.5 + u * 3.0)) - 0.5;
  float hw = mix(uNarrow, 1.0, u) * (0.8 + 0.5 * ragged);
  float across = 1.0 - smoothstep(hw - 0.25, hw, abs(v));
  float tip = uReach + 0.12 * ragged;
  float along = (1.0 - smoothstep(tip - 0.06, tip, u)) * smoothstep(0.0, 0.04, u);
  float a = across * along * uOpacity;
  float front = smoothstep(tip - 0.1, tip - 0.02, u) * along * across;
  gl_FragColor = vec4(uGlow * front * uOpacity, a * 0.9);
}`;

const _local = new THREE.Vector3();
const _inverse = new THREE.Quaternion();

interface ShadowReachProps {
  director: Director;
  stage: StageRef;
  baseCamera: THREE.PerspectiveCamera;
  reducedMotion: boolean;
}

/**
 * The character's shadow reaching along the ground to where Igris will rise (IGRIS_RISE.reach),
 * just before his pool opens there: the shadow is his master's. It lies in the character's plane,
 * from the point between his feet toward Igris's (director.igrisFeet), and fades as the pool
 * closes. Only when Igris rises here: after the summon video he is already standing.
 */
export function ShadowReach({ director, stage, baseCamera, reducedMotion }: ShadowReachProps) {
  const group = useRef<THREE.Group>(null);
  const mesh = useRef<THREE.Mesh>(null);
  const frame = useMemo(() => createPosterFrame(), []);
  // Its x runs 0..1 from the feet, lying on the ground.
  const geometry = useMemo(() => new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0).rotateX(-Math.PI / 2), []);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: UV_VERT,
        fragmentShader: REACH_FRAG,
        uniforms: {
          uReach: { value: 0 },
          uOpacity: { value: 0 },
          uTime: { value: 0 },
          uNarrow: { value: R.narrow },
          uGlow: { value: SHADOW_VIOLET.clone().multiplyScalar(R.glow) },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        fog: false,
      }),
    []
  );
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material]
  );

  useFrame(() => {
    const g = group.current;
    const m = mesh.current;
    const s = stage.current;
    if (!g || !m) return;
    const at = director.igrisAt;
    const t = s && at !== null && Number.isFinite(at) && !reducedMotion ? director.time - at : -1;
    const [r0, r1] = IGRIS_RISE.reach;
    const [c0, c1] = IGRIS_RISE.poolClose;
    const reach = smoothstep(r0, r1, t);
    const opacity = t < 0 ? 0 : smoothstep(r0, r0 + 0.1, t) * (1 - smoothstep(c0, c1, t));
    g.visible = opacity > 0.002;
    if (!g.visible || !s) return;

    fitPosterFrame(s, baseCamera, frame);
    g.position.copy(frame.origin);
    g.quaternion.copy(frame.quaternion);
    g.scale.setScalar(frame.scale);
    // Igris's feet in that plane, in metres from between the character's.
    _local
      .copy(director.igrisFeet)
      .sub(frame.origin)
      .applyQuaternion(_inverse.copy(frame.quaternion).invert())
      .divideScalar(frame.scale);
    m.rotation.y = Math.atan2(-_local.z, _local.x);
    m.scale.set(Math.hypot(_local.x, _local.z) * R.to, 1, R.width);
    material.uniforms.uReach.value = reach;
    material.uniforms.uOpacity.value = opacity;
    material.uniforms.uTime.value = director.time;
  });

  return (
    <group ref={group} visible={false}>
      <mesh ref={mesh} geometry={geometry} material={material} position={[0, 0.012, 0]} renderOrder={1} frustumCulled={false} />
    </group>
  );
}
