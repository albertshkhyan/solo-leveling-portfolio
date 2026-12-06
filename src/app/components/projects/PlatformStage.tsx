import { useGLTF } from '@react-three/drei';
import { Canvas, useThree } from '@react-three/fiber';
import { cancelFrame, frame, type FrameData, type MotionValue } from 'motion/react';
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { Project } from '@/types';
import { ringOffset, slotFor, type CoverflowLayout } from './coverflow';
import { PLATFORM, VIEW, bobAt, floatClock, phaseOf } from './platform';

/**
 * The platforms the Projects cards float above: one canvas across the row draws every card's
 * Runestone Reliquary under it, turning slowly, its runes lit in its project's colour and its top
 * in the light of the card above it. The cards are HTML, over this canvas: it is seen as they are,
 * from a little above with no perspective, one unit to a CSS pixel, so each platform stands where
 * its card's stand point is, at its card's size, as the row moves.
 *
 * It draws in step with the cards: in the same animation frame as the row's motion places them
 * (motion's frame loop, not three's), and only when there is something new: the row moving (every
 * display frame), or, while it is on screen, the platforms turning (60 frames a second, 30 on a
 * touch screen). Without motion (reduced motion) they stand still; off screen it draws nothing.
 */

const LOOK = {
  /** The stone: its texture times this, darker and cooler for the night, and how rough it is. */
  stone: '#8a91ad',
  roughness: 0.86,
  metalness: 0.06,
  /** How much of the runes' painted violet gives way to their light. */
  paint: 0.8,
  /** How bright the runes shine: under the cards to the sides, and under the middle one. */
  rune: [0.8, 2.1],
  /** The softer light they spill onto the stone around them, a share of theirs. */
  spill: 0.35,
  /** The light the card above casts on its platform's top: to the sides, and in the middle. */
  top: [0.05, 0.2],
  /** That light dims by this share as the card floats up to the top of its rise. */
  topDim: 0.35,
  /** How dark its shadow on the ground is (PLATFORM.shadow: how wide). */
  shadow: 0.75,
  /** The sky's light and the ground's. */
  sky: '#9aa3e6',
  ground: '#140f24',
  ambient: 1.6,
  /** The moon's light: high and to the right (as the backdrop's moon is), toward the viewer. */
  moon: '#d6defc',
  moonIntensity: 2.4,
  moonFrom: [1.1, 1.6, 1.3] as [number, number, number],
  /** A violet light from behind, along their outlines. */
  rim: '#8b5cf6',
  rimIntensity: 3.2,
  rimFrom: [-1.4, 0.7, -1.6] as [number, number, number],
  /** Frames a second while they only turn: on a desktop, and on a touch screen. As the row moves, every display frame. */
  fps: 60,
  touchFps: 30,
} as const;

/** How far the camera is from the row (CSS px): far enough that nothing reaches it. */
const DISTANCE = 2000;

// Fetched as soon as this module is (the carousel loads it as the section nears the screen).
useGLTF.preload(PLATFORM.url, false, true);

interface RuneUniforms {
  uGlow: { value: THREE.Color };
  uRune: { value: number };
  uTop: { value: number };
  uNode: { value: THREE.Matrix4 };
}

/**
 * The stone, its runes found by their colour (there is no emission map: the texture paints them
 * violet), their paint giving way to their light in the project's colour; and its top lit from
 * above. `node` is the mesh's place in the model (its positions are stored quantised): the shader
 * finds where on the platform each point is in the model's own units (the base's centre at 0, a
 * diameter of about 1).
 */
