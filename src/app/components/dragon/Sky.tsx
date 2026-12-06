import { Suspense, useEffect, useMemo, useRef } from 'react';
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { NOISE_GLSL } from './glsl';
import type { Director } from './director';
import { HERO } from './hero';
import { createBaseCamera } from './layout';

const MOON = HERO.env.moon;

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // always on the far plane
}`;

const SKY_FRAG = /* glsl */ `
uniform float uTime;
uniform float uFlash;
uniform vec3 uFlashDir;
uniform float uShadow;
uniform float uFade;
uniform float uDensity;
uniform vec3 uThick;
uniform vec3 uEdge;
uniform vec3 uGlow;
uniform vec3 uBolt;
uniform float uMoon;
uniform vec3 uViewRight;
uniform vec3 uViewUp;
uniform vec3 uViewAhead;
uniform vec2 uMoonAt;
uniform float uMoonRadius;
uniform sampler2D uMoonMap;
uniform vec3 uMoonDark;
uniform vec3 uMoonLight;
uniform vec3 uMoonHalo;
uniform vec4 uMoonGlow;
uniform vec2 uMoonLining;
uniform vec2 uMoonClear;
varying vec3 vDir;
${NOISE_GLSL}
void main() {
  vec3 dir = normalize(vDir);
  float h = dir.y;
  float up = clamp(h, 0.0, 1.0);

  // Red-black storm → deep indigo after the shadow extraction.
  vec3 thick = mix(uThick, vec3(0.006, 0.01, 0.03), uShadow);
  vec3 edge = mix(uEdge, vec3(0.025, 0.04, 0.13), uShadow);
  vec3 glow = mix(uGlow, vec3(0.08, 0.14, 0.38), uShadow);

  // What shows between the clouds: a dull glow low down, black overhead.
  vec3 col = mix(glow * 0.5, edge * 0.5, smoothstep(0.0, 0.18, up));
  col = mix(col, thick * 0.6, smoothstep(0.14, 0.6, up));

  // The moon (HERO.env.moon), from the summon on, under every cloud layer below: its glow in the
  // sky round it, and its face. lining is its light on the clouds here (full over its face), which
  // their thin edges catch, and lit shows their edges sharp; clear thins them round it.
  vec3 lining = vec3(0.0);
  float lit = 0.0;
  float clear = 0.0;
  if (uMoon > 0.0) {
    // Measured on the camera's picture plane, not as angles, so it is round on the screen
    // wherever it is (a lens stretches round things away from the middle of its view).
    vec2 m = (vec2(dot(dir, uViewRight), dot(dir, uViewUp)) / max(dot(dir, uViewAhead), 1e-3) - uMoonAt) / uMoonRadius;
    float beyond = max(length(m) - 1.0, 0.0);
    col += uMoonHalo * uMoon * (uMoonGlow.x * exp(-beyond / uMoonGlow.y) + uMoonGlow.z * exp(-beyond / uMoonGlow.w));
    lit = uMoon * exp(-beyond / uMoonLining.y);
    lining = uMoonHalo * uMoonLining.x * lit;
    clear = uMoon * uMoonClear.x * exp(-beyond / uMoonClear.y);
    // moon.webp's disc has a radius of 0.49 of the picture. Its seas (linear luminance about 0.08)
    // go dark, its highlands (about 0.36) light, and the few brighter rays past light, to bloom.
    vec4 face = texture2D(uMoonMap, 0.5 + m * 0.49);
    float k = max((dot(face.rgb, vec3(0.2126, 0.7152, 0.0722)) - 0.08) / 0.28, 0.0);
    vec3 faceCol = mix(uMoonDark, uMoonLight, min(k, 1.0)) + uMoonLight * max(k - 1.0, 0.0) * 0.6;
    col = mix(col, faceCol, face.a * uMoon);
  }

  // Layer 1, the big mass overhead: a high flat deck, drifting and slowly boiling.
  vec2 p = dir.xz / max(h + 0.14, 0.06) * 0.55;
  p += vec2(uTime * 0.018, uTime * 0.006);
  float base = fbm(p * 1.3);
  float detail = fbm(p * 3.1 + base * 1.6 - vec2(uTime * 0.035, 0.0));
  float cover = base * 0.62 + detail * 0.48;
  float lo = mix(0.66, 0.2, uDensity) + clear;
  float clouds = smoothstep(lo, lo + 0.36, cover);
  // Against the moon's light their edges show sharp.
  clouds = mix(clouds, smoothstep(lo + 0.08, lo + 0.18, cover), lit);
  float thickness = smoothstep(lo + 0.12, lo + 0.5, cover);
  float cloudMask = smoothstep(-0.02, 0.07, h);
  // Thick parts near black, thin edges crimson; the undersides near the horizon catch its glow.
  vec3 cloudCol = mix(edge, thick, thickness);
  cloudCol += glow * 0.5 * (1.0 - smoothstep(0.0, 0.32, up)) * (1.0 - detail * 0.6);
  // Near the moon their thin edges catch its light, and their thick middles stay dark against it.
  cloudCol += lining * (1.0 - thickness);
  col = mix(col, cloudCol, clouds * cloudMask * 0.95);

  // Layer 2, low heavy banks along the horizon, moving the other way.
  vec2 q = dir.xz / max(h + 0.05, 0.03) * 0.2 + vec2(-uTime * 0.008, 3.7);
  float bankNoise = fbm(q * 1.2 + detail * 0.4);
  float bank = smoothstep(lo - 0.08, lo + 0.26, bankNoise) * (1.0 - smoothstep(0.03, 0.3, up));
  col = mix(col, mix(edge * 0.7, thick, 0.55) + glow * 0.22 * (1.0 - bankNoise), bank * cloudMask * 0.9);

  // Layer 3, thin fast wisps in front.
  vec2 w = dir.xz / max(h + 0.3, 0.1) * 1.6 + vec2(uTime * 0.05, uTime * 0.012);
  float wisps = smoothstep(0.55, 0.9, fbm(w)) * cloudMask * uDensity;
  col = mix(col, edge * 0.9 + lining * 0.5, wisps * 0.3);

  // Lightning lights the clouds from inside, around the strike.
  float toward = max(dot(dir, uFlashDir), 0.0);
  float aim = pow(toward, 7.0);
  vec3 boltCol = mix(uBolt, vec3(0.6, 0.75, 1.0), uShadow);
  col += boltCol * uFlash * (0.03 + pow(toward, 2.0) * 0.07 + aim * (0.25 + (clouds + bank) * 1.5) * (0.5 + detail));

  // A dull band right at the horizon, and ground mist below it so the clouds meet the ground.
  col += glow * 0.3 * exp(-abs(h) * 14.0);
  if (h < 0.0) col = mix(col, glow * 0.3, smoothstep(0.0, -0.08, h));

  gl_FragColor = vec4(col * uFade, 1.0);
}`;

/**
 * Storm sky dome that follows the camera. With `moon` (where the world behind the dragon is shown),
 * the moon comes out in it after the summon.
 */
export function Sky({ director, moon = false }: { director: Director; moon?: boolean }) {
  const mesh = useRef<THREE.Mesh>(null);
  const camera = useThree((s) => s.camera);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uFlash: { value: 0 },
          uFlashDir: { value: new THREE.Vector3(0, 0.5, -1).normalize() },
          uShadow: { value: 0 },
          uFade: { value: 0 },
          uDensity: { value: HERO.storm.cloudDensity },
          uThick: { value: new THREE.Color(HERO.storm.cloudDark) },
          uEdge: { value: new THREE.Color(HERO.storm.cloudEdge) },
          uGlow: { value: new THREE.Color(HERO.storm.cloudGlow) },
          uBolt: { value: new THREE.Color(HERO.storm.lightning.glow).lerp(new THREE.Color(HERO.storm.lightning.core), 0.35) },
          // The moon: placed and brought out by <Moon>; none until it is mounted.
          uMoon: { value: 0 },
          // The unshaken camera's axes, its centre on that camera's picture plane (at distance 1),
          // and its radius there.
          uViewRight: { value: new THREE.Vector3(1, 0, 0) },
          uViewUp: { value: new THREE.Vector3(0, 1, 0) },
          uViewAhead: { value: new THREE.Vector3(0, 0, -1) },
          uMoonAt: { value: new THREE.Vector2() },
          uMoonRadius: { value: Math.tan(THREE.MathUtils.degToRad(MOON.sizeDeg / 2)) },
          uMoonMap: { value: null },
          uMoonDark: { value: new THREE.Color(MOON.dark).multiplyScalar(MOON.brightness) },
          uMoonLight: { value: new THREE.Color(MOON.light).multiplyScalar(MOON.brightness) },
          uMoonHalo: { value: new THREE.Color(MOON.halo) },
          uMoonGlow: { value: new THREE.Vector4(...MOON.glow) },
          uMoonLining: { value: new THREE.Vector2(...MOON.lining) },
          uMoonClear: { value: new THREE.Vector2(MOON.clear, MOON.clearReach) },
        },
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      }),
    []
  );

  useFrame(() => {
    const u = material.uniforms;
    u.uTime.value = director.time * HERO.storm.cloudSpeed;
    u.uFlash.value = director.flash * HERO.storm.lightning.brightness;
    (u.uFlashDir.value as THREE.Vector3).copy(director.flashDir);
    u.uShadow.value = director.shadow;
    u.uFade.value = director.fadeIn;
    mesh.current?.position.copy(camera.position);
  });

  return (
    <>
      <mesh ref={mesh} material={material} renderOrder={-10} frustumCulled={false}>
        <sphereGeometry args={[1000, 48, 24]} />
      </mesh>
      {/* Its own Suspense: the sky never waits for the moon's picture. */}
      {moon && (
        <Suspense fallback={null}>
          <Moon director={director} material={material} />
        </Suspense>
      )}
    </>
  );
}

/**
 * Puts the moon in the sky's shader: its picture, and its place on the screen (HERO.env.moon), on the
 * picture plane of the unshaken camera at rest. The sky is a matter of directions, so the moon stays
 * put on the screen while the camera drifts and pushes in, as something that far away does. It comes
 * out with the summon (as the sky goes indigo), and goes when unmounted.
 */
function Moon({ director, material }: { director: Director; material: THREE.ShaderMaterial }) {
  const map = useLoader(THREE.TextureLoader, `${import.meta.env.BASE_URL}${MOON.url}`);
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const steady = useMemo(() => createBaseCamera(1), []);
  const placedFor = useRef(NaN);
  const born = useRef<number | null>(null);

  useEffect(() => {
    const u = material.uniforms;
    map.colorSpace = THREE.SRGBColorSpace;
    u.uMoonMap.value = map;
    placedFor.current = NaN;
    return () => {
      u.uMoon.value = 0;
      u.uMoonMap.value = null;
    };
  }, [map, material]);

  useFrame(() => {
    const u = material.uniforms;
    // Only the canvas's shape moves it.
    if (placedFor.current !== camera.aspect) {
      placedFor.current = camera.aspect;
      steady.aspect = camera.aspect;
      steady.updateProjectionMatrix();
      steady.matrixWorld.extractBasis(u.uViewRight.value, u.uViewUp.value, u.uViewAhead.value);
      (u.uViewAhead.value as THREE.Vector3).negate();
      const tanHalf = Math.tan(THREE.MathUtils.degToRad(steady.fov / 2));
      (u.uMoonAt.value as THREE.Vector2).set(MOON.x * tanHalf * steady.aspect, MOON.y * tanHalf);
    }
    if (born.current === null) born.current = director.time;
    const fade = THREE.MathUtils.clamp((director.time - born.current) / HERO.env.fadeInS, 0, 1);
    u.uMoon.value = THREE.MathUtils.smoothstep(director.shadow, 0.35, 1) * fade;
  });

  return null;
}
