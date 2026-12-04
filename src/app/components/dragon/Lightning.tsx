import { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { SHADOW_BLUE, type Director } from './director';
import { CAMERA_FOV, CAMERA_PITCH } from './layout';
import { HERO } from './hero';

const L = HERO.storm.lightning;
const TAN_HALF = Math.tan(THREE.MathUtils.degToRad(CAMERA_FOV / 2));
/** Where the horizon sits in "screen units" (y from -1 at the bottom of the frame to 1 at the top). */
const HORIZON_Y = -Math.tan(CAMERA_PITCH) / TAN_HALF;

type Point = { x: number; y: number };

/** Small seeded random generator, so every visit draws the same set of bolts. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A jagged path from a to b: each pass splits every segment and knocks the midpoint sideways. */
function jagged(a: Point, b: Point, passes: number, roughness: number, rand: () => number): Point[] {
  let pts = [a, b];
  let offset = Math.hypot(b.x - a.x, b.y - a.y) * roughness;
  for (let p = 0; p < passes; p++) {
    const next: Point[] = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const s = pts[i - 1];
      const e = pts[i];
      const len = Math.hypot(e.x - s.x, e.y - s.y) || 1;
      const k = (rand() - 0.5) * 2 * offset;
      next.push({ x: (s.x + e.x) / 2 + (-(e.y - s.y) / len) * k, y: (s.y + e.y) / 2 + ((e.x - s.x) / len) * k }, e);
    }
    pts = next;
    offset *= 0.52;
  }
  return pts;
}

interface Strip {
  points: Point[];
  /** Half-width of the glow, and brightness at the start and the end of the strip. */
  width: number;
  from: number;
  to: number;
}

