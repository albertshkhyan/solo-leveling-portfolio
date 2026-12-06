import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { HERO } from './hero';
import type { Director } from './director';
import { ARISE_BURST, ariseBurst } from './choreography';
import { UV_VERT } from './glsl';

const B = HERO.character.burst;

/**
 * The burst from his open hand at ARISE: as the summon's Idle_To_Arise ends its thrust (RIG.apex),
 * two rings of light expand from where his palm is, the second a little later and softer, the palm
 * flashes, and sparks fly outward, mostly toward the viewer (ARISE_BURST). It stays where it went
 * off (Character.tsx sets director.ariseBurstAt there), in the world, the rings turned toward the
 * camera. Light added to the drawing and nothing else (as PalmEnergy.tsx: premultiplied, alpha 0).
 * Not drawn for reduced motion.
 */

/** A ring of light at 0.6 of the quad's half-size, with a soft halo, gone well inside the quad's edge. */
const RING_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uWidth;
uniform float uGlow;
varying vec2 vUv;
void main() {
  float d = length(vUv - 0.5) * 2.0 / 0.6;
  float x = (d - 1.0) / uWidth;
  float k = exp(-x * x) + 0.3 * exp(-x * x / 16.0);
  k *= 1.0 - smoothstep(1.45, 1.65, d);
  gl_FragColor = vec4(uColor * uGlow * k * uOpacity, 0.0);
  #include <colorspace_fragment>
}`;

/** The palm's flash: a soft disc, white at its heart. */
const FLASH_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uGlow;
varying vec2 vUv;
void main() {
  float r2 = dot(vUv - 0.5, vUv - 0.5) * 4.0;
  float k = (exp(-r2 * 7.0) + 0.35 * exp(-r2 * 2.5)) * (1.0 - smoothstep(0.75, 1.0, r2));
  gl_FragColor = vec4(mix(uColor, vec3(1.0), exp(-r2 * 30.0)) * uGlow * k * uOpacity, 0.0);
  #include <colorspace_fragment>
}`;

/** Each spark flies out from the palm along its own line, slowed by drag, drifting up and stirred. */
const SPARK_VERT = /* glsl */ `
attribute vec3 aDir;
attribute vec4 aSpark;   // born (s), life (s), speed (m/s), size across (m)
attribute float aSeed;
uniform float uT;
uniform vec3 uOrigin;
uniform vec3 uToCam;
uniform float uScale;    // world units per metre
uniform float uDrag;
uniform float uPx;       // the drawing's pixels per world unit, one unit away
varying float vAlpha;
void main() {
  float age = uT - aSpark.x;
  float a = max(age, 0.0);
  vec3 dir = normalize(aDir * 0.9 + uToCam * 0.6);
  float travel = aSpark.z * (1.0 - exp(-uDrag * a)) / uDrag;
  vec3 stir = vec3(sin(a * 13.0 + aSeed * 40.0), cos(a * 11.0 + aSeed * 30.0), sin(a * 9.0 + aSeed * 20.0)) * 0.04 * a;
  vec3 p = uOrigin + (dir * travel + vec3(0.0, 0.25 * a * a, 0.0) + stir) * uScale;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float u = age / aSpark.y;
  vAlpha = age < 0.0 || u >= 1.0 ? 0.0 : smoothstep(0.0, 0.08, u) * (1.0 - u) * (1.0 - u);
  gl_PointSize = max(1.5, aSpark.w * uScale * uPx / -mv.z);
}`;