function platformMaterial(map: THREE.Texture | null, glow: string, node: THREE.Matrix4) {
  const material = new THREE.MeshStandardMaterial({
    map,
    color: LOOK.stone,
    roughness: LOOK.roughness,
    metalness: LOOK.metalness,
    transparent: true,
    side: THREE.FrontSide,
  });
  const uniforms: RuneUniforms = {
    uGlow: { value: new THREE.Color(glow) },
    uRune: { value: LOOK.rune[0] },
    uTop: { value: LOOK.top[0] },
    uNode: { value: node },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform mat4 uNode;
        varying vec3 vObj;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vObj = (uNode * vec4(transformed, 1.0)).xyz;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uGlow;
        uniform float uRune;
        uniform float uTop;
        varying vec3 vObj;`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float rune = 0.0;
        float spill = 0.0;
        #ifdef USE_MAP
          // The runes are the texture's violet: blue well over red and green.
          rune = smoothstep(0.05, 0.16, sampledDiffuseColor.b - max(sampledDiffuseColor.r, sampledDiffuseColor.g));
          // The same, blurred (a smaller mip): the light they spill around them.
          vec3 soft = texture2D(map, vMapUv, 3.0).rgb;
          spill = smoothstep(0.02, 0.1, soft.b - max(soft.r, soft.g));
          diffuseColor.rgb *= 1.0 - ${LOOK.paint.toFixed(2)} * rune;
        #endif`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // Its top (the model's is 0.47 to 0.49 high), brightest under the card's middle.
        float across = length(vObj.xz) * 2.0;
        float top = smoothstep(0.44, 0.47, vObj.y) * (1.0 - smoothstep(0.45, 1.0, across));
        totalEmissiveRadiance += uGlow * ((rune + spill * ${LOOK.spill.toFixed(2)}) * uRune + top * uTop);`
      );
  };
  material.customProgramCacheKey = () => 'reliquary-runes-v1';
  return { material, uniforms };
}

/** Its shadow on the ground: dark under it, fading out a little past its foot. */
function shadowMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uOpacity: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        float a = 1.0 - smoothstep(0.45, 1.0, length(vUv - 0.5) * 2.0);
        gl_FragColor = vec4(0.0, 0.0, 0.0, a * a * ${LOOK.shadow.toFixed(2)} * uOpacity);
      }`,
  });
}

interface Stand {
  group: THREE.Group;
  material: THREE.MeshStandardMaterial;
  uniforms: RuneUniforms;
  shadow: THREE.ShaderMaterial;
  phase: number;
}

interface PlatformsProps {
  projects: Project[];
  at: MotionValue<number>;
  layout: CoverflowLayout;
  cardWidth: number;
  /** Where the platforms stand: CSS px down from the canvas's top. */
  ground: number;
  /** They turn, and their tops follow their cards' rise and fall. */
  moving: boolean;
  /** The row is on screen: draw as it changes. */
  seen: boolean;
  /** Ms between frames while they only turn. */
  frameMs: number;
  onReady: () => void;
}

