import { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { SHADOW_BLUE, type Director } from './director';
import { HERO } from './hero';

const F = HERO.fx.fire;

const FIRE_VERT = /* glsl */ `
attribute float aAge;   // 0 = just born, 1 = dead (also 1 for unused particles)
attribute float aSeed;
attribute float aKind;  // 0 = flame, 1 = smoke
uniform float uSize;
uniform float uProj;
varying float vAge;
varying float vSeed;
varying float vKind;
void main() {
  vAge = aAge;
  vSeed = aSeed;
  vKind = aKind;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  // A tight jet at the mouth that billows as it travels; smoke swells more.
  float grow = mix(0.22 + 1.0 * aAge, 0.5 + 1.6 * aAge, aKind) * (0.7 + 0.6 * aSeed);
  gl_PointSize = aAge >= 1.0 ? 0.0 : max(1.0, uSize * grow * uProj / -mv.z);
}`;

const FIRE_FRAG = /* glsl */ `
uniform vec3 uCore;
uniform vec3 uMid;
uniform vec3 uEdge;
uniform float uBright;
varying float vAge;
varying float vSeed;
varying float vKind;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  if (d > 1.0 || vAge >= 1.0) discard;
  // Ragged, flickering edge instead of a perfect disc.
  float wob = 0.82 + 0.18 * sin(atan(c.y, c.x) * 5.0 + vSeed * 40.0 + vAge * 9.0);
  float soft = 1.0 - smoothstep(0.0, wob, d);
  if (vKind < 0.5) {
    // White-yellow at the mouth → orange → red as it cools, then gone. Added to the picture
    // (alpha 0), so overlapping flames build up to a white-hot core.
    vec3 col = mix(uCore, uMid, smoothstep(0.0, 0.3, vAge));
    col = mix(col, uEdge, smoothstep(0.25, 0.75, vAge));
    float a = soft * soft * (1.0 - smoothstep(0.55, 1.0, vAge)) * smoothstep(0.0, 0.05, vAge);
    gl_FragColor = vec4(col * a * uBright, 0.0);
  } else {
    // Dark smoke: covers what is behind it a little, glowing faintly red while young.
    float a = soft * 0.32 * smoothstep(0.0, 0.2, vAge) * (1.0 - smoothstep(0.5, 1.0, vAge));
    vec3 col = vec3(0.035, 0.012, 0.01) + uEdge * 0.05 * (1.0 - vAge);
    gl_FragColor = vec4(col * a, a);
  }
}`;

const _dir = new THREE.Vector3();
const _side = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _vel = new THREE.Vector3();

/**
 * The dragon's fire: a jet of flame from its mouth while `director.fire` is up, then a little
 * smoke. The stream is carried along with the flying head, its far end lagging a little, so it
 * bends instead of sticking out like a rod. It is aimed forward and down, and never toward the
 * text side of the screen.
 */
export function FireBreath({ director }: { director: Director }) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const N = F.particles;
  const sim = useMemo(
    () => ({
      velocity: new Float32Array(N * 3),
      age: new Float32Array(N).fill(1e3),
      life: new Float32Array(N).fill(1),
      next: 0,
      owed: 0,
      lastMouth: new THREE.Vector3(),
      hasLast: false,
    }),
    [N]
  );
  const points = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAge', new THREE.BufferAttribute(new Float32Array(N).fill(1), 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aKind', new THREE.BufferAttribute(new Float32Array(N), 1).setUsage(THREE.DynamicDrawUsage));
    const seed = new Float32Array(N);
    for (let i = 0; i < N; i++) seed[i] = Math.random();
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const mat = new THREE.ShaderMaterial({
      vertexShader: FIRE_VERT,
      fragmentShader: FIRE_FRAG,
      uniforms: {
        uSize: { value: 1 },
        uProj: { value: 800 },
        uBright: { value: F.brightness },
        uCore: { value: new THREE.Color() },
        uMid: { value: new THREE.Color() },
        uEdge: { value: new THREE.Color() },
      },
      transparent: true,
      depthWrite: false,
      fog: false,
      // Premultiplied: flames add light (alpha 0), smoke covers (alpha > 0), in one draw.
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    const p = new THREE.Points(geo, mat);
    p.visible = false;
    return p;
  }, [N]);
  const core = useMemo(() => new THREE.Color(F.core), []);
  const mid = useMemo(() => new THREE.Color(F.mid), []);
  const edge = useMemo(() => new THREE.Color(F.edge), []);
  const alive = useRef(0);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 1 / 20);
    const fire = F.enabled ? director.fire : 0;
    const smoke = F.enabled ? director.fireSmoke * F.smoke : 0;
    if (fire <= 0 && smoke <= 0 && alive.current === 0) {
      points.visible = false;
      sim.hasLast = false;
      return;
    }
    points.visible = true;
    const span = director.dragonSpan;
    const pos = points.geometry.attributes.position as THREE.BufferAttribute;
    const age = points.geometry.attributes.aAge as THREE.BufferAttribute;
    const kind = points.geometry.attributes.aKind as THREE.BufferAttribute;

    // Aim: where the snout points, flattened, kept off the text side, then tipped downward.
    _dir.copy(director.mouthDir);
    _dir.y = 0;
    if (_dir.x < F.keepRight) _dir.x = F.keepRight;
    _dir.normalize();
    _dir.y = -Math.tan(THREE.MathUtils.degToRad(F.aimDownDeg));
    _dir.normalize();
    _side.crossVectors(_dir, _up).normalize();

    // How far the head moved this frame: the stream travels with it (see below).
    if (sim.hasLast) _vel.subVectors(director.mouth, sim.lastMouth);
    else _vel.set(0, 0, 0);
    sim.lastMouth.copy(director.mouth);
    sim.hasLast = true;

    // Spawn: flames while breathing fire, a thin trail of smoke after.
    sim.owed += (fire * N * 1.15 + (fire > 0 ? 0 : smoke * N * 0.12)) * dt;
    const speed = span * 0.95 * F.reach;
    while (sim.owed >= 1) {
      sim.owed -= 1;
      const i = sim.next;
      sim.next = (i + 1) % N;
      const isSmoke = fire <= 0 || Math.random() < 0.12;
      const spread = (isSmoke ? 0.2 : 0.11) * speed;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * spread;
      const v = speed * (isSmoke ? 0.3 : 0.75 + Math.random() * 0.5) * (fire > 0 ? 1 : 0.25);
      sim.velocity[i * 3] = _dir.x * v + _side.x * Math.cos(a) * r;
      sim.velocity[i * 3 + 1] = _dir.y * v + Math.sin(a) * r;
      sim.velocity[i * 3 + 2] = _dir.z * v + _side.z * Math.cos(a) * r;
      // Start a random part of a frame along, so the jet has no gaps at low frame rates.
      const head = Math.random() * dt;
      pos.setXYZ(
        i,
        director.mouth.x + sim.velocity[i * 3] * head,
        director.mouth.y + sim.velocity[i * 3 + 1] * head,
        director.mouth.z + sim.velocity[i * 3 + 2] * head
      );
      sim.age[i] = 0;
      sim.life[i] = isSmoke ? 1.1 + Math.random() * 0.7 : 0.5 + Math.random() * 0.35;
      kind.setX(i, isSmoke ? 1 : 0);
    }

    // Move: flames slow in the air and curl upward as they cool; smoke rises.
    let count = 0;
    const drag = Math.exp(-2.4 * dt);
    for (let i = 0; i < N; i++) {
      if (sim.age[i] >= sim.life[i]) {
        if (age.getX(i) < 1) age.setX(i, 1);
        continue;
      }
      count++;
      sim.age[i] += dt;
      const k = Math.min(1, sim.age[i] / sim.life[i]);
      const lift = span * (kind.getX(i) > 0.5 ? 0.12 : 0.3 * k);
      sim.velocity[i * 3] *= drag;
      sim.velocity[i * 3 + 1] = sim.velocity[i * 3 + 1] * drag + lift * dt;
      sim.velocity[i * 3 + 2] *= drag;
      // The dragon is flying fast: the stream is carried along with its head, the older and cooler
      // end of it less so, which bends the tail of the flame back.
      const follow = 1 - F.trail * k;
      pos.setXYZ(
        i,
        pos.getX(i) + sim.velocity[i * 3] * dt + _vel.x * follow,
        pos.getY(i) + sim.velocity[i * 3 + 1] * dt + _vel.y * follow,
        pos.getZ(i) + sim.velocity[i * 3 + 2] * dt + _vel.z * follow
      );
      age.setX(i, k);
    }
    alive.current = count;
    pos.needsUpdate = true;
    age.needsUpdate = true;
    kind.needsUpdate = true;

    const u = (points.material as THREE.ShaderMaterial).uniforms;
    const fov = (camera as THREE.PerspectiveCamera).fov ?? 40;
    u.uProj.value = gl.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(fov / 2)));
    u.uSize.value = span * 0.2 * F.size;
    (u.uCore.value as THREE.Color).copy(core).lerp(SHADOW_BLUE, director.shadow);
    (u.uMid.value as THREE.Color).copy(mid).lerp(SHADOW_BLUE, director.shadow);
    (u.uEdge.value as THREE.Color).copy(edge).lerp(SHADOW_BLUE, director.shadow);
  });

  return <primitive object={points} frustumCulled={false} renderOrder={4} />;
}
