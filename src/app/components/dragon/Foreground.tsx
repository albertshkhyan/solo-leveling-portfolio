import { Suspense, useEffect, useMemo, useRef } from 'react';
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import crystalsUrl from '@/assets/env/crystals.webp';
import { HERO } from './hero';
import { SHADOW_BLUE, type Director } from './director';
import { scatter } from './Environment';
import { createBaseCamera, pointAtViewDistance } from './layout';

const FG = HERO.env.foreground;
const url = (path: string) => `${import.meta.env.BASE_URL}${path}`;
const RIM_DIR = new THREE.Vector3(...HERO.lights.rimAPosition).normalize();

const ROCK_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vWorld;
void main() {
  vUv = uv;
  vNormal = normalize(mat3(modelMatrix) * normal);
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

/** Near-black stone: lit only by a cold edge light from the sky behind and a little moon on top. */
const ROCK_FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uRimColor;
uniform vec3 uRimDir;
uniform float uAmbient;
uniform float uRim;
uniform float uTop;
uniform float uFade;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vWorld;
void main() {
  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n = -n;
  vec3 tex = texture2D(uMap, vUv).rgb;
  float lum = dot(tex, vec3(0.299, 0.587, 0.114));
  vec3 stone = mix(vec3(lum), tex, 0.4) * vec3(0.7, 0.8, 1.0);
  vec3 col = stone * uAmbient * (0.6 + 0.4 * n.y);
  col += stone * vec3(0.55, 0.65, 1.0) * uTop * max(n.y, 0.0);
  vec3 view = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - abs(dot(n, view)), 2.5);
  float facing = 0.35 + 0.65 * max(dot(n, uRimDir), 0.0);
  col += uRimColor * fres * facing * uRim * (0.4 + lum);
  gl_FragColor = vec4(col, uFade);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const CRYSTAL_FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform float uGlow;
uniform float uFade;
varying vec2 vUv;
void main() {
  vec4 t = texture2D(uMap, vUv);
  // The cyan faces glow (and bloom); the dark rock round them stays dark.
  float lit = smoothstep(0.05, 0.35, t.b - t.r);
  vec3 col = t.rgb * mix(0.35, uGlow, lit);
  gl_FragColor = vec4(col, t.a * uFade);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Screen placement needs a steady camera: the render camera's aspect, without its shake. */
function useSteadyCamera() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const steady = useMemo(() => createBaseCamera(1), []);
  return () => {
    if (steady.aspect !== camera.aspect) {
      steady.aspect = camera.aspect;
      steady.updateProjectionMatrix();
    }
    return steady;
  };
}

/**
 * Bounds of the triangles a rock actually draws. The split rocks share the model's vertex buffer,
 * so three's own bounds (every vertex in the buffer) would be all six rocks together.
 */
function ownBounds(root: THREE.Object3D, out: THREE.Box3): THREE.Box3 {
  out.makeEmpty();
  const v = new THREE.Vector3();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.attributes.position;
    const index = mesh.geometry.index;
    const count = index ? index.count : pos.count;
    for (let i = 0; i < count; i++) out.expandByPoint(v.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld));
  });
  return out;
}

const fadeOf = (director: Director, born: number) => THREE.MathUtils.clamp((director.time - born) / HERO.env.fadeInS, 0, 1) * director.fadeIn;