function Platforms({ projects, at, layout, cardWidth, ground, moving, seen, frameMs, onReady }: PlatformsProps) {
  const { scene } = useGLTF(PLATFORM.url, false, true);
  const advance = useThree((s) => s.advance);
  const height = useThree((s) => s.size.height);

  // One platform a project: the model's mesh (shared), each with its own material and shadow.
  const { root, stands, plane } = useMemo(() => {
    let source: THREE.Mesh | null = null;
    scene.traverse((o) => {
      if (!source && (o as THREE.Mesh).isMesh) source = o as THREE.Mesh;
    });
    const mesh = source as THREE.Mesh | null;
    const root = new THREE.Group();
    const plane = new THREE.PlaneGeometry(PLATFORM.shadow, PLATFORM.shadow).rotateX(-Math.PI / 2);
    if (!mesh) return { root, stands: [] as Stand[], plane };
    scene.updateMatrixWorld(true);
    const node = mesh.matrixWorld.clone();
    const map = (mesh.material as THREE.MeshStandardMaterial).map ?? null;
    const stands = projects.map((p, i): Stand => {
      const { material, uniforms } = platformMaterial(map, p.glowColor, node);
      const body = new THREE.Mesh(mesh.geometry, material);
      body.matrixAutoUpdate = false;
      body.matrix.copy(node);
      body.renderOrder = 1;
      const shadow = shadowMaterial();
      const foot = new THREE.Mesh(plane, shadow);
      foot.position.y = 0.002;
      const group = new THREE.Group();
      group.add(foot, body);
      group.visible = false;
      root.add(group);
      return { group, material, uniforms, shadow, phase: phaseOf(i) };
    });
    return { root, stands, plane };
  }, [scene, projects]);

  useEffect(
    () => () => {
      for (const s of stands) {
        s.material.dispose();
        s.shadow.dispose();
      }
      plane.dispose();
    },
    [stands, plane]
  );

  /** Each platform under its card as the row is at `ms` (performance.now()), then the frame. */
  const draw = useCallback(
    (ms: number) => {
      const v = at.get();
      const baseY = (height / 2 - ground) / VIEW.cos;
      // They turn and glow by the float clock: still while a device is away from its card.
      const t = floatClock.now(ms);
      const turn = moving ? ((t / 1000) * Math.PI * 2) / PLATFORM.turn : 0;
      stands.forEach((s, i) => {
        const offset = ringOffset(i, v, stands.length);
        const slot = slotFor(offset, layout, cardWidth);
        s.group.visible = slot.opacity > 0.004;
        if (!s.group.visible) return;
        s.group.position.set(slot.x, baseY, 0);
        s.group.scale.setScalar(PLATFORM.diameter * slot.scale);
        s.group.rotation.y = s.phase + turn;
        const middle = 1 - Math.min(1, Math.abs(offset));
        const rise = moving ? bobAt(t, s.phase) / PLATFORM.bob : 0;
        s.uniforms.uRune.value = LOOK.rune[0] + (LOOK.rune[1] - LOOK.rune[0]) * middle;
        s.uniforms.uTop.value = (LOOK.top[0] + (LOOK.top[1] - LOOK.top[0]) * middle) * (1 - LOOK.topDim * rise);
        s.material.opacity = slot.opacity;
        s.shadow.uniforms.uOpacity.value = slot.opacity;
      });
      advance(ms / 1000);
    },
    [at, height, ground, moving, stands, layout, cardWidth, advance]
  );

  // Drawn at once when they load, and whenever the canvas changes size (which clears it) or the
  // row's layout changes; shown from the next frame.
  useLayoutEffect(() => draw(performance.now()), [draw]);
  useEffect(() => {
    const id = requestAnimationFrame(() => onReady());
    return () => cancelAnimationFrame(id);
  }, [onReady]);

  // On screen: drawn as the row moves, and while they turn.
  useEffect(() => {
    if (!seen) return;
    let dirty = true;
    let last = -Infinity;
    const unsubscribe = at.on('change', () => {
      dirty = true;
    });
    const tick = ({ timestamp }: FrameData) => {
      if (!dirty && !(moving && timestamp - last >= frameMs - 1)) return;
      dirty = false;
      last = timestamp;
      draw(timestamp);
    };
    frame.render(tick, true);
    return () => {
      cancelFrame(tick);
      unsubscribe();
    };
  }, [seen, moving, frameMs, at, draw]);

  return (
    <>
      <hemisphereLight args={[LOOK.sky, LOOK.ground, LOOK.ambient]} />
      <directionalLight color={LOOK.moon} intensity={LOOK.moonIntensity} position={LOOK.moonFrom} />
      <directionalLight color={LOOK.rim} intensity={LOOK.rimIntensity} position={LOOK.rimFrom} />
      <primitive object={root} />
    </>
  );
}

export interface PlatformStageProps {
  projects: Project[];
  /** The row's place on the ring (the carousel's). */
  at: MotionValue<number>;
  layout: CoverflowLayout;
  cardWidth: number;
  /** Where the cards' platforms stand: CSS px down from this canvas's top. */
  ground: number;
  /** Turning (no reduced motion). */
  moving: boolean;
  /** The row is on screen. */
  seen: boolean;
  /** Called once the platforms are drawn. */
  onReady: () => void;
}

export default function PlatformStage(props: PlatformStageProps) {
  const coarse = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
  return (
    <Canvas
      orthographic
      frameloop="never"
      flat
      dpr={[1, coarse ? 1.5 : 2]}
      camera={{ position: [0, DISTANCE * VIEW.sin, DISTANCE * VIEW.cos], zoom: 1, near: 1, far: DISTANCE * 2 }}
      gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
      resize={{ scroll: false }}
      style={{ pointerEvents: 'none' }}
    >
      <Suspense fallback={null}>
        <Platforms {...props} frameMs={1000 / (coarse ? LOOK.touchFps : LOOK.fps)} />
      </Suspense>
    </Canvas>
  );
}
