import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef } from 'react';
import { useGLTF } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SoldierModelName } from '@/types';
import { celUniforms, figureSpace, findBody, type FigureSpace } from '../dragon/cel';
import { auraMaterial, type AuraLook } from '../dragon/ShadowAura';
import { SHADOW_BLUE } from '../dragon/director';
import { BODY_FRAG, BODY_VERT, INK_FRAG, INK_VERT } from './armyShaders';
import { SOLDIER_MODELS, linear, type CardLook } from './soldierLooks';
import { PLACEHOLDER_HEIGHT, type Emergence } from './summons';

/**
 * One summon of the army, as ShadowArmy.tsx places and drives it: its model in its card's look
 * (soldierLooks.ts), an ink line and an aura of shadow flame (ShadowAura.tsx), rising out of its
 * circle its own way (EMERGE_GLSL) and idling once risen. Or, for a card still waiting for its
 * model, in development builds only, a plain placeholder figure under a hologram's grid: clearly a
 * stand-in, never another character.
 */

/** The styles of rising, as the shaders number them (EMERGE_GLSL's uStyle). */
export const EMERGENCE_STYLE: Record<Emergence, number> = { pool: 0, smoke: 1, darkEnergy: 2, particles: 3, column: 4 };

const LOOK = {
  /** The cards light their soldier with no bloom; here the bloom spreads the glow, so less of it. */
  glow: 1.05,
  light: [-0.35, 0.5, 0.8] as [number, number, number],
  shadeAt: 0.2,
  /** The ink line, as a share of the figure's height, and its colour. */
  ink: 0.0015,
  inkColor: '#04050b',
} as const;

/** The placeholder's look (as a CardLook, its own grid drawn by the shader). */
const PLACEHOLDER_LOOK: CardLook = {
  body: 0.3,
  shade: [0.05, 0.05, 0.12],
  lift: null,
  bright: null,
  edge: [0, 0, 0],
  edgeStrength: 0,
  rim: [0.35, 0.6, 1.0],
  rimAt: [0.6, 0.95],
  rimStrength: 0.9,
};

/** What ShadowArmy sets on a figure each frame. */
export interface FigureFrame {
  /** 0..1 risen (EMERGE_GLSL), and the sink of a pool's rising (metres under the ground). */
  progress: number;
  sink: number;
  /** 0..1 under the pointer (eased). */
  focus: number;
  /** The storm's lightning (its edge light flares). */
  flash: number;
  /** Seconds of scene time (the aura's flames). */
  time: number;
  /** 0..1 of the haze between it and the camera, and the haze's colour. */
  haze: number;
  /** The aura's strength (0 off), and how far out its flames reach (0 at rest, 1 in a surge). */
  aura: number;
  surge: number;
  /** World units per metre (the ink line's thickness goes by it). */
  perMetre: number;
}

export interface FigureHandle {
  /** Placed by the army: metres from between its feet. Its idle (lift, sway, breath) is on `inner`. */
  root: THREE.Group;
  inner: THREE.Group;
  /** Its height (metres). */
  height: number;
  update(frame: FigureFrame): void;
}

/** The uniforms its body, ink line and aura share. */
function sharedUniforms(style: number, aura: THREE.Color, haze: THREE.Color) {
  return {
    uToRoot: { value: new THREE.Matrix4() },
    uToMesh: { value: new THREE.Matrix3() },
    uSinkLocal: { value: new THREE.Vector3() },
    uStyle: { value: style },
    uProgress: { value: 0 },
    uHeight: { value: 2.28 },
    // The aura's (ShadowAura.tsx): no wind on these models (their COLOR_0 alpha is edge light), no sweep.
    uTime: { value: 0 },
    uBreeze: { value: 0 },
    uGust: { value: 0 },
    uSweep: { value: -3 },
    uKeep: { value: 1 },
    uBand: { value: 0.5 },
    uMargin: { value: 0.08 },
    uRagged: { value: 0.12 },
    uEdge: { value: aura.clone() },
    uAura: { value: aura.clone() },
    uHazeColor: { value: haze.clone() },
  };
}

