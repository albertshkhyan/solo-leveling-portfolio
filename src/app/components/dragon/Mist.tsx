import { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { NOISE_GLSL, UV_VERT } from './glsl';
import type { Director } from './director';
import type { StageRef } from './Ground';
import { CHARACTER_DISTANCE } from './layout';

const MIST_FRAG = /* glsl */ `
uniform float uTime;
uniform float uSeed;
uniform float uOpacity;
uniform vec3 uColor;
uniform vec2 uPush;
uniform float uSoftTop;
varying vec2 vUv;
${NOISE_GLSL}
void main() {
  vec2 c = vUv - 0.5;
  float edge = 1.0 - smoothstep(0.15, 0.5, length(c * vec2(1.0, 1.6)));
  vec2 p = vUv * vec2(2.2, 1.4) + uSeed * 13.0 + vec2(uTime * 0.03, 0.0) + uPush;
  float n = fbm(p + fbm(p * 1.7 - uTime * 0.02) * 1.2);
  float a = smoothstep(0.35, 0.85, n) * edge * uOpacity;
  // A veil puff thins out smoothly toward its top: no edge to cut across the dragon.
  a *= mix(1.0, 1.0 - smoothstep(0.15, 0.62, vUv.y), uSoftTop);
  gl_FragColor = vec4(uColor * (0.7 + n * 0.6), a);
}`;

const MIST_BASE = new THREE.Color(0.06, 0.09, 0.24);
/** The dragon's knees, as a share of its chest's height above the ground: the veil stays below. */
const KNEE = 0.35;
const MIST_SHADOW = new THREE.Color(0.05, 0.07, 0.2);
const _deep = new THREE.Color();

interface Puff {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  offset: THREE.Vector3;
  base: number;
  /** A veil puff: `offset` is in landed wingspans round the dragon (x across, z the share of the
   *  way from the character back to it), and its width a share of the wingspan. It hangs from the
   *  ground to below the dragon's knees, thinning out toward its top. */
  veil?: number;
}

/**
 * Banks of crimson mist hugging the ground; the wing-beats push and thicken them. `veil` more hang
 * between the characters and the dragon standing far back, low over its legs and body, so it sits
 * in the distance behind them.
 */
export function Mist({ director, stage, count, veil = 0 }: { director: Director; stage: StageRef; count: number; veil?: number }) {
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
          uSoftTop: { value: 0 },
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
    for (let i = 0; i < veil; i++) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: UV_VERT,
        fragmentShader: MIST_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uSeed: { value: Math.random() },
          uOpacity: { value: 0 },
          uColor: { value: new THREE.Color() },
          uPush: { value: new THREE.Vector2() },
          uSoftTop: { value: 0 },
        },
        transparent: true,
        depthWrite: false,
        fog: false,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
      mesh.renderOrder = 1;
      const across = veil > 1 ? i / (veil - 1) - 0.5 : 0;
      out.push({
        mesh,
        mat,
        offset: new THREE.Vector3(across * 1.4 + (Math.random() - 0.5) * 0.2, 0, 0.72 + Math.random() * 0.18),
        base: 0.06 + Math.random() * 0.04,
        veil: 0.9 + Math.random() * 0.5,
      });
    }
    return out;
  }, [count, veil]);

  useFrame((_, dt) => {
    const s = stage.current;
    if (!s) return;
    // Gusts shove the mist away from the dragon; it drifts back slowly.
    push.current.x += (director.gust * 0.6 + 0.02) * Math.min(dt, 0.05);
    const deep = _deep.copy(MIST_BASE).lerp(MIST_SHADOW, director.shadow);
    const span = director.dragonSpan;
    for (const p of puffs) {
      if (p.veil) {
        // Hidden until the dragon has a size (it has not loaded, or there is none).
        p.mesh.visible = span > 0 && s.dragonVisible;
        if (!p.mesh.visible) continue;
        const near = camera.position.z - CHARACTER_DISTANCE;
        // Knee height: about a third of the way up to its chest.
        const knee = (s.landing.y - s.groundY) * KNEE;
        // The ground is 30% up the puff (its rounded bottom stays out of sight below it) and the
        // soft top has faded out by 62% up: that is at the knees.
        const tall = knee / (0.62 - 0.3);
        p.mesh.position.set(s.landing.x + p.offset.x * span, s.groundY + tall * 0.2, THREE.MathUtils.lerp(near, s.landing.z, p.offset.z));
        p.mesh.scale.set(span * p.veil, tall, 1);
        p.mat.uniforms.uSoftTop.value = 1;
      } else p.mesh.position.set(p.offset.x, s.groundY + p.offset.y, p.offset.z);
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