function Rocks({ director }: { director: Director }) {
  const { scene } = useGLTF(url(FG.url), false, true);
  const steady = useSteadyCamera();
  const born = useRef<number | null>(null);
  const material = useMemo(() => {
    let map: THREE.Texture | null = null;
    scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m?.map) map = m.map;
    });
    return new THREE.ShaderMaterial({
      vertexShader: ROCK_VERT,
      fragmentShader: ROCK_FRAG,
      uniforms: {
        uMap: { value: map },
        uRimColor: { value: new THREE.Color(FG.rimColor) },
        uRimDir: { value: RIM_DIR.clone() },
        uAmbient: { value: FG.ambient },
        uRim: { value: FG.rim },
        uTop: { value: FG.top },
        uFade: { value: 0 },
      },
      side: THREE.DoubleSide,
      transparent: true,
      fog: false,
    });
  }, [scene]);
  // The six rocks, each in a holder normalised to height 1, turned upside down: a spire.
  const rocks = useMemo(() => {
    const parts = scatter(scene, material, 6);
    const box = new THREE.Box3();
    const size = new THREE.Vector3();
    return FG.rocks.map((spec) => {
      const source = parts.children[spec.rock] ?? parts.children[0];
      const holder = new THREE.Group();
      const rock = source.clone(true);
      rock.rotation.x = Math.PI;
      rock.updateMatrixWorld(true);
      ownBounds(rock, box);
      box.getSize(size);
      rock.position.sub(box.getCenter(new THREE.Vector3()));
      const inner = new THREE.Group();
      inner.add(rock);
      inner.scale.setScalar(1 / Math.max(size.y, 1e-6));
      holder.add(inner);
      return holder;
    });
  }, [scene, material]);
  useEffect(() => () => material.dispose(), [material]);

  useFrame(() => {
    if (born.current === null) born.current = director.time;
    const cam = steady();
    rocks.forEach((holder, i) => {
      const spec = FG.rocks[i];
      holder.position.copy(pointAtViewDistance(cam, spec.x, spec.y, FG.distance));
      holder.rotation.set(0, THREE.MathUtils.degToRad(spec.yawDeg), THREE.MathUtils.degToRad(spec.tiltDeg));
      holder.scale.setScalar(spec.size);
    });
    const u = material.uniforms;
    (u.uRimColor.value as THREE.Color).set(FG.rimColor).lerp(SHADOW_BLUE, director.shadow);
    u.uRim.value = FG.rim * (1 + director.flash * 1.5);
    const fade = fadeOf(director, born.current);
    u.uFade.value = fade;
    // Opaque once in: no sorting against the mist.
    const solid = fade >= 1;
    if (material.transparent === solid) {
      material.transparent = !solid;
      material.needsUpdate = true;
    }
  });

  return (
    <>
      {rocks.map((holder, i) => (
        <primitive key={i} object={holder} />
      ))}
    </>
  );
}

function Crystals({ director }: { director: Director }) {
  const map = useLoader(THREE.TextureLoader, crystalsUrl);
  const steady = useSteadyCamera();
  const camera = useThree((s) => s.camera);
  const born = useRef<number | null>(null);
  const aspect = map.image ? map.image.width / map.image.height : 1;
  const geometry = useMemo(() => new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), []);
  const materials = useMemo(() => {
    map.colorSpace = THREE.SRGBColorSpace;
    return FG.crystals.map(
      (spec) =>
        new THREE.ShaderMaterial({
          vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
          fragmentShader: CRYSTAL_FRAG,
          uniforms: { uMap: { value: map }, uGlow: { value: spec.glow }, uFade: { value: 0 } },
          transparent: true,
          depthWrite: false,
          fog: false,
        })
    );
  }, [map]);
  const meshes = useRef<(THREE.Mesh | null)[]>([]);
  useEffect(
    () => () => {
      materials.forEach((m) => m.dispose());
      geometry.dispose();
    },
    [materials, geometry]
  );

  useFrame(() => {
    if (born.current === null) born.current = director.time;
    const cam = steady();
    const fade = fadeOf(director, born.current);
    FG.crystals.forEach((spec, i) => {
      const m = meshes.current[i];
      if (!m) return;
      // The picture's base sits on the point; it stands upright, turned to the camera.
      m.position.copy(pointAtViewDistance(cam, spec.x, spec.y, FG.distance * 0.97));
      m.scale.set(spec.height * aspect, spec.height, 1);
      m.rotation.set(0, Math.atan2(camera.position.x - m.position.x, camera.position.z - m.position.z), 0);
      const pulse = 0.85 + 0.15 * Math.sin((director.time / FG.pulseS + spec.phase) * Math.PI * 2);
      materials[i].uniforms.uGlow.value = spec.glow * pulse * (1 + director.flash * 0.5 + director.charge * 0.6);
      materials[i].uniforms.uFade.value = fade;
    });
  });

  return (
    <>
      {FG.crystals.map((_, i) => (
        <mesh
          key={i}
          ref={(m) => {
            meshes.current[i] = m;
          }}
          geometry={geometry}
          material={materials[i]}
          renderOrder={2}
          frustumCulled={false}
        />
      ))}
    </>
  );
}

/** The bottom corners: dark rock spires in front of everything, and glowing crystals among them. */
export function Foreground({ director }: { director: Director }) {
  return (
    <>
      <Suspense fallback={null}>
        <Rocks director={director} />
      </Suspense>
      <Suspense fallback={null}>
        <Crystals director={director} />
      </Suspense>
    </>
  );
}
