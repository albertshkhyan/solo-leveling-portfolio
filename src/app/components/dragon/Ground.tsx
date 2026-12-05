import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { INTRO, impactEnvelope } from './choreography';
import { HERO, HERO_LOOK } from './hero';
import { EMBER_RED, KAMISH_RED, SHADOW_BLUE, type Director } from './director';
import { NOISE_GLSL, UV_VERT } from './glsl';
import type { Stage } from './layout';

export interface StageRef {
  current: Stage | null;
}

/** World-size → pixel-size factor for gl_PointSize, given the drawing buffer height. */
function projScale(camera: THREE.Camera, bufferHeight: number): number {
  const fov = (camera as THREE.PerspectiveCamera).fov ?? 40;
  return bufferHeight / (2 * Math.tan(THREE.MathUtils.degToRad(fov / 2)));
}

const GROUND_SIZE = 2400;
const FLOOR = HERO.env.floor;

/**
 * The ground's material: dark stone, the floor tile repeated over it (once it has loaded), and the
 * cracks painted into the tile glowing cyan: found by their colour (red well above green), since
 * the download's emission map is empty. Over it, puddles of wet stone (a noise pattern in world
 * metres): darker and glossy, so the rim lights glint in them, catching the sky at a grazing angle
 * and the blurred glow of the cracks nearby. `userData.glow` is the cracks' strength, set each frame.
 */
function createFloorMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: '#0a0d1a', roughness: 0.97, metalness: 0 });
  const W = FLOOR.wet;
  const uniforms = {
    uEmberGlow: { value: 0 },
    uGlowColor: { value: new THREE.Color(FLOOR.glowColor) },
    uWetLo: { value: 1 - W.coverage },
    uWetScale: { value: W.scale },
    uGloss: { value: W.gloss },
    uSheen: { value: W.sheen },
    uSheenColor: { value: new THREE.Color(W.sheenColor) },
    uCrackWet: { value: W.crackGlow },
  };
  m.userData.glow = uniforms.uEmberGlow;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFloorWorld;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvFloorWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uEmberGlow;
        uniform vec3 uGlowColor;
        uniform float uWetLo;
        uniform float uWetScale;
        uniform float uGloss;
        uniform float uSheen;
        uniform vec3 uSheenColor;
        uniform float uCrackWet;
        varying vec3 vFloorWorld;
        ${NOISE_GLSL}
        float floorWet() {
          vec2 p = vFloorWorld.xz * uWetScale;
          float n = fbm(p + fbm(p * 2.3) * 0.6);
          return smoothstep(uWetLo, uWetLo + 0.1, n);
        }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float wet = floorWet();
        roughnessFactor = mix(roughnessFactor, uGloss, wet);
        diffuseColor.rgb *= mix(1.0, 0.4, wet);`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        #ifdef USE_MAP
          vec3 ember = texture2D(map, vMapUv).rgb;
          float hot = smoothstep(0.06, 0.25, ember.r - ember.g * 1.4);
          // The same cracks, blurred (a coarse mip): their light spread over the wet stone round them.
          vec3 soft = texture2D(map, vMapUv, 4.0).rgb;
          float spread = smoothstep(0.02, 0.12, soft.r - soft.g * 1.3);
          totalEmissiveRadiance += uGlowColor * uEmberGlow * (hot + spread * wet * uCrackWet);
        #endif
        float grazing = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 4.0);
        totalEmissiveRadiance += uSheenColor * uSheen * wet * (0.15 + grazing);`
      );
  };
  m.customProgramCacheKey = () => 'floor-wet-v1';
  return m;
}

