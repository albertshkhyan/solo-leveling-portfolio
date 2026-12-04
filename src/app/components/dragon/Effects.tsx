import { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { EMBER_RED, KAMISH_RED, SHADOW_BLUE, SHADOW_VIOLET, type Director } from './director';
import { UV_VERT } from './glsl';
import { CAMERA_PITCH, CAMERA_Z } from './layout';
import { HERO } from './hero';
import { INTRO, impactEnvelope, introDolly } from './choreography';
import type { StageRef } from './Ground';

/** Matches the sky's horizon band so distant ground dissolves into it. */
const LIGHTS = HERO.lights;
const linear = (hex: string) => new THREE.Color().setStyle(hex, THREE.LinearSRGBColorSpace);
const FOG_RED = linear(LIGHTS.fog);
const FOG_SHADOW = new THREE.Color(0.03, 0.05, 0.14);
const HEMI_RED = linear(LIGHTS.hemiSky);
const RIM_A = new THREE.Color(LIGHTS.rimA);
const RIM_B = new THREE.Color(LIGHTS.rimB);
const HEMI_SHADOW = new THREE.Color(0.12, 0.16, 0.36);

/** Fog, the light rig, lightning, and the camera's handheld shake. */
export function Atmosphere({ director, reducedMotion }: { director: Director; reducedMotion: boolean }) {
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const fog = useMemo(() => new THREE.FogExp2(FOG_RED.getHex(), LIGHTS.fogDensity), []);
  const key = useRef<THREE.DirectionalLight>(null);
  const lightning = useRef<THREE.DirectionalLight>(null);
  const rimA = useRef<THREE.DirectionalLight>(null);
  const rimB = useRef<THREE.DirectionalLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);

  useFrame(({ clock }) => {
    if (scene.fog !== fog) scene.fog = fog;
    const { flash, shadow, shake, fadeIn } = director;
    fog.color.copy(FOG_RED).lerp(FOG_SHADOW, shadow).multiplyScalar(fadeIn);
    if (lightning.current) {
      lightning.current.intensity = flash * 7;
      lightning.current.position.copy(director.flashDir).multiplyScalar(50);
    }
    // A shadow soldier is lit mostly by its own rim: dim the warm key as it turns.
    if (key.current) key.current.intensity = (LIGHTS.keyIntensity - shadow * 1.4) * fadeIn;
    if (rimA.current) {
      rimA.current.color.copy(RIM_A).lerp(SHADOW_VIOLET, shadow);
      rimA.current.intensity = LIGHTS.rimAIntensity * fadeIn;
    }
    if (rimB.current) {
      rimB.current.color.copy(RIM_B).lerp(SHADOW_BLUE, shadow);
      rimB.current.intensity = LIGHTS.rimBIntensity * fadeIn;
    }
    if (hemi.current) {
      hemi.current.color.copy(HEMI_RED).lerp(HEMI_SHADOW, shadow);
      hemi.current.intensity = LIGHTS.hemiIntensity * fadeIn;
    }

    // Handheld shake: layered sines read as organic, unlike random jitter.
    const t = clock.elapsedTime;
    const amp = reducedMotion ? 0 : shake;
    // Dolly: back and in over the entrance, a kick from the touchdown, a lean into each roar and
    // into the charge before a summon.
    const C = HERO.camera;
    const introT = director.time + director.introOffset;
    const landed = director.impactTime >= 0 ? impactEnvelope(INTRO.landAt + director.time - director.impactTime) : 0;
    const dolly = reducedMotion
      ? 0
      : (director.introSkipped ? 0 : C.introPullBack * introDolly(introT)) +
        C.impactKick * landed -
        C.roarPushIn * director.roar -
        HERO.charge.pushIn * director.charge;
    const drift = reducedMotion ? 0 : C.drift;
    camera.position.set(
      Math.sin(t * 47) * amp + Math.sin(t * 13) * amp * 0.6 + Math.sin(t * 0.23) * drift,
      Math.sin(t * 53 + 1) * amp + Math.sin(t * 0.35) * drift * 0.7,
      CAMERA_Z + dolly
    );
    camera.rotation.set(CAMERA_PITCH + Math.sin(t * 31) * amp * 0.004, 0, Math.sin(t * 23) * amp * 0.003);
  });

  return (
    <>
      <hemisphereLight ref={hemi} args={[LIGHTS.hemiSky, LIGHTS.hemiGround, LIGHTS.hemiIntensity]} />
      {/* Warm key from above the camera; rim lights from the burning horizon behind the dragon. */}
      <directionalLight ref={key} position={LIGHTS.keyPosition} intensity={LIGHTS.keyIntensity} color={LIGHTS.key} />
      <directionalLight ref={rimA} position={LIGHTS.rimAPosition} intensity={LIGHTS.rimAIntensity} />
      <directionalLight ref={rimB} position={LIGHTS.rimBPosition} intensity={LIGHTS.rimBIntensity} />
      <directionalLight ref={lightning} position={[-10, 40, -40]} intensity={0} color="#ff8a78" />
    </>
  );
}

