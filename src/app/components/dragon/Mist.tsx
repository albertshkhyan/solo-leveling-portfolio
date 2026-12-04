import { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { NOISE_GLSL, UV_VERT } from './glsl';
import type { Director } from './director';
import type { StageRef } from './Ground';

const MIST_FRAG = /* glsl */ `
uniform float uTime;
uniform float uSeed;
uniform float uOpacity;
uniform vec3 uColor;
uniform vec2 uPush;
varying vec2 vUv;
${NOISE_GLSL}
void main() {
  vec2 c = vUv - 0.5;
  float edge = 1.0 - smoothstep(0.15, 0.5, length(c * vec2(1.0, 1.6)));
  vec2 p = vUv * vec2(2.2, 1.4) + uSeed * 13.0 + vec2(uTime * 0.03, 0.0) + uPush;
  float n = fbm(p + fbm(p * 1.7 - uTime * 0.02) * 1.2);
  float a = smoothstep(0.35, 0.85, n) * edge * uOpacity;
  gl_FragColor = vec4(uColor * (0.7 + n * 0.6), a);
}`;

const MIST_RED = new THREE.Color(0.32, 0.03, 0.04);
const MIST_SHADOW = new THREE.Color(0.05, 0.07, 0.2);
const _deep = new THREE.Color();

interface Puff {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  offset: THREE.Vector3;
  base: number;
}

/** Banks of crimson mist hugging the ground; the wing-beats push and thicken them. */
export function Mist({ director, stage, count }: { director: Director; stage: StageRef; count: number }) {
  const group = useRef<THREE.Group>(null);
  const camera = useThree((s) => s.camera);
  const push = useRef(new THREE.Vector2());

  const puffs = useMemo<Puff[]>(() => {
    const out: Puff[] = [];
    for (let i = 0; i < count; i++) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: UV_VERT,
        fragmentShader: MIST_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uSeed: { value: Math.random() },
          uOpacity: { value: 0 },
          uColor: { value: new THREE.Color() },
          uPush: { value: new THREE.Vector2() },
        },
        transparent: true,
        depthWrite: false,
        fog: false,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
      const size = 22 + Math.random() * 30;
      mesh.scale.set(size, size * 0.45, 1);
      mesh.renderOrder = 1;
      out.push({
        mesh,
        mat,
        // Spread across the middle distance, behind the character.
        offset: new THREE.Vector3((Math.random() - 0.5) * 120, 1 + Math.random() * 7, -6 - Math.random() * 70),
        base: 0.16 + Math.random() * 0.14,
      });
    }
    return out;
  }, [count]);

  useFrame((_, dt) => {
    const s = stage.current;
    if (!s) return;
    // Gusts shove the mist away from the dragon; it drifts back slowly.
    push.current.x += (director.gust * 0.6 + 0.02) * Math.min(dt, 0.05);
    const deep = _deep.copy(MIST_RED).lerp(MIST_SHADOW, director.shadow);
    for (const p of puffs) {
      p.mesh.position.set(p.offset.x, s.groundY + p.offset.y, p.offset.z);
      p.mesh.quaternion.copy(camera.quaternion);
      const toDragon = p.mesh.position.distanceTo(director.dragonPosition);
      const stir = director.gust * THREE.MathUtils.clamp(1 - toDragon / (director.dragonSpan * 3), 0, 1);
      const u = p.mat.uniforms;
      u.uTime.value = director.time;
      u.uOpacity.value = (p.base + stir * 0.35) * director.fadeIn;
      (u.uColor.value as THREE.Color).copy(deep);
      (u.uPush.value as THREE.Vector2).set(push.current.x * (1 + stir), stir * 0.3);
    }
  });

  return (
    <group ref={group}>
      {puffs.map((p, i) => (
        <primitive key={i} object={p.mesh} />
      ))}
    </group>
  );
}