function bodyMaterial(look: CardLook, shared: ReturnType<typeof sharedUniforms>, placeholder: boolean) {
  const cel = celUniforms({ light: LOOK.light, shadeAt: LOOK.shadeAt, shade: '#ffffff', sheen: '#000000', sheenAmount: 0, rim: 0, rimFlash: 0.6 }, SHADOW_BLUE);
  cel.uShade.value = linear(look.shade).multiplyScalar(1 / look.body);
  const band = (term: CardLook['lift']) => (term ? new THREE.Vector3(term[0][0], term[0][1], term[1]) : new THREE.Vector3(0, 1, 0));
  return new THREE.ShaderMaterial({
    vertexShader: BODY_VERT,
    fragmentShader: BODY_FRAG,
    vertexColors: true,
    uniforms: {
      ...cel,
      ...shared,
      uBody: { value: look.body },
      uGlow: { value: LOOK.glow },
      uLift: { value: band(look.lift) },
      uBright: { value: band(look.bright) },
      uEdgeLight: { value: linear(look.edge).multiplyScalar(look.edgeStrength) },
      uCardRim: { value: linear(look.rim).multiplyScalar(look.rimStrength) },
      uCardRimAt: { value: new THREE.Vector2(...look.rimAt) },
      uFocus: { value: 0 },
      uHaze: { value: 0 },
      uPlaceholder: { value: placeholder ? 1 : 0 },
    },
    fog: false,
  });
}

function inkMaterial(shared: ReturnType<typeof sharedUniforms>) {
  return new THREE.ShaderMaterial({
    vertexShader: INK_VERT,
    fragmentShader: INK_FRAG,
    uniforms: { ...shared, uThickness: { value: 0 }, uColor: { value: new THREE.Color(LOOK.inkColor) } },
    side: THREE.BackSide,
    fog: false,
  });
}

interface Materials {
  body: THREE.ShaderMaterial;
  ink: THREE.ShaderMaterial;
  aura: THREE.ShaderMaterial;
  shared: ReturnType<typeof sharedUniforms>;
  meshPerMetre: number;
}

function createMaterials(look: CardLook, style: number, auraColor: string, haze: THREE.Color, placeholder: boolean): Materials {
  const aura = new THREE.Color(auraColor);
  const shared = sharedUniforms(style, aura, haze);
  const auraLook: AuraLook = { shell: 0.035, shellSurge: 0.09, intensity: 0.3, surge: 1.4, core: auraColor, tip: '#3BA4FF', climb: 1.1, scale: 4.5 };
  return {
    body: bodyMaterial(look, shared, placeholder),
    ink: inkMaterial(shared),
    aura: auraMaterial(shared, { uSinkLocal: shared.uSinkLocal }, auraLook, 2.28),
    shared,
    meshPerMetre: 1,
  };
}

/** Dresses `body` in the materials (its texture kept) and draws it twice more: ink line and aura. */
function dress(body: THREE.Mesh, m: Materials, space: FigureSpace, withAura: boolean): void {
  const loaded = body.material as THREE.MeshStandardMaterial;
  m.body.uniforms.uMap.value = loaded.map ?? null;
  m.shared.uToRoot.value.copy(space.toRoot);
  m.shared.uToMesh.value.copy(space.toMesh);
  m.shared.uHeight.value = space.height;
  m.meshPerMetre = new THREE.Vector3(1, 0, 0).applyMatrix3(space.toMesh).length();
  m.aura.uniforms.uHeight.value = space.height;
  body.material = m.body;
  body.frustumCulled = false; // moved in the shader
  body.renderOrder = 2;
  const twin = (material: THREE.Material, renderOrder: number) => {
    const t = new THREE.Mesh(body.geometry, material);
    t.position.copy(body.position);
    t.quaternion.copy(body.quaternion);
    t.scale.copy(body.scale);
    t.frustumCulled = false;
    t.renderOrder = renderOrder;
    body.parent?.add(t);
  };
  twin(m.ink, 2);
  if (withAura) twin(m.aura, 3);
}

function updateMaterials(m: Materials, f: FigureFrame, height: number, root: THREE.Group) {
  const u = m.shared;
  u.uProgress.value = f.progress;
  u.uSinkLocal.value.set(0, f.sink, 0).applyMatrix3(u.uToMesh.value);
  u.uTime.value = f.time;
  m.body.uniforms.uFocus.value = f.focus;
  m.body.uniforms.uFlash.value = f.flash;
  m.body.uniforms.uHaze.value = f.haze;
  m.ink.uniforms.uThickness.value = LOOK.ink * height * f.perMetre;
  m.aura.uniforms.uIntensity.value = f.aura;
  m.aura.uniforms.uShellLocal.value = (0.035 + 0.055 * f.surge) * m.meshPerMetre;
  m.aura.visible = f.aura > 0.002;
  root.visible = true;
}

interface ModelFigureProps {
  model: SoldierModelName;
  style: number;
  aura: string;
  haze: THREE.Color;
  withAura: boolean;
  onReady: () => void;
}

