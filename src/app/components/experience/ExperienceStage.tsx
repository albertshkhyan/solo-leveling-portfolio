import { useGLTF } from '@react-three/drei';
import { Canvas, useThree } from '@react-three/fiber';
import { Suspense, useEffect, useMemo, useRef, type RefObject } from 'react';
import * as THREE from 'three';
import { FIGURE, ISLAND, MODELS, PORTAL, VIEW, boltPoints, sceneLayout, seeded, type PathFrame, type SceneLayout } from './path';
import type { PathStore } from './pathStore';

/**
 * The world round the Experience path, in 3D: an island under each role's card, the gate above the
 * path, the rock at its foot with the figure on it looking up, lightning climbing from island to
 * island, and loose rocks drifting. The cards are HTML over it; this draws where the page measured
 * them (the path store's frame), with no perspective, one unit to a CSS pixel, every model turned
 * VIEW.tilt toward the viewer.
 *
 * The section is far taller than the screen, so the canvas is a window a little taller than the
 * screen (WINDOW), in the section and moved down it as the page scrolls (only when the screen nears
 * its edge). Being part of the page, it scrolls with the cards at the compositor's pace: what it has
 * drawn never lags behind them.
 *
 * It draws while the section is on screen: at FPS while its lights move, at once when its window
 * moves, the layout changes, a role is pointed at or comes into view; without motion (reduced
 * motion) only then.
 */

/** The canvas's height, in screens, and how near its edge the screen may come before it moves (in screens). */
const WINDOW = 1.5;
const EDGE = 0.06;
/** How far the camera is from the page (CSS px): far enough that nothing reaches it. */
const DISTANCE = 3000;
/** Frames a second while only its lights move: on a desktop, and on a touch screen. */
const FPS = 30;
const TOUCH_FPS = 24;
/** How long a role's island takes to come out of the dark as the role comes into view (ms). */
const REVEAL_MS = 1100;

/**
 * The islands float: each rises and sinks (a share of its width, within bounds, in CSS px) and turns a
 * little (radians) as it does, its card riding on it, each at its own pace (seconds a rise and fall
 * takes, a little apart from one island to the next) and out of step with the others.
 */
const FLOAT = { share: 0.009, min: 3, max: 7, period: 5.6, spread: 0.07, sway: 0.035 };

/**
 * The wind in the figure's coat (FIGURE.coat says which of it): how far the ends of its tails flap (a
 * share of its height), the length of the waves that run down them (likewise) and how long one takes
 * to pass (s), and how much the wind rises and falls.
 */
const WIND = { amplitude: 0.022, wavelength: 0.45, period: 1.3, gust: 0.25 };

const LOOK = {
  /** The sky's light and the ground's, all round. */
  sky: '#8E86E8',
  ground: '#120C26',
  ambient: 1.25,
  /** The gate's light: from high on the right, a little toward the viewer. */
  key: '#D9D2FF',
  keyIntensity: 2.6,
  keyFrom: [0.9, 1.4, 0.8] as [number, number, number],
  /** A violet light from behind, along every outline. */
  back: '#9B6BFF',
  backIntensity: 3.4,
  backFrom: [-0.6, 0.9, -1.4] as [number, number, number],
  /** The runes' light under each card, and under the one pointed at. */
  rune: [1, 1.9],
  /** The islands' outline light, and under the card pointed at. */
  islandRim: [0.55, 1.1],
  /** How far an island rises with its card when the card is pointed at (CSS px). */
  lift: 3,
} as const;

interface Look {
  /** Multiplies the base colour. */
  tint: string;
  /** How much of its colour is taken out (not its glowing parts'). */
  desat: number;
  roughness: number;
  metalness: number;
  /** How its glowing parts are found in its base colour: pale (the rune's lavender white) or violet (red and blue well over green). */
  key: 'pale' | 'violet';
  /** The key's ramp (linear colour). */
  keyRange: [number, number];
  /** Their light, how bright, and how much of their paint gives way to it. */
  glow: string;
  glowGain: number;
  paint: number;
  /** The violet light along its outline: colour, strength, and how close to the edge (higher: closer). */
  rim: string;
  rimGain: number;
  rimPower: number;
  /**
   * How much of that light its faces turned up keep (a flat top seen almost edge-on is no outline),
   * and how much darker they are.
   */
  topRim: number;
  topShade: number;
  /** The dissolve's grain, per model unit. */
  grain: number;
}