const SPARK_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uGlow;
varying float vAlpha;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r2 = dot(d, d);
  if (r2 > 0.25 || vAlpha <= 0.0) discard;
  float disc = 1.0 - smoothstep(0.02, 0.25, r2);
  gl_FragColor = vec4(mix(uColor, vec3(1.0), disc * 0.5) * uGlow * disc * vAlpha, 0.0);
  #include <colorspace_fragment>
}`;

const ADDITIVE = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true, fog: false } as const;

/** The sparks' lines, births, lives, speeds and sizes: a fixed scatter, so every summon bursts the same way. */
function sparkGeometry(n: number): THREE.BufferGeometry {
  let s = 11;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  const S = ARISE_BURST.sparks;
  const dir = new Float32Array(n * 3);
  const spark = new Float32Array(n * 4);
  const seed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const z = 2 * rand() - 1;
    const phi = 2 * Math.PI * rand();
    const r = Math.sqrt(1 - z * z);
    dir.set([r * Math.cos(phi), r * Math.sin(phi), z], i * 3);
    spark.set(
      [
        rand() * S.emitS,
        THREE.MathUtils.lerp(S.life[0], S.life[1], rand()),
        THREE.MathUtils.lerp(S.speed[0], S.speed[1], rand()),
        THREE.MathUtils.lerp(B.sparkSize[0], B.sparkSize[1], rand()),
      ],
      i * 4
    );
    seed[i] = rand();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute('aDir', new THREE.BufferAttribute(dir, 3));
  geo.setAttribute('aSpark', new THREE.BufferAttribute(spark, 4));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  return geo;
}

const _toCam = new THREE.Vector3();
const _tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), THREE.MathUtils.degToRad(B.ringTiltDeg));
const _drawing = new THREE.Vector2();

interface AriseBurstProps {
  director: Director;
  /** How many sparks. */
  count: number;
  reducedMotion: boolean;
}

export function AriseBurst({ director, count, reducedMotion }: AriseBurstProps) {
  const group = useRef<THREE.Group>(null);
  const rings = useRef<(THREE.Mesh | null)[]>([]);
  const flash = useRef<THREE.Mesh>(null);
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const sparks = useMemo(() => sparkGeometry(count), [count]);

  const materials = useMemo(() => {
    const ring = (i: number) =>
      new THREE.ShaderMaterial({
        vertexShader: UV_VERT,
        fragmentShader: RING_FRAG,
        uniforms: {
          uColor: { value: new THREE.Color(B.ringColors[i]) },
          uOpacity: { value: 0 },
          uWidth: { value: B.ringWidths[i] },
          uGlow: { value: B.ringGlow },
        },
        ...ADDITIVE,
      });
    return {
      rings: [ring(0), ring(1)],
      flash: new THREE.ShaderMaterial({
        vertexShader: UV_VERT,
        fragmentShader: FLASH_FRAG,
        uniforms: { uColor: { value: new THREE.Color(B.flashColor) }, uOpacity: { value: 0 }, uGlow: { value: B.flashGlow } },
        ...ADDITIVE,
      }),
      sparks: new THREE.ShaderMaterial({
        vertexShader: SPARK_VERT,
        fragmentShader: SPARK_FRAG,
        uniforms: {
          uT: { value: -1 },
          uOrigin: { value: new THREE.Vector3() },
          uToCam: { value: new THREE.Vector3(0, 0, 1) },
          uScale: { value: 1 },
          uDrag: { value: ARISE_BURST.sparks.drag },
          uPx: { value: 1 },
          uColor: { value: new THREE.Color(B.sparkColor) },
          uGlow: { value: B.sparkGlow },
        },
        ...ADDITIVE,
      }),
    };
  }, []);
  useEffect(() => () => sparks.dispose(), [sparks]);
  useEffect(
    () => () => {
      for (const m of [...materials.rings, materials.flash, materials.sparks]) m.dispose();
    },
    [materials]
  );

  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const at = director.ariseBurstAt;
    const s = at === null ? -1 : director.time - at;
    const state = ariseBurst(s);
    g.visible = state.on && !reducedMotion;
    if (!g.visible) return;

    const P = director.ariseBurstPoint;
    const k = director.ariseBurstScale;

    // The rings, turned toward the camera and a little off square to it.
    state.rings.forEach((ring, i) => {
      const mesh = rings.current[i];
      if (!mesh) return;
      mesh.visible = ring.opacity > 0.002;
      mesh.position.copy(P);
      mesh.quaternion.copy(camera.quaternion).multiply(_tilt);
      mesh.scale.setScalar(Math.max(1e-4, ((2 * ring.radius) / 0.6) * k));
      materials.rings[i].uniforms.uOpacity.value = ring.opacity;
    });

    const f = flash.current;
    if (f) {
      f.visible = state.flash > 0.002;
      f.position.copy(P);
      f.quaternion.copy(camera.quaternion);
      f.scale.setScalar(2 * B.flashRadius * k * (1 + 0.8 * state.flash));
      materials.flash.uniforms.uOpacity.value = state.flash;
    }

    // Sparks are sized in the drawing's pixels: metres through the camera's focal length.
    gl.getDrawingBufferSize(_drawing);
    const persp = camera as THREE.PerspectiveCamera;
    const u = materials.sparks.uniforms;
    u.uT.value = s;
    (u.uOrigin.value as THREE.Vector3).copy(P);
    (u.uToCam.value as THREE.Vector3).copy(_toCam.copy(camera.position).sub(P).normalize());
    u.uScale.value = k;
    u.uPx.value = persp.isPerspectiveCamera ? _drawing.y / (2 * Math.tan(THREE.MathUtils.degToRad(persp.fov) / 2)) : _drawing.y;
  });

  return (
    <group ref={group} visible={false}>
      {materials.rings.map((material, i) => (
        <mesh
          key={i}
          ref={(m) => {
            rings.current[i] = m;
          }}
          material={material}
          frustumCulled={false}
          renderOrder={7}
        >
          <planeGeometry args={[1, 1]} />
        </mesh>
      ))}
      <mesh ref={flash} material={materials.flash} frustumCulled={false} renderOrder={7}>
        <planeGeometry args={[1, 1]} />
      </mesh>
      <points geometry={sparks} material={materials.sparks} frustumCulled={false} renderOrder={7} />
    </group>
  );
}
