import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { HERO } from './hero';
import type { Director } from './director';
import { SYSTEM_OPEN, systemOpen } from './choreography';

const S = HERO.character.system;
const E = S.energy;

/**
 * The shadow's energy, gathering at his palm when the System is called up (SYSTEM_OPEN): motes of
 * cyan, blue and violet spiral in from all around his hand into a swirl over the palm, two rings close
 * in around it and turn, and a core of light swells there; it keeps swirling while the System is open
 * and fades when it closes. In the palm's own frame (y out of the palm: HERO.character.system.facing),
 * inside his group, so it scales and turns with him. Drawn additively, brightest over the bloom's
 * threshold.
 */

const MOTE_VERT = /* glsl */ `
uniform float uTime;
uniform float uGather;
uniform float uShow;
uniform float uReach;
uniform float uSwirl;
uniform float uSize;
uniform float uScale;
attribute float aSeed;
attribute float aAngle;
attribute float aRadius;
attribute float aRise;
varying float vAlpha;
varying float vTint;
void main() {
  // Each arrives in its turn: the first a third of the way through the gathering, the last at its end.
  float g = clamp((uGather - aSeed * 0.45) / 0.55, 0.0, 1.0);
  float e = g * g * (3.0 - 2.0 * g);
  float a = aAngle + uTime * (1.1 + 0.9 * aRadius) + (1.0 - e) * (1.0 - e) * 5.0;
  float r = mix(uReach * (0.45 + 0.55 * aRadius), uSwirl * (0.3 + 0.7 * aRadius), e);
  // Out of the palm's plane: from all around his hand while gathering, then a low swirl over it.
  float h = mix((aRise - 0.4) * uReach * 0.9, 0.015 + 0.07 * aRise + 0.012 * sin(uTime * 3.0 + aSeed * 20.0), e);
  vec3 p = vec3(cos(a) * r, h, sin(a) * r);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float metres = length(modelViewMatrix[1].xyz);
  gl_PointSize = uSize * metres * (0.55 + 0.9 * aRadius) * uScale / -mv.z;
  float twinkle = 0.6 + 0.4 * sin(uTime * 9.0 + aSeed * 40.0);
  vAlpha = uShow * smoothstep(0.0, 0.2, uGather) * smoothstep(0.0, 0.15, g + 0.05) * twinkle;
  vTint = aSeed;
  gl_Position = projectionMatrix * mv;
}`;

const MOTE_FRAG = /* glsl */ `
uniform vec3 uCyan;
uniform vec3 uBlue;
uniform vec3 uViolet;
uniform float uGlow;
varying float vAlpha;
varying float vTint;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r2 = dot(d, d);
  if (r2 > 0.25) discard;
  float disc = 1.0 - smoothstep(0.02, 0.25, r2);
  vec3 col = vTint < 0.4 ? uCyan : vTint < 0.7 ? uBlue : uViolet;
  gl_FragColor = vec4(col * uGlow * disc * vAlpha, 0.0);
  #include <colorspace_fragment>
}`;

const RING_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/** A ring in the palm's plane: three arcs with gaps between them, turning, ticked like a seal, in a haze of its own light. */
const RING_FRAG = /* glsl */ `
uniform float uTime;
uniform float uSpeed;
uniform float uAlpha;
uniform float uGlow;
uniform vec3 uColor;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float a = atan(p.y, p.x) + uTime * uSpeed;
  float arcs = smoothstep(0.15, 0.55, 0.5 + 0.5 * sin(a * 3.0));
  float line = exp(-pow((r - 0.82) / 0.03, 2.0)) * (0.35 + 0.65 * arcs);
  float halo = exp(-pow((r - 0.82) / 0.14, 2.0)) * 0.3;
  float ticks = step(0.86, fract(a * 24.0 / 6.2832)) * exp(-pow((r - 0.93) / 0.025, 2.0)) * arcs;
  float k = (line + halo + ticks * 0.8) * uAlpha;
  gl_FragColor = vec4(uColor * uGlow * k, 0.0);
  #include <colorspace_fragment>
}`;

const CORE_VERT = /* glsl */ `
uniform float uSize;
uniform float uScale;
void main() {
  vec4 mv = modelViewMatrix * vec4(0.0, 0.03, 0.0, 1.0);
  float metres = length(modelViewMatrix[1].xyz);
  gl_PointSize = uSize * metres * uScale / -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const CORE_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
uniform float uGlow;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r2 = dot(d, d) * 4.0;
  if (r2 > 1.0) discard;
  float k = exp(-r2 * 7.0) + 0.35 * exp(-r2 * 2.0);
  gl_FragColor = vec4(mix(uColor, vec3(1.0), exp(-r2 * 30.0)) * uGlow * k * uAlpha, 0.0);
  #include <colorspace_fragment>
}`;

// Light added to the drawing and nothing else: its colour (premultiplied: One, One), and alpha 0, so
// a ring's square leaves the drawing's alpha as it was (with alpha written, the square showed dark).
const ADDITIVE = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, premultipliedAlpha: true, fog: false } as const;
const UP = new THREE.Vector3(0, 1, 0);

/** The motes' starting places: a fixed scatter, so every opening gathers the same way. */
function moteGeometry(n: number): THREE.BufferGeometry {
  let s = 7;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  const seed = new Float32Array(n);
  const angle = new Float32Array(n);
  const radius = new Float32Array(n);
  const rise = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    seed[i] = rand();
    angle[i] = rand() * Math.PI * 2;
    radius[i] = rand();
    rise[i] = rand();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  g.setAttribute('aAngle', new THREE.BufferAttribute(angle, 1));
  g.setAttribute('aRadius', new THREE.BufferAttribute(radius, 1));
  g.setAttribute('aRise', new THREE.BufferAttribute(rise, 1));
  return g;
}