const LOOKS = {
  island: {
    tint: '#9C9CC6',
    desat: 0.62,
    roughness: 0.82,
    metalness: 0.05,
    key: 'pale',
    keyRange: [0.07, 0.24],
    glow: '#C9B6FF',
    glowGain: 1,
    paint: 0.4,
    rim: '#A87BFF',
    rimGain: 0.55,
    rimPower: 2.6,
    topRim: 0.1,
    topShade: 0.3,
    grain: 15,
  },
  portal: {
    tint: '#A9A3D6',
    desat: 0.45,
    roughness: 0.75,
    metalness: 0.08,
    key: 'violet',
    keyRange: [0.06, 0.2],
    glow: '#B57BFF',
    glowGain: 1.6,
    paint: 0.5,
    rim: '#B794FF',
    rimGain: 0.7,
    rimPower: 2.4,
    topRim: 0.55,
    topShade: 0,
    grain: 12,
  },
  ledge: {
    tint: '#A8A4CC',
    desat: 0.4,
    roughness: 0.8,
    metalness: 0.05,
    key: 'violet',
    keyRange: [0.07, 0.3],
    glow: '#C084FC',
    glowGain: 1.7,
    paint: 0.6,
    rim: '#9F7AEA',
    rimGain: 0.45,
    rimPower: 2.6,
    topRim: 0.35,
    topShade: 0.1,
    grain: 12,
  },
  vigil: {
    tint: '#B8B4D8',
    desat: 0.12,
    roughness: 0.62,
    metalness: 0.06,
    key: 'violet',
    keyRange: [0.04, 0.14],
    glow: '#A855F7',
    glowGain: 0.55,
    paint: 0.2,
    rim: '#B794FF',
    rimGain: 1.25,
    rimPower: 2.2,
    topRim: 1,
    topShade: 0,
    grain: 16,
  },
} satisfies Record<string, Look>;

interface LookUniforms {
  uGlowColor: { value: THREE.Color };
  uGlow: { value: number };
  uRimColor: { value: THREE.Color };
  uRim: { value: number };
  uReveal: { value: number };
  uNode: { value: THREE.Matrix4 };
  /** The wind in a coat (a material made with `coat` only): its clock (s), and how far it moves the cloth (0: still). */
  uWindTime: { value: number };
  uWindAmp: { value: number };
  uToMesh: { value: THREE.Matrix3 };
}

/** Where a model's coat is, for the wind (see FIGURE.coat). */
interface Coat {
  axis: readonly [number, number];
  downwind: readonly [number, number];
  from: number;
  to: number;
}

/**
 * The wind in a coat, in the model's own units: the cloth downwind of the body flaps up and down and
 * to and fro, in waves running out along it to its ends, more the farther out it is (nothing at the
 * body, its hands and legs, or above its shoulders). Its feet are left where they stand.
 */
function coatWindGlsl(coat: Coat) {
  const f = (v: number) => v.toFixed(4);
  const len = Math.hypot(coat.downwind[0], coat.downwind[1]) || 1;
  const [dx, dz] = [coat.downwind[0] / len, coat.downwind[1] / len];
  const k = (2 * Math.PI) / WIND.wavelength;
  const omega = (2 * Math.PI) / WIND.period;
  return /* glsl */ `
  uniform float uWindTime;
  uniform float uWindAmp;
  uniform mat3 uToMesh;
  vec3 coatWind(vec3 p) {
    vec2 down = vec2(${f(dx)}, ${f(dz)});
    float along = dot(p.xz - vec2(${f(coat.axis[0])}, ${f(coat.axis[1])}), down);
    float w = smoothstep(${f(coat.from)}, ${f(coat.to)}, along) * smoothstep(0.03, 0.12, p.y) * (1.0 - smoothstep(0.8, 0.88, p.y));
    w *= w;
    float phase = along * ${f(k)} - uWindTime * ${f(omega)} + p.y * 5.0;
    float gust = 1.0 + ${f(WIND.gust)} * sin(uWindTime * 0.53) * sin(uWindTime * 0.31 + 1.3);
    vec3 across = vec3(-down.y, 0.0, down.x);
    vec3 o = vec3(0.0, sin(phase), 0.0) + across * (0.7 * sin(phase * 0.83 + 1.2)) + vec3(down.x, 0.0, down.y) * (0.3 * sin(phase * 0.5 - 0.6));
    return o * (w * uWindAmp * gust);
  }`;
}

