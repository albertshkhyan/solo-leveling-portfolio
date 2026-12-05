import { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { SHADOW_BLUE, type Director } from './director';
import { NOISE_GLSL, UV_VERT } from './glsl';
import type { StageRef } from './Ground';
import { HERO } from './hero';

const FX = HERO.fx;
const _dir = new THREE.Vector3();

const RAYS_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uStrength;
varying vec2 vUv;
float hash11(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float bands(float a) {
  float i = floor(a);
  float f = fract(a);
  return mix(hash11(i), hash11(i + 1.0), f * f * (3.0 - 2.0 * f));
}
void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  float a = atan(p.y, p.x);
  // Shafts: wide and narrow spokes that slowly drift against each other.
  float spokes = bands(a * 9.0 + uTime * 0.05) * 0.6 + bands(a * 23.0 - uTime * 0.08) * 0.4;
  spokes = mix(0.3, 1.0, smoothstep(0.15, 0.95, spokes)); // soft shafts, never fully dark between them
  float falloff = exp(-r * 3.2) * (1.0 - smoothstep(0.7, 1.0, r));
  float glow = exp(-r * 9.0) * 0.6;
  gl_FragColor = vec4(uColor * (spokes * falloff + glow) * uStrength, 1.0);
}`;

/**
 * A low sun on the horizon behind where the dragon lands, with long light shafts fanning out of
 * it. Both sit far behind everything, so the dragon's wings and the character cut their shapes out
 * of the light instead of being washed over by it.
 */
export function Sun({ director, stage }: { director: Director; stage: StageRef }) {
  const disc = useRef<THREE.Mesh>(null);
  const rays = useRef<THREE.Mesh>(null);
  const camera = useThree((s) => s.camera);
  const material = useMemo(
    () => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, fog: false, toneMapped: false }),
    []
  );
  const rayMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: UV_VERT,
        fragmentShader: RAYS_FRAG,
        uniforms: { uColor: { value: new THREE.Color() }, uTime: { value: 0 }, uStrength: { value: 0 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      }),
    []
  );
  const warm = useMemo(() => new THREE.Color(FX.sun.color), []);

  useFrame(() => {
    const s = stage.current;
    if (!disc.current || !rays.current || !s) return;
    // Straight behind the landing spot as seen from the camera, turned by azimuthDeg.
    _dir.set(s.landing.x - camera.position.x, 0, s.landing.z - camera.position.z).normalize();
    _dir.applyAxisAngle(THREE.Object3D.DEFAULT_UP, THREE.MathUtils.degToRad(-FX.sun.azimuthDeg));
    _dir.y = Math.tan(THREE.MathUtils.degToRad(FX.sun.elevationDeg));
    const distance = 900; // inside the sky dome
    disc.current.position.copy(camera.position).addScaledVector(_dir, distance);
    disc.current.scale.setScalar(distance * Math.tan(THREE.MathUtils.degToRad(FX.sun.sizeDeg)));
    material.color.copy(warm).lerp(SHADOW_BLUE, director.shadow).multiplyScalar(FX.sun.intensity * director.fadeIn);
    rays.current.position.copy(disc.current.position);
    rays.current.quaternion.copy(camera.quaternion);
    rays.current.scale.setScalar(2 * distance * Math.tan(THREE.MathUtils.degToRad(FX.sun.raysDeg)));
    (rayMaterial.uniforms.uColor.value as THREE.Color).copy(warm).lerp(SHADOW_BLUE, director.shadow);
    rayMaterial.uniforms.uTime.value = director.time;
    rayMaterial.uniforms.uStrength.value = FX.sun.rays * director.fadeIn;
  });

  return (
    <>
      <mesh ref={rays} material={rayMaterial} renderOrder={-9} frustumCulled={false}>
        <planeGeometry args={[1, 1]} />
      </mesh>
      <mesh ref={disc} material={material} renderOrder={-8} frustumCulled={false}>
        <sphereGeometry args={[1, 24, 16]} />
      </mesh>
    </>
  );
}

const CRACK_FRAG = /* glsl */ `
uniform float uHeat;
uniform float uSeed;
uniform vec3 uHot;
uniform vec3 uCool;
varying vec2 vUv;
vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
// Distance to the nearest Voronoi cell border: thin, branching lines that read as fractures.
float crackDistance(vec2 x) {
  vec2 n = floor(x);
  vec2 f = fract(x);
  vec2 mg, mr;
  float md = 8.0;
  for (int j = -1; j <= 1; j++)
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 r = g + hash22(n + g + uSeed) - f;
      float d = dot(r, r);
      if (d < md) { md = d; mr = r; mg = g; }
    }
  md = 8.0;
  for (int j = -2; j <= 2; j++)
    for (int i = -2; i <= 2; i++) {
      vec2 g = mg + vec2(float(i), float(j));
      vec2 r = g + hash22(n + g + uSeed) - f;
      if (dot(mr - r, mr - r) > 1e-5) md = min(md, dot(0.5 * (mr + r), normalize(r - mr)));
    }
  return md;
}
void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  // Big plates near the impact, finer breaks further out; nothing past the rim.
  float coarse = crackDistance(p * 3.2);
  float fine = crackDistance(p * 7.5 + 11.0);
  float line = (1.0 - smoothstep(0.0, 0.035, coarse)) + (1.0 - smoothstep(0.0, 0.03, fine)) * 0.45 * smoothstep(0.15, 0.6, r);
  float reach = 1.0 - smoothstep(0.35, 1.0, r + (hash22(floor(p * 3.2)).x - 0.5) * 0.35);
  float core = 1.0 - smoothstep(0.0, 0.5, r);
  // The centre stays hot longest; the outer cracks cool first.
  float heat = uHeat * mix(0.55, 1.35, core);
  vec3 col = mix(uCool, uHot, clamp(heat, 0.0, 1.0)) * heat;
  float a = line * reach;
  gl_FragColor = vec4(col * a, a * clamp(heat, 0.0, 1.0));
}`;

/** Glowing fractures in the ground where the dragon came down; they cool and fade. */
export function GroundCracks({ director, stage }: { director: Director; stage: StageRef }) {
  const mesh = useRef<THREE.Mesh>(null);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: UV_VERT,
        fragmentShader: CRACK_FRAG,
        uniforms: {
          uHeat: { value: 0 },
          uSeed: { value: Math.random() * 50 },
          uHot: { value: new THREE.Color(3.2, 1.3, 0.35) },
          uCool: { value: new THREE.Color(1.1, 0.12, 0.04) },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    []
  );
  const hot = useMemo(() => new THREE.Color(3.2, 1.3, 0.35), []);
  const hotShadow = useMemo(() => new THREE.Color(0.6, 1.4, 3.2), []);

  useFrame(() => {
    const m = mesh.current;
    const s = stage.current;
    if (!m || !s) return;
    const t = director.impactTime < 0 ? -1 : director.time - director.impactTime;
    // A white-hot flash at the impact, then a slow cooling.
    const heat = t < 0 ? 0 : FX.cracks.glow * (0.35 + 0.65 * Math.exp(-t * 3)) * Math.max(0, 1 - t / FX.cracks.coolSeconds) ** 1.5;
    m.visible = heat > 0.003;
    if (!m.visible) return;
    // Under the feet, where it actually stands (not the centre of the spread wings).
    m.position.set(s.landing.x, s.groundY + 0.03, s.landing.z);
    m.scale.setScalar(director.footprint * FX.cracks.size);
    material.uniforms.uHeat.value = heat;
    (material.uniforms.uHot.value as THREE.Color).copy(hot).lerp(hotShadow, director.shadow);
  });

  return (
    <mesh ref={mesh} rotation-x={-Math.PI / 2} material={material} visible={false} renderOrder={2}>
      <planeGeometry args={[1, 1]} />
    </mesh>
  );
}

const BREATH_VERT = /* glsl */ `
attribute float aSeed;
attribute float aKind; // 0 = hot vapour, 1 = ember
uniform float uPhase;  // seconds since this breath's exhale began
uniform vec3 uOrigin;
uniform vec3 uDir;
uniform float uScale;
uniform float uProj;
uniform float uAmount;
varying float vAlpha;
varying float vKind;
void main() {
  float s2 = fract(aSeed * 7.31);
  float s3 = fract(aSeed * 13.7);
  float local = uPhase - aSeed * 0.7;
  float life = mix(1.1, 0.8, aKind) + s2 * 0.9;
  float t = clamp(local, 0.0, life);
  vec3 side = normalize(cross(uDir, vec3(0.0, 1.0, 0.0)));
  // Out of the nostrils and forward, slowing, then curling up as it thins.
  vec3 p = uOrigin
    + uDir * uScale * (0.55 + s2 * 0.5) * (1.0 - exp(-2.2 * t)) / 2.2
    + side * uScale * (s3 - 0.5) * (0.12 + 0.3 * t)
    + vec3(0.0, 1.0, 0.0) * uScale * (0.1 + 0.25 * s2) * t * t;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float size = aKind < 0.5 ? uScale * (0.06 + 0.22 * t) : uScale * 0.018 * (0.6 + s3);
  gl_PointSize = max(1.5, size * uProj / -mv.z);
  float alive = step(0.0, local) * step(local, life);
  vAlpha = alive * smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(life * 0.35, life, t)) * uAmount;
  vKind = aKind;
}`;

const BREATH_FRAG = /* glsl */ `
uniform vec3 uVapour;
uniform vec3 uEmber;
varying float vAlpha;
varying float vKind;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float soft = 1.0 - smoothstep(0.0, 1.0, d);
  vec3 col = vKind < 0.5 ? uVapour * soft * 0.16 : uEmber * (1.0 + soft * 2.0);
  gl_FragColor = vec4(col, (vKind < 0.5 ? soft : soft * soft) * vAlpha);
}`;

/** Hot vapour and a few embers from the nostrils on every breath out, once the dragon has settled. */
export function BreathEmbers({ director }: { director: Director }) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const points = useMemo(() => {
    const n = FX.breath.particles;
    const seed = new Float32Array(n);
    const kind = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      seed[i] = Math.random();
      kind[i] = i < n * 0.65 ? 0 : 1;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    geo.setAttribute('aKind', new THREE.BufferAttribute(kind, 1));
    const mat = new THREE.ShaderMaterial({
      vertexShader: BREATH_VERT,
      fragmentShader: BREATH_FRAG,
      uniforms: {
        uPhase: { value: 0 },
        uOrigin: { value: new THREE.Vector3() },
        uDir: { value: new THREE.Vector3(0, 0, 1) },
        uScale: { value: 1 },
        uProj: { value: 800 },
        uAmount: { value: 0 },
        uVapour: { value: new THREE.Color(1.0, 0.32, 0.16) },
        uEmber: { value: new THREE.Color(2.4, 0.9, 0.25) },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    return new THREE.Points(geo, mat);
  }, []);
  const vapour = useMemo(() => new THREE.Color(1.0, 0.32, 0.16), []);
  const ember = useMemo(() => new THREE.Color(2.4, 0.9, 0.25), []);

  useFrame(() => {
    const u = (points.material as THREE.ShaderMaterial).uniforms;
    const amount = director.idle * FX.breath.strength * (1 - director.roar);
    points.visible = amount > 0.01;
    if (!points.visible) return;
    const period = HERO.idle.period;
    const t = director.time + director.introOffset;
    // The chest is fullest half-way through the cycle; the breath out starts there.
    u.uPhase.value = (((t - period / 2) % period) + period) % period;
    (u.uOrigin.value as THREE.Vector3).copy(director.mouth);
    (u.uDir.value as THREE.Vector3).copy(director.mouthDir);
    u.uScale.value = director.dragonSpan / 60;
    const fov = (camera as THREE.PerspectiveCamera).fov ?? 40;
    u.uProj.value = gl.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(fov / 2)));
    u.uAmount.value = amount;
    (u.uVapour.value as THREE.Color).copy(vapour).lerp(SHADOW_BLUE, director.shadow);
    (u.uEmber.value as THREE.Color).copy(ember).lerp(SHADOW_BLUE, director.shadow);
  });

  return <primitive object={points} frustumCulled={false} renderOrder={5} />;
}

const FEET_MIST_FRAG = /* glsl */ `
uniform float uTime;
uniform float uOpacity;
uniform vec3 uColor;
varying vec2 vUv;
${NOISE_GLSL}
void main() {
  // Thick along the ground, thinning upward and toward the sides.
  float up = 1.0 - smoothstep(0.0, 1.0, vUv.y);
  float side = 1.0 - smoothstep(0.25, 0.5, abs(vUv.x - 0.5));
  vec2 p = vUv * vec2(3.0, 1.2) + vec2(uTime * 0.035, 0.0);
  float n = fbm(p + fbm(p * 1.8 - uTime * 0.025) * 1.1);
  float a = up * up * side * smoothstep(0.15, 0.8, n + up * 0.45) * uOpacity;
  gl_FragColor = vec4(uColor * (0.75 + n * 0.5), a);
}`;

const FEET_MIST_RED = new THREE.Color(0.3, 0.05, 0.04);
const FEET_MIST_SHADOW = new THREE.Color(0.05, 0.07, 0.2);

/** A bank of mist just in front of the dragon's feet, so the legs rise out of it. */
export function FeetMist({ director, stage }: { director: Director; stage: StageRef }) {
  const mesh = useRef<THREE.Mesh>(null);
  const camera = useThree((s) => s.camera);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: UV_VERT,
        fragmentShader: FEET_MIST_FRAG,
        uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 }, uColor: { value: new THREE.Color() } },
        transparent: true,
        depthWrite: false,
        fog: false,
      }),
    []
  );

  useFrame(() => {
    const m = mesh.current;
    const s = stage.current;
    if (!m || !s || FX.feetMist.opacity <= 0) return;
    const width = director.footprint * 2.2;
    // Up to its knees (`height` of its chest's height above the ground), thinning out on the way:
    // sized by the footprint it rose over the legs of the dragon standing far back, and washed them out.
    const height = Math.max(0, s.landing.y - s.groundY) * FX.feetMist.height;
    // Just in front of the feet (toward the camera), standing on the ground.
    _dir.set(camera.position.x - s.landing.x, 0, camera.position.z - s.landing.z).normalize();
    m.position.set(s.landing.x, s.groundY + height * 0.5, s.landing.z).addScaledVector(_dir, director.footprint * 0.45);
    m.quaternion.copy(camera.quaternion);
    m.scale.set(width, height, 1);
    material.uniforms.uTime.value = director.time;
    // Thickest once it has landed; the landing blast and the wings thin it for a moment.
    const landed = director.impactTime >= 0 || director.introSkipped || director.idle > 0 ? 1 : 0;
    material.uniforms.uOpacity.value = FX.feetMist.opacity * director.fadeIn * landed * (1 - 0.5 * Math.min(1, director.gust));
    (material.uniforms.uColor.value as THREE.Color).copy(FEET_MIST_RED).lerp(FEET_MIST_SHADOW, director.shadow);
  });

  return (
    <mesh ref={mesh} material={material} renderOrder={3} frustumCulled={false}>
      <planeGeometry args={[1, 1]} />
    </mesh>
  );
}
