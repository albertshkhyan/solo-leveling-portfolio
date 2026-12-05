import { Suspense, useEffect, useMemo, useRef } from 'react';
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { HERO } from './hero';
import type { Director } from './director';
import type { StageRef } from './Ground';

const ENV = HERO.env;
const LIGHTS = HERO.lights;
const url = (path: string) => `${import.meta.env.BASE_URL}${path}`;
const PIECES = [ENV.ridge, ENV.ruins, ...(ENV.isles.enabled ? [ENV.isles] : [])];
export const ENV_MODEL_URLS = PIECES.map((spec) => url(spec.url));

/**
 * The shared look of everything behind the dragon. Lit the same way the dragon is (a warm key, a
 * dull sky, lightning on the faces toward the strike, a little edge light), then dimmed and blended
 * toward the haze colour by `uHaze` for its distance, and sunk into the haze at the ground: the
 * same steps, in the same order, as the dragon's shader (shadowMaterial.ts), so nothing sits in
 * front of the atmosphere that the dragon sits inside.
 */
const PIECE_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vWorld;
void main() {
  vUv = uv;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const PIECE_FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uKeyDir;
uniform vec3 uKeyColor;
uniform vec3 uSkyColor;
uniform vec3 uFlashDir;
uniform vec3 uFlashColor;
uniform float uFlash;
uniform vec3 uRimColor;
uniform float uRim;
uniform float uDim;
uniform vec3 uHazeColor;
uniform float uHaze;
uniform float uGroundY;
uniform float uGroundFade;
uniform float uShadow;
uniform float uFade;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vWorld;
void main() {
  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n = -n;
  vec3 tex = texture2D(uMap, vUv).rgb;
  // After the summon the world goes the shadows' cold blue with the sky.
  float lum = dot(tex, vec3(0.299, 0.587, 0.114));
  tex = mix(tex, lum * vec3(0.55, 0.65, 1.0), uShadow * 0.85);
  float key = max(dot(n, uKeyDir), 0.0);
  float sky = 0.55 + 0.45 * n.y;
  vec3 col = tex * (uSkyColor * sky + uKeyColor * key);
  // A strike lights what faces it, and it lifts the dim with it, as on the dragon.
  float strike = max(dot(n, uFlashDir), 0.0);
  col += tex * uFlashColor * uFlash * (0.25 + strike);
  vec3 view = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - abs(dot(n, view)), 3.0);
  col += uRimColor * fres * uRim;
  col *= mix(uDim, 1.0, uFlash * 0.5);
  col = mix(uHazeColor, col, mix(0.25, 1.0, smoothstep(uGroundY, uGroundY + uGroundFade, vWorld.y)));
  col = mix(col, uHazeColor, uHaze);
  gl_FragColor = vec4(col, uFade);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const linear = (hex: string) => new THREE.Color().setStyle(hex, THREE.LinearSRGBColorSpace);
const KEY_DIR = new THREE.Vector3(...LIGHTS.keyPosition).normalize();
const KEY_COLOR = linear(LIGHTS.key).multiplyScalar(0.9);
const SKY_BASE = linear(LIGHTS.hemiSky).multiplyScalar(0.55);
const SKY_SHADOW = new THREE.Color(0.1, 0.13, 0.3);
const RIM_BASE = linear(LIGHTS.rimA);
const RIM_SHADOW = new THREE.Color(0.25, 0.35, 0.9);
const FLASH = new THREE.Color(0.6, 0.55, 1.0);

function pieceMaterial(map: THREE.Texture | null, haze: number) {
  return new THREE.ShaderMaterial({
    vertexShader: PIECE_VERT,
    fragmentShader: PIECE_FRAG,
    uniforms: {
      uMap: { value: map },
      uKeyDir: { value: KEY_DIR.clone() },
      uKeyColor: { value: KEY_COLOR.clone() },
      uSkyColor: { value: SKY_BASE.clone() },
      uFlashDir: { value: new THREE.Vector3(0, 1, 0) },
      uFlashColor: { value: FLASH.clone() },
      uFlash: { value: 0 },
      uRimColor: { value: RIM_BASE.clone() },
      uRim: { value: ENV.rim },
      uDim: { value: ENV.dim },
      uHazeColor: { value: new THREE.Color() },
      uHaze: { value: haze },
      uGroundY: { value: 0 },
      uGroundFade: { value: 1 },
      uShadow: { value: 0 },
      uFade: { value: 0 },
    },
    side: THREE.DoubleSide,
    transparent: true,
    fog: false,
  });
}

type PieceSpec = (typeof ENV)['ruins'] | (typeof ENV)['ridge'] | (typeof ENV)['isles'];

/**
 * Splits a model made of separate pieces (the floating rocks: one mesh in the file) into its
 * `count` largest connected parts, each centred on its own origin in a group of its own, so they can
 * be placed one by one. Crumbs (smaller parts) go with the nearest of those. Sizes stay as in the
 * file (the whole model's largest dimension 1).
 */
export function scatter(scene: THREE.Object3D, material: THREE.Material, count: number): THREE.Group {
  const out = new THREE.Group();
  scene.updateMatrixWorld(true);
  let source: THREE.Mesh | null = null;
  scene.traverse((o) => {
    if (!source && (o as THREE.Mesh).isMesh) source = o as THREE.Mesh;
  });
  if (!source) return out;
  const mesh = source as THREE.Mesh;
  const geo = mesh.geometry;
  const index = geo.index;
  const pos = geo.attributes.position;
  if (!index) return out;
  // Connected parts: union-find over the triangles' vertices.
  const parent = new Int32Array(pos.count).map((_, i) => i);
  const find = (a: number): number => {
    while (parent[a] !== a) a = parent[a] = parent[parent[a]];
    return a;
  };
  for (let t = 0; t < index.count; t += 3) {
    const a = find(index.getX(t));
    parent[find(index.getX(t + 1))] = a;
    parent[find(index.getX(t + 2))] = a;
  }
  const parts = new Map<number, number[]>();
  for (let t = 0; t < index.count; t += 3) {
    const root = find(index.getX(t));
    const list = parts.get(root) ?? [];
    list.push(index.getX(t), index.getX(t + 1), index.getX(t + 2));
    parts.set(root, list);
  }
  const v = new THREE.Vector3();
  const centre = (tris: number[]) => {
    const box = new THREE.Box3();
    for (const i of tris) box.expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld));
    return box.getCenter(new THREE.Vector3());
  };
  const sorted = [...parts.values()].sort((a, b) => b.length - a.length);
  const big = sorted.slice(0, count).map((tris) => ({ tris: [...tris], at: centre(tris) }));
  for (const tris of sorted.slice(count)) {
    const at = centre(tris);
    big.reduce((best, p) => (p.at.distanceTo(at) < best.at.distanceTo(at) ? p : best)).tris.push(...tris);
  }
  for (const part of big) {
    // The vertex buffers are shared; each rock has only its own triangles.
    const g = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(geo.attributes)) g.setAttribute(name, attr);
    g.setIndex(part.tris);
    const rock = new THREE.Mesh(g, material);
    rock.frustumCulled = false;
    // The file's own transform, then the part moved onto its own centre.
    rock.applyMatrix4(mesh.matrixWorld);
    rock.position.sub(part.at);
    const holder = new THREE.Group();
    holder.add(rock);
    out.add(holder);
  }
  return out;
}