const EMBER_VERT = /* glsl */ `
attribute float aSeed;
uniform float uTime;
uniform float uSize;
uniform float uProj;
uniform float uGround;
uniform vec3 uDragon;
uniform float uGust;
varying float vAlpha;
void main() {
  vec3 p = position;
  float t = uTime * (0.1 + aSeed * 0.18) + aSeed * 10.0;
  float height = 26.0;
  p.y = uGround + mod(p.y + t * 3.0, height);
  p.x += sin(t * 1.7 + aSeed * 20.0) * 1.2 + sin(uTime * 0.3) * 0.8;
  p.z += cos(t * 1.3 + aSeed * 13.0) * 1.2;
  // Wing gusts blow the embers away from the dragon.
  vec3 away = p - uDragon;
  float near = 1.0 - smoothstep(0.0, 40.0, length(away));
  p += normalize(away + vec3(0.0, 2.0, 0.0)) * uGust * near * 6.0;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(1.5, uSize * (0.35 + aSeed) * uProj / -mv.z);
  float h = (p.y - uGround) / height;
  float flicker = 0.55 + 0.45 * sin(uTime * 7.0 + aSeed * 50.0);
  vAlpha = smoothstep(0.0, 0.08, h) * (1.0 - smoothstep(0.6, 1.0, h)) * flicker;
}`;

const EMBER_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d);
  gl_FragColor = vec4(uColor * (1.5 + a), a * a * vAlpha * uOpacity);
}`;

/** Drifting embers across the battlefield: red for Kamish, blue motes after ARISE. */
export function Embers({ director, stage, count }: { director: Director; stage: StageRef; count: number }) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const { geometry, material } = useMemo(() => {
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 70;
      positions[i * 3 + 1] = Math.random() * 26;
      positions[i * 3 + 2] = -45 + Math.random() * 50;
      seeds[i] = Math.random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    const mat = new THREE.ShaderMaterial({
      vertexShader: EMBER_VERT,
      fragmentShader: EMBER_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uSize: { value: 0.09 },
        uProj: { value: 800 },
        uGround: { value: -4 },
        uDragon: { value: new THREE.Vector3() },
        uGust: { value: 0 },
        uOpacity: { value: 0.9 },
        uColor: { value: EMBER_RED.clone() },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    return { geometry: geo, material: mat };
  }, [count]);

  useFrame(() => {
    const u = material.uniforms;
    const fov = (camera as THREE.PerspectiveCamera).fov;
    u.uTime.value = director.time;
    u.uProj.value = gl.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(fov / 2)));
    u.uGround.value = stage.current?.groundY ?? -4;
    (u.uDragon.value as THREE.Vector3).copy(director.dragonPosition);
    u.uGust.value = THREE.MathUtils.lerp(u.uGust.value, director.gust, 0.08);
    u.uOpacity.value = 0.9 * director.fadeIn;
    // Embers flare up in the light of each strike.
    (u.uColor.value as THREE.Color)
      .copy(EMBER_RED)
      .lerp(SHADOW_BLUE, director.shadow)
      .multiplyScalar(1 + director.flash * HERO.storm.lightning.emberBoost);
  });

  return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={5} />;
}

const RING_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uProgress;
varying vec2 vUv;
void main() {
  float d = length(vUv - 0.5) * 2.0;
  float r = 0.15 + uProgress * 0.85;
  float w = 0.02 + 0.05 * (1.0 - uProgress);
  float a = smoothstep(r - w, r, d) * (1.0 - smoothstep(r, r + w * 0.5, d));
  a *= smoothstep(0.0, 0.08, uProgress) * (1.0 - uProgress) * (1.0 - uProgress);
  gl_FragColor = vec4(uColor * 2.5, a);
}`;

/** Roar ring diameter as a fraction of the flight wingspan (≈ the landed dragon's width). */
const RING_SPAN = 0.45;

/** Air-burst ring each time the dragon roars, billboarded at its head. */
export function RoarShockwave({ director }: { director: Director }) {
  const ring = useRef<THREE.Mesh>(null);
  const state = useRef({ id: 0, start: -10 });
  const camera = useThree((s) => s.camera);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: UV_VERT,
        fragmentShader: RING_FRAG,
        uniforms: { uColor: { value: KAMISH_RED.clone() }, uProgress: { value: 1 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      }),
    []
  );

  useFrame(() => {
    const { dragonPosition, shadow, time, dragonSpan } = director;
    if (director.roarId !== state.current.id) state.current = { id: director.roarId, start: time + 0.18 };
    if (!ring.current) return;
    const p = (time - state.current.start) / 1.3;
    ring.current.visible = p > 0 && p < 1;
    // dragonSpan is the fully spread flight wingspan; landed with the wings ~60% open the dragon
    // is about 0.45 of that wide. Keeping the ring that size keeps it inside the space the layout
    // gave the dragon, so it never sweeps over the hero text.
    ring.current.position.set(dragonPosition.x, dragonPosition.y + dragonSpan * 0.1, dragonPosition.z + 1);
    ring.current.quaternion.copy(camera.quaternion);
    ring.current.scale.setScalar(dragonSpan * RING_SPAN);
    material.uniforms.uProgress.value = THREE.MathUtils.clamp(p, 0, 1);
    (material.uniforms.uColor.value as THREE.Color).copy(KAMISH_RED).lerp(SHADOW_BLUE, shadow);
  });

  return (
    <mesh ref={ring} material={material} visible={false} renderOrder={6}>
      <planeGeometry args={[1, 1]} />
    </mesh>
  );
}