/** Dark ground plane under the character's boots, plus the dragon's contact shadow. */
export function Ground({ director, stage }: { director: Director; stage: StageRef }) {
  const ground = useRef<THREE.Mesh>(null);
  const shadow = useRef<THREE.Mesh>(null);
  const gl = useThree((s) => s.gl);
  const floor = useMemo(() => createFloorMaterial(), []);
  // The floor tile arrives after the storm is up (a small WebP): until then the ground is plain.
  useEffect(() => {
    let live = true;
    new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}${FLOOR.url}`, (map) => {
      if (!live) return map.dispose();
      map.colorSpace = THREE.SRGBColorSpace;
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      map.repeat.setScalar(GROUND_SIZE / FLOOR.tile);
      map.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
      floor.map = map;
      // Lifted from the plain dark, so the stones show through it.
      floor.color.set(FLOOR.color);
      floor.needsUpdate = true;
    });
    return () => {
      live = false;
      floor.map?.dispose();
      floor.dispose();
    };
  }, [floor, gl]);
  const shadowMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: UV_VERT,
        fragmentShader: /* glsl */ `
          uniform float uOpacity;
          varying vec2 vUv;
          void main() {
            float d = length(vUv - 0.5) * 2.0;
            gl_FragColor = vec4(0.0, 0.0, 0.0, uOpacity * pow(max(0.0, 1.0 - d), 1.6));
          }`,
        uniforms: { uOpacity: { value: 0 } },
        transparent: true,
        depthWrite: false,
      }),
    []
  );

  useFrame(() => {
    const s = stage.current;
    if (!s) return;
    if (ground.current) ground.current.position.y = s.groundY;
    const impact = director.introSkipped ? 0 : impactEnvelope(director.time + director.introOffset);
    floor.userData.glow.value = (FLOOR.glow + impact * FLOOR.impactGlow) * director.fadeIn * (1 - director.shadow * 0.7);
    if (shadow.current) {
      const span = director.dragonSpan;
      const w = director.footprint;
      shadow.current.position.set(director.dragonPosition.x, s.groundY + 0.02, director.dragonPosition.z);
      shadow.current.scale.set(w, w * 0.6, 1);
      const near = 1 - THREE.MathUtils.smoothstep(director.dragonAltitude, 0, span * 0.7);
      shadowMat.uniforms.uOpacity.value = HERO_LOOK.shadowOpacity * near;
    }
  });

  return (
    <>
      <mesh ref={ground} rotation-x={-Math.PI / 2} receiveShadow={false}>
        <planeGeometry args={[GROUND_SIZE, GROUND_SIZE]} />
        <primitive object={floor} attach="material" />
      </mesh>
      <mesh ref={shadow} rotation-x={-Math.PI / 2} material={shadowMat} renderOrder={1}>
        <planeGeometry args={[1, 1]} />
      </mesh>
    </>
  );
}

const DUST_VERT = /* glsl */ `
attribute vec3 aVel;
attribute float aSeed;
uniform float uT;
uniform vec3 uOrigin;
uniform float uScale;
uniform float uProj;
varying float vAlpha;
varying float vSeed;
void main() {
  float t = max(uT, 0.0);
  vec3 d = aVel * uScale * (1.0 - exp(-2.0 * t)) / 2.0;
  d.y = aVel.y * uScale * (1.0 - exp(-1.2 * t)) / 1.2;
  vec3 spread = vec3(aSeed - 0.5, 0.0, fract(aSeed * 7.13) - 0.5) * uScale * 2.5;
  vec3 p = uOrigin + spread + d;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float size = uScale * (1.0 + 3.2 * (1.0 - exp(-1.1 * t))) * (0.55 + aSeed);
  gl_PointSize = size * uProj / -mv.z;
  float life = 2.6 + aSeed * 1.8;
  vAlpha = uT < 0.0 ? 0.0 : smoothstep(0.0, 0.1, t) * (1.0 - smoothstep(life * 0.35, life, t));
  vSeed = aSeed;
}`;

const DUST_FRAG = /* glsl */ `
uniform vec3 uColor;
varying float vAlpha;
varying float vSeed;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  float puff = (1.0 - smoothstep(0.2, 1.0, d)) * (0.75 + 0.25 * sin(c.x * 9.0 + vSeed * 20.0) * sin(c.y * 7.0 + vSeed * 13.0));
  gl_FragColor = vec4(uColor, puff * vAlpha * 0.55);
}`;

const GLOW_VERT = /* glsl */ `
attribute vec3 aVel;
attribute float aSeed;
attribute float aType; // 0 = spark, 1 = glowing ember
uniform float uT;
uniform vec3 uOrigin;
uniform float uScale;
uniform float uGround;
uniform float uProj;
varying float vAlpha;
varying float vType;
void main() {
  float t = max(uT, 0.0);
  vec3 p;
  float life;
  float size;
  if (aType < 0.5) {
    life = 0.45 + aSeed * 0.9;
    p = uOrigin + aVel * uScale * t + vec3(0.0, -9.0 * uScale, 0.0) * t * t;
    // Sparks die as they hit the ground rather than piling up on it.
    life = min(life, t + 0.12 + step(uGround + 0.05, p.y) * 10.0);
    p.y = max(p.y, uGround + 0.05);
    size = uScale * 0.022 * (0.6 + aSeed);
  } else {
    life = 2.8 + aSeed * 2.2;
    vec3 drift = vec3(aVel.x * 0.35, 0.0, aVel.z * 0.35) * uScale * (1.0 - exp(-1.5 * t)) / 1.5;
    p = uOrigin + drift + vec3(sin(t * 2.0 + aSeed * 30.0) * 0.15, (0.25 + aSeed * 0.35) * t, 0.0) * uScale;
    size = uScale * 0.04 * (0.5 + aSeed);
  }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(2.0, size * uProj / -mv.z);
  vAlpha = uT < 0.0 ? 0.0 : (1.0 - smoothstep(life * 0.5, life, t)) * smoothstep(0.0, 0.03, t);
  vType = aType;
}`;

const GLOW_FRAG = /* glsl */ `
uniform vec3 uSparkColor;
uniform vec3 uEmberColor;
varying float vAlpha;
varying float vType;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float core = 1.0 - smoothstep(0.0, 1.0, d);
  vec3 col = vType < 0.5 ? uSparkColor : uEmberColor;
  gl_FragColor = vec4(col * (1.0 + core * 2.0), core * core * vAlpha);
}`;

const RING_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uProgress;
varying vec2 vUv;
void main() {
  float d = length(vUv - 0.5) * 2.0;
  float r = uProgress;
  float w = 0.03 + 0.12 * (1.0 - uProgress);
  float a = smoothstep(r - w, r, d) * (1.0 - smoothstep(r, r + w * 0.4, d));
  float glow = (1.0 - smoothstep(0.0, r, d)) * 0.25;
  a = (a + glow) * (1.0 - uProgress) * (1.0 - uProgress);
  gl_FragColor = vec4(uColor * 3.0, a);
}`;