/** One prepared model (prepare-env.mjs: one mesh, base colour only), in the shared look. */
function Piece({ spec, director, stage }: { spec: PieceSpec; director: Director; stage: StageRef }) {
  const { scene } = useGLTF(url(spec.url), false, true);
  const scene3 = useThree((s) => s.scene);
  const born = useRef<number | null>(null);
  const material = useMemo(() => {
    let map: THREE.Texture | null = null;
    scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m?.map) map = m.map;
    });
    return pieceMaterial(map, spec.haze);
  }, [scene, spec.haze]);
  const model = useMemo(() => {
    if ('rocks' in spec) return scatter(scene, material, spec.rocks.length);
    const c = scene.clone(true);
    c.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.material = material;
        mesh.frustumCulled = false;
      }
    });
    return c;
  }, [scene, material, spec]);
  useEffect(() => () => material.dispose(), [material]);

  useFrame(() => {
    const s = stage.current;
    if (!s) return;
    if (born.current === null) born.current = director.time;
    const U = s.dragonScale;
    if ('rocks' in spec) {
      // Each rock on its own: its place, size and tilt, its own bob and slow turn.
      model.children.forEach((rock, i) => {
        const r = spec.rocks[i];
        const bob = Math.sin((director.time / spec.bobS + r.phase) * Math.PI * 2) * spec.bob;
        rock.position.set(s.landing.x + r.x * U, s.groundY + (r.up + bob) * U, s.landing.z - r.back * U);
        rock.rotation.set(0, THREE.MathUtils.degToRad(r.yawDeg + spec.turnDegS * director.time * (i % 2 ? -1 : 1)), THREE.MathUtils.degToRad(r.tiltDeg));
        rock.scale.setScalar(r.size * U);
      });
    } else {
      model.position.set(s.landing.x + spec.x * U, s.groundY + spec.up * U, s.landing.z - spec.back * U);
      model.rotation.set(0, THREE.MathUtils.degToRad(spec.yawDeg), 0);
      model.scale.set(spec.scale[0] * U, spec.scale[1] * U, spec.scale[2] * U);
    }

    const u = material.uniforms;
    const fog = scene3.fog as THREE.FogExp2 | null;
    if (fog) u.uHazeColor.value.copy(fog.color);
    u.uFlash.value = director.flash * ENV.flash;
    u.uFlashDir.value.copy(director.flashDir);
    u.uShadow.value = director.shadow;
    u.uSkyColor.value.copy(SKY_BASE).lerp(SKY_SHADOW, director.shadow);
    u.uRimColor.value.copy(RIM_BASE).lerp(RIM_SHADOW, director.shadow);
    u.uRim.value = ENV.rim * (1 + director.flash * 2);
    u.uDim.value = ENV.dim * spec.dim;
    u.uHaze.value = spec.haze;
    u.uGroundY.value = s.groundY;
    u.uGroundFade.value = HERO.look.groundFade * director.dragonSpan;
    const fade = THREE.MathUtils.clamp((director.time - born.current) / ENV.fadeInS, 0, 1) * director.fadeIn;
    u.uFade.value = fade;
    // Opaque once in: no sorting against the mist and the dragon.
    const solid = fade >= 1;
    if (material.transparent === solid) {
      material.transparent = !solid;
      material.depthWrite = true;
      material.needsUpdate = true;
    }
  });

  return <primitive object={model} />;
}