interface PalmEnergyProps {
  director: Director;
  reducedMotion: boolean;
}

export function PalmEnergy({ director, reducedMotion }: PalmEnergyProps) {
  const root = useRef<THREE.Group>(null);
  const ringA = useRef<THREE.Mesh>(null);
  const ringB = useRef<THREE.Mesh>(null);
  // How shown it is (fading in at the click, out when closed), and how far it had gathered.
  const show = useRef(0);
  const gathered = useRef(0);

  const facing = useMemo(() => new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(...S.facing).normalize()), []);
  const motes = useMemo(() => moteGeometry(E.motes), []);
  const core = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
    return g;
  }, []);
  const materials = useMemo(() => {
    const cyan = new THREE.Color(E.cyan);
    const blue = new THREE.Color(E.blue);
    const violet = new THREE.Color(E.violet);
    const ring = (color: THREE.Color, speed: number) =>
      new THREE.ShaderMaterial({
        vertexShader: RING_VERT,
        fragmentShader: RING_FRAG,
        uniforms: { uTime: { value: 0 }, uSpeed: { value: speed }, uAlpha: { value: 0 }, uGlow: { value: E.glow * 0.8 }, uColor: { value: color } },
        side: THREE.DoubleSide,
        ...ADDITIVE,
      });
    return {
      motes: new THREE.ShaderMaterial({
        vertexShader: MOTE_VERT,
        fragmentShader: MOTE_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uGather: { value: 0 },
          uShow: { value: 0 },
          uReach: { value: E.reach },
          uSwirl: { value: E.swirl },
          uSize: { value: E.size },
          uScale: { value: 1 },
          uCyan: { value: cyan },
          uBlue: { value: blue },
          uViolet: { value: violet },
          uGlow: { value: E.glow },
        },
        ...ADDITIVE,
      }),
      ringA: ring(cyan, 0.9),
      ringB: ring(violet, -0.6),
      core: new THREE.ShaderMaterial({
        vertexShader: CORE_VERT,
        fragmentShader: CORE_FRAG,
        uniforms: { uSize: { value: E.core }, uScale: { value: 1 }, uColor: { value: cyan.clone().lerp(blue, 0.3) }, uAlpha: { value: 0 }, uGlow: { value: E.glow } },
        ...ADDITIVE,
      }),
    };
  }, []);
  useEffect(
    () => () => {
      motes.dispose();
      core.dispose();
      for (const m of Object.values(materials)) m.dispose();
    },
    [motes, core, materials]
  );

  useFrame(({ size, camera, viewport }, delta) => {
    const g = root.current;
    if (!g) return;
    const at = director.systemOpenAt;
    const open = at !== null;
    const state = open ? systemOpen(reducedMotion ? SYSTEM_OPEN.gather[1] : director.time - at) : null;
    if (state) gathered.current = state.gather;
    const fadeS = open ? 0.15 : SYSTEM_OPEN.fadeS;
    show.current = reducedMotion ? (open ? 1 : 0) : THREE.MathUtils.damp(show.current, open ? 1 : 0, 4.6 / fadeS, Math.min(delta, 0.1));
    if (show.current < 0.002) {
      g.visible = false;
      return;
    }
    g.visible = true;
    const t = reducedMotion ? 0 : director.time;
    const gather = gathered.current;
    const e = gather * gather * (3 - 2 * gather);
    // Points are sized in the drawing's pixels: metres through the camera's focal length (in those pixels).
    const persp = camera as THREE.PerspectiveCamera;
    const drawing = size.height * viewport.dpr;
    const pxPerUnit = persp.isPerspectiveCamera ? drawing / (2 * Math.tan(THREE.MathUtils.degToRad(persp.fov) / 2)) : drawing;
    const m = materials;
    m.motes.uniforms.uTime.value = t;
    m.motes.uniforms.uGather.value = gather;
    m.motes.uniforms.uShow.value = show.current;
    m.motes.uniforms.uScale.value = pxPerUnit;
    m.core.uniforms.uScale.value = pxPerUnit;
    m.core.uniforms.uAlpha.value = show.current * e * (0.85 + 0.15 * Math.sin(t * 4.1));
    m.core.uniforms.uSize.value = E.core * (0.6 + 0.6 * e);
    // The rings close in from twice their size as the energy gathers, and turn.
    for (const [mesh, mat, radius] of [
      [ringA.current, m.ringA, E.rings[0]],
      [ringB.current, m.ringB, E.rings[1]],
    ] as const) {
      if (!mesh) continue;
      mesh.scale.setScalar((radius / 0.82) * 2 * THREE.MathUtils.lerp(2, 1, e));
      mat.uniforms.uTime.value = t;
      mat.uniforms.uAlpha.value = show.current * e;
    }
  });

  return (
    <group ref={root} quaternion={facing} visible={false}>
      <points geometry={motes} material={materials.motes} frustumCulled={false} renderOrder={3} />
      <points geometry={core} material={materials.core} frustumCulled={false} renderOrder={3} />
      <mesh ref={ringA} material={materials.ringA} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} frustumCulled={false} renderOrder={3}>
        <planeGeometry args={[1, 1]} />
      </mesh>
      <mesh ref={ringB} material={materials.ringB} rotation={[-Math.PI / 2 + 0.28, 0, 0]} position={[0, 0.05, 0]} frustumCulled={false} renderOrder={3}>
        <planeGeometry args={[1, 1]} />
      </mesh>
    </group>
  );
}