/** Touchdown: dust rolling outward, sparks, glowing embers, a ground shock ring and a light flash. */
const DUST_BASE = new THREE.Color(0.06, 0.08, 0.16);
const DUST_SHADOW = new THREE.Color(0.04, 0.06, 0.12);

export function ImpactBurst({ director, stage, count }: { director: Director; stage: StageRef; count: number }) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const ring = useRef<THREE.Mesh>(null);
  const light = useRef<THREE.PointLight>(null);

  const { dust, glow, ringMat } = useMemo(() => {
    const rand = (a: number, b: number) => a + Math.random() * (b - a);
    const dustN = Math.round(count * 0.35);
    const dustVel = new Float32Array(dustN * 3);
    const dustSeed = new Float32Array(dustN);
    for (let i = 0; i < dustN; i++) {
      const ang = Math.random() * Math.PI * 2;
      const sp = rand(0.5, 1.6);
      dustVel.set([Math.cos(ang) * sp, rand(0.05, 0.35), Math.sin(ang) * sp * 0.8], i * 3);
      dustSeed[i] = Math.random();
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(dustN * 3), 3));
    dustGeo.setAttribute('aVel', new THREE.BufferAttribute(dustVel, 3));
    dustGeo.setAttribute('aSeed', new THREE.BufferAttribute(dustSeed, 1));

    const glowN = count - dustN;
    const glowVel = new Float32Array(glowN * 3);
    const glowSeed = new Float32Array(glowN);
    const glowType = new Float32Array(glowN);
    for (let i = 0; i < glowN; i++) {
      const spark = i < glowN * 0.55;
      const ang = Math.random() * Math.PI * 2;
      const sp = spark ? rand(0.6, 2.0) : rand(0.2, 1.0);
      glowVel.set([Math.cos(ang) * sp, spark ? rand(0.5, 1.8) : 0, Math.sin(ang) * sp * 0.8], i * 3);
      glowSeed[i] = Math.random();
      glowType[i] = spark ? 0 : 1;
    }
    const glowGeo = new THREE.BufferGeometry();
    glowGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(glowN * 3), 3));
    glowGeo.setAttribute('aVel', new THREE.BufferAttribute(glowVel, 3));
    glowGeo.setAttribute('aSeed', new THREE.BufferAttribute(glowSeed, 1));
    glowGeo.setAttribute('aType', new THREE.BufferAttribute(glowType, 1));

    const shared = {
      uT: { value: -1 },
      uOrigin: { value: new THREE.Vector3() },
      uScale: { value: 1 },
      uProj: { value: 800 },
      uGround: { value: 0 },
    };
    const dustMat = new THREE.ShaderMaterial({
      vertexShader: DUST_VERT,
      fragmentShader: DUST_FRAG,
      uniforms: { ...shared, uColor: { value: DUST_BASE.clone() } },
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    const glowMat = new THREE.ShaderMaterial({
      vertexShader: GLOW_VERT,
      fragmentShader: GLOW_FRAG,
      uniforms: {
        ...shared,
        uSparkColor: { value: new THREE.Color(2.4, 0.9, 0.25) },
        uEmberColor: { value: EMBER_RED.clone().multiplyScalar(1.8) },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    const rMat = new THREE.ShaderMaterial({
      vertexShader: UV_VERT,
      fragmentShader: RING_FRAG,
      uniforms: { uColor: { value: EMBER_RED.clone() }, uProgress: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    return {
      dust: new THREE.Points(dustGeo, dustMat),
      glow: new THREE.Points(glowGeo, glowMat),
      ringMat: rMat,
    };
  }, [count]);

  useFrame(() => {
    const s = stage.current;
    if (!s) return;
    const t = director.impactTime < 0 ? -1 : director.time - director.impactTime;
    const unit = director.dragonSpan / 6; // effect scale follows the dragon's size
    const proj = projScale(camera, gl.domElement.height);
    for (const p of [dust, glow]) {
      const u = (p.material as THREE.ShaderMaterial).uniforms;
      u.uT.value = t;
      (u.uOrigin.value as THREE.Vector3).set(director.dragonPosition.x, s.groundY + 0.1, director.dragonPosition.z);
      u.uScale.value = unit;
      u.uProj.value = proj;
      u.uGround.value = s.groundY;
      p.visible = t >= 0 && t < 6;
    }
    const tint = (dust.material as THREE.ShaderMaterial).uniforms.uColor.value as THREE.Color;
    tint.copy(DUST_BASE).lerp(DUST_SHADOW, director.shadow);

    if (ring.current) {
      const p = t / 1.1;
      ring.current.visible = p > 0 && p < 1;
      ring.current.position.set(director.dragonPosition.x, s.groundY + 0.05, director.dragonPosition.z);
      ring.current.scale.setScalar(director.dragonSpan * 1.6);
      ringMat.uniforms.uProgress.value = THREE.MathUtils.clamp(p, 0, 1);
    }
    if (light.current) {
      const e = director.impactTime < 0 ? 0 : impactEnvelope(INTRO.landAt + director.time - director.impactTime);
      light.current.intensity = e * 220;
      light.current.distance = director.dragonSpan * 2.5;
      light.current.position.set(director.dragonPosition.x, s.groundY + unit * 0.6, director.dragonPosition.z + unit);
      light.current.color.copy(KAMISH_RED).lerp(SHADOW_BLUE, director.shadow);
    }
  });

  return (
    <>
      <primitive object={dust} frustumCulled={false} renderOrder={3} />
      <primitive object={glow} frustumCulled={false} renderOrder={4} />
      <mesh ref={ring} rotation-x={-Math.PI / 2} material={ringMat} visible={false} renderOrder={2}>
        <planeGeometry args={[1, 1]} />
      </mesh>
      <pointLight ref={light} intensity={0} decay={2} />
    </>
  );
}