/** One bolt: a main channel plus thinner branches forking off it and fading out. */
function buildBolt(kind: 'ground' | 'cloud', seed: number): THREE.BufferGeometry {
  const rand = seeded(seed * 7919 + 13);
  const strips: Strip[] = [];
  const start: Point = kind === 'ground' ? { x: (rand() - 0.5) * 0.3, y: 1.1 } : { x: -0.42, y: (rand() - 0.5) * 0.08 };
  const end: Point = kind === 'ground' ? { x: (rand() - 0.5) * 0.4, y: HORIZON_Y } : { x: 0.42, y: (rand() - 0.5) * 0.22 };
  const main = jagged(start, end, 6, 0.16, rand);
  strips.push({ points: main, width: 0.034, from: 1, to: kind === 'ground' ? 0.9 : 0.25 });
  const forks = 3 + Math.floor(rand() * 3);
  for (let f = 0; f < forks; f++) {
    const i = Math.floor((0.12 + rand() * 0.6) * (main.length - 1));
    const at = main[i];
    const ahead = main[Math.min(main.length - 1, i + 6)];
    const heading = Math.atan2(ahead.y - at.y, ahead.x - at.x) + (rand() < 0.5 ? -1 : 1) * (0.35 + rand() * 0.6);
    const length = 0.14 + rand() * 0.3;
    const tip = { x: at.x + Math.cos(heading) * length, y: Math.max(HORIZON_Y, at.y + Math.sin(heading) * length) };
    const branch = jagged(at, tip, 4, 0.2, rand);
    strips.push({ points: branch, width: 0.018, from: 0.6, to: 0 });
    if (rand() < 0.5) {
      const j = Math.floor(branch.length * 0.5);
      const h2 = heading + (rand() - 0.5) * 1.4;
      const twig = jagged(branch[j], { x: branch[j].x + Math.cos(h2) * length * 0.5, y: Math.max(HORIZON_Y, branch[j].y + Math.sin(h2) * length * 0.5) }, 3, 0.2, rand);
      strips.push({ points: twig, width: 0.011, from: 0.35, to: 0 });
    }
  }

  // Each strip becomes a ribbon with mitred corners; `aAcross` runs -1..1 over its width.
  const position: number[] = [];
  const across: number[] = [];
  const bright: number[] = [];
  const index: number[] = [];
  for (const s of strips) {
    const base = position.length / 3;
    const n = s.points.length;
    for (let i = 0; i < n; i++) {
      const prev = s.points[Math.max(0, i - 1)];
      const next = s.points[Math.min(n - 1, i + 1)];
      const len = Math.hypot(next.x - prev.x, next.y - prev.y) || 1;
      const nx = -(next.y - prev.y) / len;
      const ny = (next.x - prev.x) / len;
      const p = s.points[i];
      const b = s.from + (s.to - s.from) * (i / (n - 1));
      position.push(p.x + nx * s.width, p.y + ny * s.width, 0, p.x - nx * s.width, p.y - ny * s.width, 0);
      across.push(1, -1);
      bright.push(b, b);
      if (i > 0) {
        const k = base + i * 2;
        index.push(k - 2, k - 1, k, k - 1, k + 1, k);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('aAcross', new THREE.Float32BufferAttribute(across, 1));
  geo.setAttribute('aBright', new THREE.Float32BufferAttribute(bright, 1));
  geo.setIndex(index);
  return geo;
}

const BOLT_VERT = /* glsl */ `
attribute float aAcross;
attribute float aBright;
varying float vAcross;
varying float vBright;
void main() {
  vAcross = aAcross;
  vBright = aBright;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const BOLT_FRAG = /* glsl */ `
uniform vec3 uCore;
uniform vec3 uGlow;
uniform float uAmount;
varying float vAcross;
varying float vBright;
void main() {
  float d = abs(vAcross);
  // A thin white-hot channel inside a wide red glow.
  float core = exp(-d * d * 160.0);
  float glow = exp(-d * 4.0) * (1.0 - d);
  gl_FragColor = vec4((uCore * core * 3.0 + uGlow * glow * 2.2) * vBright * uAmount, 1.0);
}`;

const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const _q = new THREE.Quaternion().setFromEuler(new THREE.Euler(CAMERA_PITCH, 0, 0));
const _p = new THREE.Vector3();
const DISTANCE = 850; // far behind everything, inside the sky dome

/**
 * Red lightning: a handful of pre-drawn branching bolts, one shown per strike, far behind the
 * scene so the dragon and the character stand out against it. Some run from the clouds to the
 * horizon, some flash sideways inside the clouds. They stay out of the text side of the frame.
 * It also tells the sky where the strike is (`director.flashDir`), so the clouds light up there.
 */
export function Lightning({ director }: { director: Director }) {
  const group = useRef<THREE.Group>(null);
  const mesh = useRef<THREE.Mesh>(null);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const bolts = useMemo(() => {
    const ground: THREE.BufferGeometry[] = [];
    const cloud: THREE.BufferGeometry[] = [];
    for (let i = 0; i < L.bolts; i++) (i % 3 === 2 ? cloud : ground).push(buildBolt(i % 3 === 2 ? 'cloud' : 'ground', i + 1));
    return { ground, cloud };
  }, []);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: BOLT_VERT,
        fragmentShader: BOLT_FRAG,
        uniforms: { uCore: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() }, uAmount: { value: 0 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        fog: false,
      }),
    []
  );
  const core = useMemo(() => new THREE.Color(L.core), []);
  const glow = useMemo(() => new THREE.Color(L.glow), []);
  const state = useRef({ seed: -1, lit: false, big: false });

  useFrame(() => {
    const g = group.current;
    const m = mesh.current;
    if (!g || !m) return;
    const s = state.current;
    const lit = director.flash > 0.004;
    const aspect = size.width / Math.max(1, size.height);
    g.position.copy(camera.position);
    g.quaternion.copy(_q);
    g.scale.setScalar(DISTANCE * TAN_HALF);

    // A new strike: pick a bolt and a place for it.
    if (lit && (!s.lit || director.flashSeed !== s.seed)) {
      s.seed = director.flashSeed;
      s.big = director.flashBig;
      const r = (k: number) => hash(s.seed * 3.17 + k);
      const sideways = !s.big && bolts.cloud.length > 0 && r(1) < 0.35;
      const set = sideways ? bolts.cloud : bolts.ground;
      m.geometry = set[Math.floor(r(2) * set.length) % set.length];
      // Screen units: x runs -aspect..aspect. Everything stays right of the text side.
      const reach = sideways ? 0.45 : 0.3;
      const left = (-1 + 2 * L.keepClearLeft) * aspect + reach;
      const right = aspect * 0.97 - reach * 0.5;
      let x = left + r(3) * Math.max(0, right - left);
      if (s.big) {
        // The landing strike comes down right behind the dragon.
        _p.copy(director.dragonPosition).project(camera);
        x = Math.max(left, _p.x * aspect + (r(4) - 0.5) * 0.15);
      }
      const flip = r(5) < 0.5 ? -1 : 1;
      const big = s.big ? 1.35 : 1;
      m.position.set(x, sideways ? 0.4 + r(6) * 0.4 : 0, -1 / TAN_HALF);
      m.scale.set(flip * (sideways ? 1 : big), 1, 1);
    }
    s.lit = lit;
    m.visible = lit;
    if (!lit) return;
    material.uniforms.uAmount.value = director.flash * L.brightness * (s.big ? L.landingStrike : 1) * director.fadeIn;
    (material.uniforms.uCore.value as THREE.Color).copy(core).lerp(SHADOW_BLUE, director.shadow * 0.5);
    (material.uniforms.uGlow.value as THREE.Color).copy(glow).lerp(SHADOW_BLUE, director.shadow);
    // Point the sky's flash (and the lightning light) at the middle of the bolt.
    director.flashDir
      .set(m.position.x * TAN_HALF, (m.position.y + (m.position.y === 0 ? 0.35 : 0)) * TAN_HALF, -1)
      .applyQuaternion(_q)
      .normalize();
  });

  return (
    <group ref={group}>
      <mesh ref={mesh} material={material} renderOrder={-8} frustumCulled={false} visible={false}>
        <bufferGeometry />
      </mesh>
    </group>
  );
}