/**
 * A model's own material, lit for the night: its colour eased and tinted, its glowing parts found by
 * their colour (none of the downloads has an emission map) and lit, a violet light along its outline
 * (brightest toward the gate, above and to the right), and a dissolve that brings it out of the dark
 * (uReveal 0 to 1, its edge glowing). `node` is the mesh's place in its model (its positions are
 * stored quantised): the shader finds each point in the model's own units.
 */
function lookMaterial(source: THREE.MeshStandardMaterial, look: Look, node: THREE.Matrix4, kind: string, coat?: Coat) {
  const material = new THREE.MeshStandardMaterial({
    map: source.map,
    normalMap: source.normalMap,
    normalScale: source.normalScale.clone(),
    color: look.tint,
    roughness: look.roughness,
    metalness: look.metalness,
  });
  const uniforms: LookUniforms = {
    uGlowColor: { value: new THREE.Color(look.glow) },
    uGlow: { value: look.glowGain },
    uRimColor: { value: new THREE.Color(look.rim) },
    uRim: { value: look.rimGain },
    uReveal: { value: 1 },
    uNode: { value: node },
    uWindTime: { value: 0 },
    uWindAmp: { value: 0 },
    uToMesh: { value: new THREE.Matrix3().setFromMatrix4(node).invert() },
  };
  const f = (v: number) => v.toFixed(4);
  const key =
    look.key === 'pale'
      ? `smoothstep(${f(look.keyRange[0])}, ${f(look.keyRange[1])}, texel.g)`
      : `smoothstep(${f(look.keyRange[0])}, ${f(look.keyRange[1])}, min(texel.r, texel.b) - texel.g)`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform mat4 uNode;
        varying vec3 vObj;
        ${coat ? coatWindGlsl(coat) : ''}`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vObj = (uNode * vec4(transformed, 1.0)).xyz;
        ${coat ? 'transformed += uToMesh * coatWind(vObj);' : ''}`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uGlowColor;
        uniform float uGlow;
        uniform vec3 uRimColor;
        uniform float uRim;
        uniform float uReveal;
        varying vec3 vObj;
        float pathHash(vec3 p) {
          p = fract(p * 0.1031);
          p += dot(p, p.zyx + 31.32);
          return fract((p.x + p.y) * p.z);
        }
        float pathNoise(vec3 p) {
          vec3 i = floor(p);
          vec3 u = fract(p);
          u = u * u * (3.0 - 2.0 * u);
          return mix(
            mix(mix(pathHash(i), pathHash(i + vec3(1.0, 0.0, 0.0)), u.x), mix(pathHash(i + vec3(0.0, 1.0, 0.0)), pathHash(i + vec3(1.0, 1.0, 0.0)), u.x), u.y),
            mix(mix(pathHash(i + vec3(0.0, 0.0, 1.0)), pathHash(i + vec3(1.0, 0.0, 1.0)), u.x), mix(pathHash(i + vec3(0.0, 1.0, 1.0)), pathHash(i + vec3(1.0, 1.0, 1.0)), u.x), u.y),
            u.z);
        }`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float glowKey = 0.0;
        #ifdef USE_MAP
          vec3 texel = sampledDiffuseColor.rgb;
          glowKey = ${key};
          float grey = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(grey), ${f(look.desat)} * (1.0 - glowKey));
          diffuseColor.rgb *= 1.0 - ${f(look.paint)} * glowKey;
        #endif
        // Out of the dark: grain by grain, as uReveal goes from 0 to 1.
        float grain = pathNoise(vObj * ${f(look.grain)}) * 0.7 + pathNoise(vObj * ${f(look.grain * 3.1)}) * 0.3;
        float cut = uReveal * 1.1 - 0.05;
        if (grain > cut) discard;
        float edge = (1.0 - smoothstep(0.0, 0.045, cut - grain)) * step(uReveal, 0.999);`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += uGlowColor * glowKey * uGlow;
        float facing = clamp(normal.z, 0.0, 1.0);
        float toward = clamp(dot(normal.xy, vec2(0.54, 0.84)), 0.0, 1.0);
        float up = smoothstep(0.55, 0.92, normal.y);
        diffuseColor.rgb *= 1.0 - ${f(look.topShade)} * up;
        totalEmissiveRadiance += uRimColor * pow(1.0 - facing, ${f(look.rimPower)}) * (0.35 + 0.65 * toward) * uRim * mix(1.0, ${f(look.topRim)}, up);
        totalEmissiveRadiance += mix(uRimColor, uGlowColor, 0.35) * edge * 1.5;`
      );
  };
  material.customProgramCacheKey = () => `experience-${kind}-v4`;
  return { material, uniforms };
}

/** A soft round light (white, for additive glows). */
function glowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.18, 'rgba(255,255,255,0.62)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.18)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function glowMaterial(map: THREE.Texture, color: string) {
  return new THREE.MeshBasicMaterial({ map, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 });
}

/**
 * Lightning: a ribbon along a bolt's line, its light climbing it in pulses (toward its start), its
 * ends kept on the islands as they float (uLift).
 */
function boltMaterial(seed: number) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uSeed: { value: seed * 0.37 },
      uLift: { value: new THREE.Vector2() },
      uColor: { value: new THREE.Color('#8B5CF6') },
      uCore: { value: new THREE.Color('#F3E8FF') },
    },
    vertexShader: /* glsl */ `
      attribute vec2 aRibbon;
      uniform vec2 uLift;
      varying vec2 vRibbon;
      void main() {
        vRibbon = aRibbon;
        // Its ends go where the islands they join have floated to (CSS px down, at its start and its end).
        vec3 p = position;
        p.y -= mix(uLift.x, uLift.y, aRibbon.x);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      uniform float uSeed;
      uniform vec3 uColor;
      uniform vec3 uCore;
      varying vec2 vRibbon;
      void main() {
        float s = vRibbon.x;
        float across = vRibbon.y;
        float core = exp(-across * across * 34.0);
        float halo = exp(-across * across * 4.0);
        float p = fract(s * 2.2 + uTime * 0.42 + uSeed);
        float pulse = smoothstep(0.0, 0.1, p) * (1.0 - smoothstep(0.1, 0.42, p));
        float flicker = 0.82 + 0.18 * sin(uTime * 11.0 + s * 37.0 + uSeed * 9.0);
        float ends = smoothstep(0.0, 0.06, s) * (1.0 - smoothstep(0.9, 1.0, s));
        float a = (core * (0.5 + 1.1 * pulse) + halo * (0.16 + 0.32 * pulse)) * flicker * ends * uOpacity;
        gl_FragColor = vec4(mix(uColor, uCore, core * (0.35 + 0.65 * pulse)), a);
      }`,
  });
}

/** A bolt's ribbon, in the world (y up): `width` across, its line from boltPoints. */
function boltGeometry(points: [number, number][], width: number) {
  const n = points.length;
  const position = new Float32Array(n * 2 * 3);
  const ribbon = new Float32Array(n * 2 * 2);
  let length = 0;
  const along: number[] = [0];
  for (let k = 1; k < n; k++) {
    length += Math.hypot(points[k][0] - points[k - 1][0], points[k][1] - points[k - 1][1]);
    along.push(length);
  }
  for (let k = 0; k < n; k++) {
    const a = points[Math.max(0, k - 1)];
    const b = points[Math.min(n - 1, k + 1)];
    let tx = b[0] - a[0];
    let ty = -(b[1] - a[1]);
    const tl = Math.hypot(tx, ty) || 1;
    tx /= tl;
    ty /= tl;
    const [x, y] = points[k];
    for (let side = 0; side < 2; side++) {
      const sign = side === 0 ? -1 : 1;
      const v = (k * 2 + side) * 3;
      position[v] = x + -ty * sign * (width / 2);
      position[v + 1] = -y + tx * sign * (width / 2);
      position[v + 2] = 0;
      ribbon[(k * 2 + side) * 2] = length > 0 ? along[k] / length : 0;
      ribbon[(k * 2 + side) * 2 + 1] = sign;
    }
  }
  // Wound to face the camera (counter-clockwise as seen from the viewer).
  const index: number[] = [];
  for (let k = 0; k + 1 < n; k++) {
    const a = k * 2;
    index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('aRibbon', new THREE.BufferAttribute(ribbon, 2));
  geometry.setIndex(index);
  return geometry;
}

/** The first mesh of a loaded model, and its place in the model. */
function meshOf(scene: THREE.Group) {
  let found: THREE.Mesh | null = null;
  scene.traverse((o) => {
    if (!found && (o as THREE.Mesh).isMesh) found = o as THREE.Mesh;
  });
  const mesh = found as THREE.Mesh | null;
  if (!mesh) throw new Error('no mesh in model');
  scene.updateMatrixWorld(true);
  return { mesh, node: mesh.matrixWorld.clone(), material: mesh.material as THREE.MeshStandardMaterial };
}

/** A copy of a model's mesh (shared geometry) at its place in the model, with `material`. */
function placed(source: { mesh: THREE.Mesh; node: THREE.Matrix4 }, material: THREE.Material) {
  const mesh = new THREE.Mesh(source.mesh.geometry, material);
  mesh.matrixAutoUpdate = false;
  mesh.matrix.copy(source.node);
  return mesh;
}

/** Where a model's surface is, under (x, z) in its own units: its highest point there (or `fallback`). */
function surfaceAt(source: { mesh: THREE.Mesh; node: THREE.Matrix4 }, x: number, zs: number[], fallback: number) {
  const holder = new THREE.Group();
  const mesh = placed(source, new THREE.MeshBasicMaterial());
  holder.add(mesh);
  holder.updateMatrixWorld(true);
  const ray = new THREE.Raycaster();
  let best = -Infinity;
  for (const z of zs) {
    ray.set(new THREE.Vector3(x, 5, z), new THREE.Vector3(0, -1, 0));
    const hit = ray.intersectObject(mesh, false)[0];
    if (hit) best = Math.max(best, hit.point.y);
  }
  (mesh.material as THREE.Material).dispose();
  return best > -Infinity ? best : fallback;
}

interface IslandRig {
  group: THREE.Group;
  uniforms: LookUniforms;
  rune: THREE.Mesh;
  runeMaterial: THREE.MeshBasicMaterial;
  /** How lit it is, eased toward 1 while its card is pointed at or focused, and back to 0. */
  lit: number;
}

interface WorldProps {
  store: PathStore;
  count: number;
  wrap: RefObject<HTMLDivElement | null>;
  seen: boolean;
  moving: boolean;
  frameMs: number;
  onReady: () => void;
}

function World({ store, count, wrap, seen, moving, frameMs, onReady }: WorldProps) {
  const island = useGLTF(MODELS.island, false, true);
  const portal = useGLTF(MODELS.portal, false, true);
  const ledge = useGLTF(MODELS.ledge, false, true);
  const vigil = useGLTF(MODELS.vigil, false, true);
  const advance = useThree((s) => s.advance);
  const get = useThree((s) => s.get);

  const world = useMemo(() => {
    const root = new THREE.Group();
    const glow = glowTexture();
    const disposables: { dispose: () => void }[] = [glow];

    // An island a role.
    const islandSource = meshOf(island.scene);
    const islands: IslandRig[] = Array.from({ length: count }, () => {
      const { material, uniforms } = lookMaterial(islandSource.material, LOOKS.island, islandSource.node, 'island');
      const group = new THREE.Group();
      group.rotation.x = VIEW.tilt * (Math.PI / 180);
      const holder = new THREE.Group();
      const offset = new THREE.Group();
      offset.position.y = -ISLAND.top;
      offset.add(placed(islandSource, material));
      holder.add(offset);
      const runeMaterial = glowMaterial(glow, '#B79CFF');
      const rune = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), runeMaterial);
      group.add(holder, rune);
      group.visible = false;
      root.add(group);
      disposables.push(material, runeMaterial, rune.geometry);
      return { group, uniforms, rune, runeMaterial, lit: 0 };
    });

    // The gate, its orb's light behind it.
    const portalSource = meshOf(portal.scene);
    const portalLook = lookMaterial(portalSource.material, LOOKS.portal, portalSource.node, 'portal');
    const gate = new THREE.Group();
    gate.rotation.x = VIEW.tilt * (Math.PI / 180);
    const gateHolder = new THREE.Group();
    gateHolder.add(placed(portalSource, portalLook.material));
    const orbMaterial = glowMaterial(glow, '#B47CFF');
    const orb = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), orbMaterial);
    gate.add(gateHolder, orb);
    gate.visible = false;
    root.add(gate);
    disposables.push(portalLook.material, orbMaterial, orb.geometry);

    // The rock at the foot, and the figure on it.
    const ledgeSource = meshOf(ledge.scene);
    const ledgeLook = lookMaterial(ledgeSource.material, LOOKS.ledge, ledgeSource.node, 'ledge');
    const vigilSource = meshOf(vigil.scene);
    const vigilLook = lookMaterial(vigilSource.material, LOOKS.vigil, vigilSource.node, 'vigil', FIGURE.coat);
    const foot = new THREE.Group();
    foot.rotation.x = VIEW.tilt * (Math.PI / 180);
    const ledgeHolder = new THREE.Group();
    ledgeHolder.add(placed(ledgeSource, ledgeLook.material));
    const figure = new THREE.Group();
    figure.add(placed(vigilSource, vigilLook.material));
    foot.add(ledgeHolder, figure);
    foot.visible = false;
    root.add(foot);
    disposables.push(ledgeLook.material, vigilLook.material);

    // Lightning and loose rocks (chips of the ledge's rock, its cracks lit): made for each layout.
    const bolts = new THREE.Group();
    const debris = new THREE.Group();
    root.add(bolts, debris);
    const debrisLook = lookMaterial(ledgeSource.material, { ...LOOKS.ledge, rimGain: 0.7, topRim: 1, topShade: 0 }, ledgeSource.node, 'debris');
    disposables.push(debrisLook.material);

    return {
      root,
      islands,
      gate,
      gateHolder,
      orb,
      orbMaterial,
      portalUniforms: portalLook.uniforms,
      foot,
      ledgeHolder,
      ledgeSource,
      figure,
      footUniforms: [ledgeLook.uniforms, vigilLook.uniforms],
      coatUniforms: vigilLook.uniforms,
      bolts,
      debris,
      debrisMaterial: debrisLook.material,
      disposables,
    };
  }, [island, portal, ledge, vigil, count]);

  useEffect(
    () => () => {
      for (const d of world.disposables) d.dispose();
      for (const child of world.bolts.children) {
        const mesh = child as THREE.Mesh;
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      }
    },
    [world]
  );

  const ready = useRef(onReady);
  useEffect(() => {
    ready.current = onReady;
  }, [onReady]);

  // The cards back where they stand once the islands stop floating (reduced motion) or the stage goes.
  useEffect(
    () => () => {
      for (let i = 0; i < count; i++) {
        const card = store.card(i);
        if (card) card.style.transform = '';
      }
    },
    [moving, store, count]
  );

  useEffect(() => {
    if (!seen) return;
    const el = wrap.current;
    if (!el) return;
    const tilt = VIEW.tilt * (Math.PI / 180);
    let raf = 0;
    let placedFrame: PathFrame | null = null;
    let layout: SceneLayout | null = null;
    let anchored = Number.NaN;
    let last = -Infinity;
    let drawn = false;
    let debrisSpin: { yaw: number; phase: number; y: number; size: number }[] = [];
    let portalBase = 0;
    /** How far each island has floated down (CSS px) this frame; its card is moved as far. */
    const float = new Float32Array(count);

    /** Puts everything where the page now has it. */
    const place = (frame: PathFrame) => {
      layout = sceneLayout(frame);
      const { islands, portal: gate, ledge: rock, figure, bolts, debris } = layout;
      world.islands.forEach((rig, i) => {
        const p = islands[i];
        rig.group.visible = !!p && p.width > 0;
        if (!p) return;
        rig.group.position.set(p.cx, -p.top, 0);
        const holder = rig.group.children[0];
        holder.scale.set(p.width, p.width * ISLAND.squash[0], p.width * ISLAND.squash[1]);
        const [rx, ry, rz] = ISLAND.rune;
        rig.rune.position.set(rx * p.width, (ry - ISLAND.top) * p.width * ISLAND.squash[0], rz * p.width * ISLAND.squash[1] + 2);
        rig.rune.scale.setScalar(p.width * 0.2);
      });

      world.gate.visible = !!gate;
      if (gate) {
        portalBase = -gate.tip;
        world.gate.position.set(gate.cx, portalBase, 0);
        world.gateHolder.scale.setScalar(gate.width);
        const [ox, oy, oz] = PORTAL.orb;
        world.orb.position.set(ox * gate.width, oy * gate.width, (oz - 0.16) * gate.width);
        world.orb.scale.setScalar(gate.width * PORTAL.orbRadius * 5.2);
      }

      world.foot.visible = true;
      world.foot.position.set(rock.cx, -rock.base, 0);
      world.ledgeHolder.scale.setScalar(rock.width);
      const across = (figure.x - rock.cx) / rock.width;
      const ground = surfaceAt(world.ledgeSource, across, [-0.12, -0.04, 0.04], FIGURE.ledgeHeight);
      world.figure.position.set(figure.x - rock.cx, ground * rock.width - 2, -0.02 * rock.width);
      world.figure.scale.setScalar(figure.height);
      world.figure.rotation.y = Math.PI - figure.turn * (Math.PI / 180);

      for (const child of world.bolts.children) {
        const mesh = child as THREE.Mesh;
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      }
      world.bolts.clear();
      for (const bolt of bolts) {
        const mesh = new THREE.Mesh(boltGeometry(boltPoints(bolt, 30, frame.phone ? 4 : 7), frame.phone ? 16 : 24), boltMaterial(bolt.seed));
        mesh.position.z = -3;
        world.bolts.add(mesh);
      }

      world.debris.clear();
      debrisSpin = debris.map((d) => {
        const rand = seeded(d.seed * 131);
        const rock = placed(world.ledgeSource, world.debrisMaterial);
        const holder = new THREE.Group();
        const offset = new THREE.Group();
        offset.position.y = -FIGURE.ledgeHeight / 2;
        offset.add(rock);
        holder.add(offset);
        holder.position.set(d.x, -d.y, -20);
        holder.scale.set(d.size, d.size * (0.8 + rand() * 0.6), d.size * (0.7 + rand() * 0.3));
        holder.rotation.set(tilt + (rand() - 0.5) * 1.6, rand() * Math.PI * 2, (rand() - 0.5) * 1.4);
        world.debris.add(holder);
        return { yaw: holder.rotation.y, phase: rand() * Math.PI * 2, y: -d.y, size: d.size };
      });
      placedFrame = frame;
    };

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const frame = store.frame();
      const section = el.parentElement;
      if (!frame || !section) return;
      let dirty = !drawn;
      if (frame !== placedFrame) {
        place(frame);
        dirty = true;
      }

      // The window: kept round the screen, moved only as the screen nears its edge.
      const vh = window.innerHeight;
      const height = Math.min(frame.height, Math.ceil(vh * WINDOW));
      if (el.style.height !== `${height}px`) el.style.height = `${height}px`;
      const viewTop = -section.getBoundingClientRect().top;
      const maxTop = Math.max(0, frame.height - height);
      const margin = Math.min(vh * EDGE, Math.max(0, (height - vh) / 2));
      const fits =
        !Number.isNaN(anchored) &&
        (anchored <= 0 || viewTop >= anchored + margin) &&
        (anchored >= maxTop || viewTop + vh <= anchored + height - margin);
      if (!fits) {
        const next = Math.round(Math.min(maxTop, Math.max(0, viewTop - (height - vh) / 2)));
        if (next !== anchored) {
          anchored = next;
          el.style.transform = `translate3d(0, ${anchored}px, 0)`;
          dirty = true;
        }
      }

      // What changes on its own: lights easing toward the card pointed at, islands coming out of the dark.
      const active = store.active();
      let settling = false;
      const t = now / 1000;
      world.islands.forEach((rig, i) => {
        const target = i === active ? 1 : 0;
        if (Math.abs(rig.lit - target) > 0.002) {
          rig.lit += (target - rig.lit) * 0.16;
          settling = true;
        } else rig.lit = target;
        const since = now - store.revealedAt(i);
        const reveal = since >= REVEAL_MS ? 1 : since <= 0 ? 0 : since / REVEAL_MS;
        if (reveal > 0 && reveal < 1) settling = true;
        rig.uniforms.uReveal.value = reveal;
        rig.uniforms.uRim.value = LOOK.islandRim[0] + (LOOK.islandRim[1] - LOOK.islandRim[0]) * rig.lit;
        const pulse = moving ? 0.88 + 0.12 * Math.sin(t * 1.7 + i * 1.3) : 1;
        rig.runeMaterial.opacity = (LOOK.rune[0] + (LOOK.rune[1] - LOOK.rune[0]) * rig.lit) * pulse * reveal * 0.55;
        rig.uniforms.uGlow.value = LOOKS.island.glowGain * (1 + rig.lit * 0.9);
        const p = layout?.islands[i];
        if (!p) return;
        // Floating, its card on it; and risen a little with its card when that is pointed at (both
        // keep still under reduced motion).
        const pace = FLOAT.period * (1 + FLOAT.spread * ((i % 3) - 1));
        const swing = Math.min(FLOAT.max, Math.max(FLOAT.min, p.width * FLOAT.share));
        float[i] = moving ? swing * Math.sin((t * 2 * Math.PI) / pace + i * 1.9) : 0;
        rig.group.position.y = -(p.top + float[i]) + (moving ? LOOK.lift * rig.lit : 0);
        rig.group.rotation.y = moving ? FLOAT.sway * Math.sin(t * 0.31 + i * 2.3) : 0;
      });
      const gateReveal = Math.min(1, Math.max(0, (now - store.revealedAt(0)) / (REVEAL_MS * 1.4)));
      const footReveal = Math.min(1, Math.max(0, (now - store.revealedAt(count - 1)) / (REVEAL_MS * 1.4)));
      if ((gateReveal > 0 && gateReveal < 1) || (footReveal > 0 && footReveal < 1)) settling = true;
      world.portalUniforms.uReveal.value = gateReveal;
      for (const u of world.footUniforms) u.uReveal.value = footReveal;
      world.orbMaterial.opacity = gateReveal * (moving ? 0.62 + 0.1 * Math.sin(t * 1.1) : 0.66);
      world.gate.position.y = portalBase + (moving ? Math.sin(t * 0.9) * 4 : 0);

      const animate = moving && now - last >= frameMs - 1;
      if (!dirty && !settling && !animate) return;

      // Each card where its island has floated to (in the frame drawn now, so they move as one).
      if (moving)
        for (let i = 0; i < count; i++) {
          const card = store.card(i);
          if (card) card.style.transform = `translate3d(0, ${float[i].toFixed(2)}px, 0)`;
        }

      // The wind in the figure's coat.
      world.coatUniforms.uWindTime.value = t;
      world.coatUniforms.uWindAmp.value = moving ? WIND.amplitude : 0;

      // The lightning, its ends on the islands it joins (the last bolt's foot on the rock), and the loose rocks.
      world.bolts.children.forEach((child, i) => {
        const material = (child as THREE.Mesh).material as THREE.ShaderMaterial;
        material.uniforms.uTime.value = moving ? t : 0;
        (material.uniforms.uLift.value as THREE.Vector2).set(float[i] ?? 0, i + 1 < count ? float[i + 1] : 0);
        // Each bolt shows once both the islands it joins have come out of the dark.
        const a = Math.min(1, Math.max(0, (now - store.revealedAt(i)) / REVEAL_MS));
        const b = Math.min(1, Math.max(0, (now - store.revealedAt(Math.min(count - 1, i + 1))) / REVEAL_MS));
        material.uniforms.uOpacity.value = Math.min(a, b) * 0.95;
      });
      world.debris.children.forEach((holder, i) => {
        const spin = debrisSpin[i];
        if (!spin) return;
        holder.position.y = spin.y + (moving ? Math.sin(t * 0.8 + spin.phase) * spin.size * 0.12 : 0);
        holder.rotation.y = spin.yaw + (moving ? t * 0.12 : 0);
      });

      const { size, camera } = get();
      camera.position.set(frame.width / 2, -(anchored + size.height / 2), DISTANCE);
      camera.updateMatrixWorld();
      advance(now / 1000);
      last = now;
      if (!drawn) {
        drawn = true;
        ready.current();
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [seen, moving, frameMs, world, store, count, wrap, advance, get]);

  return (
    <>
      <hemisphereLight args={[LOOK.sky, LOOK.ground, LOOK.ambient]} />
      <directionalLight color={LOOK.key} intensity={LOOK.keyIntensity} position={LOOK.keyFrom} />
      <directionalLight color={LOOK.back} intensity={LOOK.backIntensity} position={LOOK.backFrom} />
      <primitive object={world.root} />
    </>
  );
}

for (const url of Object.values(MODELS)) useGLTF.preload(url, false, true);

export interface ExperienceStageProps {
  store: PathStore;
  /** The section is on screen (and nothing is over it): draw. */
  seen: boolean;
  /** Its lights move (no reduced motion). */
  moving: boolean;
  /** It has drawn: shown. */
  live: boolean;
  /** Called once it has drawn. */
  onReady: () => void;
}

export default function ExperienceStage({ store, seen, moving, live, onReady }: ExperienceStageProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const coarse = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
  return (
    <div
      ref={wrap}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-x-0 top-0 transition-opacity duration-700 ${live ? 'opacity-100' : 'opacity-0'}`}
      style={{ height: Math.ceil((typeof window === 'undefined' ? 900 : window.innerHeight) * WINDOW) }}
    >
      <Canvas
        orthographic
        frameloop="never"
        flat
        dpr={[1, coarse ? 1.25 : 1.5]}
        camera={{ position: [0, 0, DISTANCE], zoom: 1, near: 1, far: DISTANCE * 2 }}
        gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
        resize={{ scroll: false }}
      >
        <Suspense fallback={null}>
          <World store={store} count={store.count} wrap={wrap} seen={seen} moving={moving} frameMs={1000 / (coarse ? TOUCH_FPS : FPS)} onReady={onReady} />
        </Suspense>
      </Canvas>
    </div>
  );
}