/** A soldier's model, as its card has it (the GLB is shared with the card's, so it is fetched once). */
export const ModelFigure = forwardRef<FigureHandle, ModelFigureProps>(function ModelFigure(
  { model, style, aura, haze, withAura, onReady },
  ref
) {
  const { url, look } = SOLDIER_MODELS[model];
  const { scene } = useGLTF(url, false, true);
  const { gl, camera, scene: world } = useThree();
  const root = useRef<THREE.Group>(null);
  const inner = useRef<THREE.Group>(null);
  const materials = useMemo(() => createMaterials(look, style, aura, haze, false), [look, style, aura, haze]);
  // A copy of the loaded scene (it is cached, and the card dresses its own), its body dressed.
  const { figure, space } = useMemo(() => {
    const figure = scene.clone(true);
    const body = findBody(figure);
    const space = figureSpace(figure, body);
    if (body) dress(body, materials, space, withAura);
    return { figure, space };
  }, [scene, materials, withAura]);
  useEffect(() => () => {
    materials.body.dispose();
    materials.ink.dispose();
    materials.aura.dispose();
  }, [materials]);

  // Its own groups' refs are set before the handle is made (both in the same commit).
  useImperativeHandle(
    ref,
    () => ({
      root: root.current!,
      inner: inner.current!,
      height: space.height,
      update: (f) => updateMaterials(materials, f, space.height, root.current!),
    }),
    [materials, space]
  );

  // Compiled before it is first seen, so its rising does not stall a frame.
  useLayoutEffect(() => {
    const g = root.current;
    if (g && typeof gl.compileAsync === 'function') gl.compileAsync(g, camera, world).then(onReady, onReady);
    else onReady();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [figure]);

  return (
    <group ref={root} visible={false}>
      <group ref={inner}>
        <primitive object={figure} />
      </group>
    </group>
  );
});

/** A plain figure (legs, body, head) in metres, standing on the ground, with a uv and a blank COLOR_0. */
function placeholderGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const leg = (x: number) => new THREE.CapsuleGeometry(0.085, 0.62, 4, 10).translate(x, 0.41, 0);
  parts.push(leg(-0.11), leg(0.11));
  parts.push(new THREE.CapsuleGeometry(0.2, 0.42, 6, 14).scale(1, 1, 0.72).translate(0, 1.13, 0));
  const arm = (x: number) => new THREE.CapsuleGeometry(0.065, 0.55, 4, 8).translate(x, 1.08, 0);
  parts.push(arm(-0.3), arm(0.3));
  parts.push(new THREE.SphereGeometry(0.14, 16, 12).translate(0, PLACEHOLDER_HEIGHT - 0.16, 0));
  const merged = mergeGeometries(parts.map((g) => g.toNonIndexed()), false)!;
  parts.forEach((g) => g.dispose());
  const count = merged.getAttribute('position').count;
  merged.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 4).fill(1).map((v, i) => (i % 4 === 3 ? 0 : v)), 4));
  merged.computeVertexNormals();
  return merged;
}

const WHITE = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
WHITE.needsUpdate = true;

interface PlaceholderProps {
  style: number;
  aura: string;
  haze: THREE.Color;
  onReady: () => void;
}

/** Development builds only: the stand-in for a card still waiting for its model. */
export const PlaceholderFigure = forwardRef<FigureHandle, PlaceholderProps>(function PlaceholderFigure(
  { style, aura, haze, onReady },
  ref
) {
  const root = useRef<THREE.Group>(null);
  const inner = useRef<THREE.Group>(null);
  const geometry = useMemo(() => placeholderGeometry(), []);
  const materials = useMemo(() => {
    const m = createMaterials(PLACEHOLDER_LOOK, style, aura, haze, true);
    m.body.uniforms.uMap.value = WHITE;
    m.shared.uHeight.value = PLACEHOLDER_HEIGHT;
    m.aura.uniforms.uHeight.value = PLACEHOLDER_HEIGHT;
    return m;
  }, [style, aura, haze]);
  useEffect(() => () => {
    geometry.dispose();
    materials.body.dispose();
    materials.ink.dispose();
    materials.aura.dispose();
  }, [geometry, materials]);
  useImperativeHandle(
    ref,
    () => ({
      root: root.current!,
      inner: inner.current!,
      height: PLACEHOLDER_HEIGHT,
      update: (f) => updateMaterials(materials, { ...f, aura: f.aura * 0.6 }, PLACEHOLDER_HEIGHT, root.current!),
    }),
    [materials]
  );
  useEffect(onReady, [onReady]);
  return (
    <group ref={root} visible={false}>
      <group ref={inner}>
        <mesh geometry={geometry} material={materials.body} renderOrder={2} frustumCulled={false} />
        <mesh geometry={geometry} material={materials.ink} renderOrder={2} frustumCulled={false} />
      </group>
    </group>
  );
});