const BILLBOARD_FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uColor;
uniform float uOpacity;
uniform float uSilhouette;
varying vec2 vUv;
void main() {
  vec4 t = texture2D(uMap, vUv);
  // A silhouette is flat colour in the picture's shape; otherwise the picture, tinted.
  vec3 col = mix(t.rgb * uColor, uColor, uSilhouette);
  gl_FragColor = vec4(col, t.a * uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** A picture standing upright in the world, turned to the camera: the moon and the far keep. */
function Billboard({
  spec,
  silhouette,
  director,
  stage,
}: {
  spec: (typeof ENV)['moon'] | (typeof ENV)['keep'];
  silhouette: boolean;
  director: Director;
  stage: StageRef;
}) {
  const map = useLoader(THREE.TextureLoader, url(spec.url));
  const camera = useThree((s) => s.camera);
  const mesh = useRef<THREE.Mesh>(null);
  const aspect = map.image ? map.image.width / map.image.height : 1;
  const geometry = useMemo(() => new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), []);
  const material = useMemo(() => {
    map.colorSpace = THREE.SRGBColorSpace;
    return new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: BILLBOARD_FRAG,
      uniforms: {
        uMap: { value: map },
        uColor: { value: linear(spec.color) },
        uOpacity: { value: 0 },
        uSilhouette: { value: silhouette ? 1 : 0 },
      },
      transparent: true,
      depthWrite: false,
      fog: false,
    });
  }, [map, spec.color, silhouette]);
  useEffect(
    () => () => {
      material.dispose();
      geometry.dispose();
    },
    [material, geometry]
  );

  useFrame(() => {
    const s = stage.current;
    const m = mesh.current;
    if (!s || !m) return;
    const U = s.dragonScale;
    m.position.set(s.landing.x + spec.x * U, s.groundY + spec.up * U, s.landing.z - spec.back * U);
    m.scale.set(spec.size * U * aspect, spec.size * U, 1);
    // Upright, turned about the vertical only, so the keep stays standing on the horizon.
    m.rotation.set(0, Math.atan2(camera.position.x - m.position.x, camera.position.z - m.position.z), 0);
    const shown = THREE.MathUtils.smoothstep(director.shadow, 0.35, 1) * director.fadeIn;
    material.uniforms.uOpacity.value = shown;
    m.visible = shown > 0.002;
  });

  return <mesh ref={mesh} geometry={geometry} material={material} renderOrder={-5} frustumCulled={false} />;
}

/**
 * The world behind the dragon: ruins at its back, a long ridge on the horizon, rocks drifting in
 * the storm, and after the summon, a moon and a far keep. Everything is behind the dragon.
 */
export function Environment({ director, stage }: { director: Director; stage: StageRef }) {
  return (
    <>
      {/* Each in its own Suspense: one still loading never holds back (or unmounts) the others. */}
      {PIECES.map((spec) => (
        <Suspense key={spec.url} fallback={null}>
          <Piece spec={spec} director={director} stage={stage} />
        </Suspense>
      ))}
      <Suspense fallback={null}>
        <Billboard spec={ENV.moon} silhouette={false} director={director} stage={stage} />
      </Suspense>
      <Suspense fallback={null}>
        <Billboard spec={ENV.keep} silhouette director={director} stage={stage} />
      </Suspense>
    </>
  );
}
