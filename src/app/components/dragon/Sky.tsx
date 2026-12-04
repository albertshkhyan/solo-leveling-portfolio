import { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { NOISE_GLSL } from './glsl';
import type { Director } from './director';
import { HERO } from './hero';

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

  // Layer 1, the big mass overhead: a high flat deck, drifting and slowly boiling.
  vec2 p = dir.xz / max(h + 0.14, 0.06) * 0.55;
  p += vec2(uTime * 0.018, uTime * 0.006);
  float base = fbm(p * 1.3);
  float detail = fbm(p * 3.1 + base * 1.6 - vec2(uTime * 0.035, 0.0));
  float cover = base * 0.62 + detail * 0.48;
  float lo = mix(0.66, 0.2, uDensity);
  float clouds = smoothstep(lo, lo + 0.36, cover);
  float thickness = smoothstep(lo + 0.12, lo + 0.5, cover);
  float cloudMask = smoothstep(-0.02, 0.07, h);
  // Thick parts near black, thin edges crimson; the undersides near the horizon catch its glow.
  vec3 cloudCol = mix(edge, thick, thickness);
  cloudCol += glow * 0.5 * (1.0 - smoothstep(0.0, 0.32, up)) * (1.0 - detail * 0.6);
  col = mix(col, cloudCol, clouds * cloudMask * 0.95);

  // Layer 2, low heavy banks along the horizon, moving the other way.
  vec2 q = dir.xz / max(h + 0.05, 0.03) * 0.2 + vec2(-uTime * 0.008, 3.7);
  float bankNoise = fbm(q * 1.2 + detail * 0.4);
  float bank = smoothstep(lo - 0.08, lo + 0.26, bankNoise) * (1.0 - smoothstep(0.03, 0.3, up));
  col = mix(col, mix(edge * 0.7, thick, 0.55) + glow * 0.22 * (1.0 - bankNoise), bank * cloudMask * 0.9);

  // Layer 3, thin fast wisps in front.
  vec2 w = dir.xz / max(h + 0.3, 0.1) * 1.6 + vec2(uTime * 0.05, uTime * 0.012);
  float wisps = smoothstep(0.55, 0.9, fbm(w)) * cloudMask * uDensity;
  col = mix(col, edge * 0.9, wisps * 0.3);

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

/** Storm sky dome that follows the camera. */
export function Sky({ director }: { director: Director }) {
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
    <mesh ref={mesh} material={material} renderOrder={-10} frustumCulled={false}>
      <sphereGeometry args={[1000, 48, 24]} />
    </mesh>
  );
}
