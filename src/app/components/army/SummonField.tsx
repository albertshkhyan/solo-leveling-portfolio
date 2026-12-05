import { forwardRef, useEffect, useImperativeHandle, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { CircleState } from './armyTimeline';
import {
  COLUMN_FRAG,
  HALO,
  PARTICLE_DARK_FRAG,
  PARTICLE_LIGHT_FRAG,
  PARTICLE_VERT,
  SHOCK_FRAG,
  SHOCK_VERT,
  SIGIL_FRAG,
  SIGIL_VERT,
  SYMBOL_FRAG,
  SYMBOL_VERT,
} from './armyShaders';
import { createSymbolAtlas } from './symbolAtlas';

/**
 * Everything on the army's ground (ShadowArmy.tsx drives it): the summoning circles, the skill
 * symbols standing over them while they are called, the columns of light, the particles (motes,
 * mist, smoke, the sparks and the dark energy of the risings) and the shockwave of ARISE. A handful
 * of draw calls for all of them: the circles, symbols and columns are instanced, the particles are
 * two point clouds whose every point computes its own life on the GPU.
 */

/** Circle 0 is the character's own (under his feet while Summon is charged); 1.. are the summons'. */
export const CIRCLES = 8;

/** The particles a circle gets, by kind (PARTICLE_VERT), and by its summon's way of rising. */
const PARTICLES = {
  common: { motes: 18, mist: 4, sparks: 12, smoke: 6 },
  rising: { pool: { kind: 8, count: 14 }, smoke: { kind: 6, count: 28 }, darkEnergy: { kind: 7, count: 34 }, particles: { kind: 2, count: 70 }, column: { kind: 3, count: 24 } },
  character: { motes: 16, around: 34, flow: 22 },
} as const;

/** The symbols' size (metres) and how high their thread reaches; the light columns' width and height. */
const SYMBOL = { size: 0.42, thread: 0.55 } as const;
const COLUMN = { width: 1.1, height: 4.2 } as const;

export type RisingKind = keyof typeof PARTICLES.rising;

export interface CircleFrame {
  visible: boolean;
  /** Metres from between its summon's feet to the world (its ground plane is the local XZ). */
  matrix: THREE.Matrix4;
  radius: number;
  state: CircleState;
  tint: THREE.Color;
  /** Its symbol's cell in the atlas (-1: none). */
  symbol: number;
  seed: number;
  focus: number;
  /** Its summon's rising: 0..1, seconds since it started, its style (EMERGENCE_STYLE), its height (metres). */
  progress: number;
  since: number;
  style: number;
  height: number;
  /** The symbol over it (0..1), its column of light (0..) and how far up the column has reached (0..1). */
  symbolStrength: number;
  column: number;
  columnReach: number;
}

export interface FieldFrame {
  time: number;
  /** Seconds since the army's summon started, or -100 before it. */
  armyT: number;
  ariseAt: number;
  /** The character's charge (his motes and the shadow flowing up him). */
  charge: number;
  circles: readonly CircleFrame[];
  floorY: number;
  /** The shockwave: its centre on the floor, its radius and width (world units), its strength. */
  shock: { centre: THREE.Vector3; radius: number; width: number; strength: number } | null;
}

export interface FieldHandle {
  update(frame: FieldFrame): void;
}

interface SummonFieldProps {
  /** The way each summon circle's summon rises (index 1..), for its particles. */
  risings: readonly (RisingKind | null)[];
  highQuality: boolean;
  reducedMotion: boolean;
}

function instanced(count: number, size: number) {
  return new THREE.InstancedBufferAttribute(new Float32Array(count * size), size).setUsage(THREE.DynamicDrawUsage);
}

function particleGeometry(entries: { circle: number; kind: number; count: number }[]) {
  const total = entries.reduce((n, e) => n + e.count, 0);
  const seeds = new Float32Array(total * 4);
  const kinds = new Float32Array(total * 2);
  let i = 0;
  // Seeded, so the particles fall the same way every visit.
  let s = 0x9e3779b9;
  const rnd = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (const e of entries)
    for (let k = 0; k < e.count; k++, i++) {
      seeds.set([rnd(), rnd(), rnd(), rnd()], i * 4);
      kinds.set([e.circle, e.kind], i * 2);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(total * 3), 3));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  geometry.setAttribute('aKind', new THREE.BufferAttribute(kinds, 2));
  return geometry;
}

const _m = new THREE.Matrix4();
const _s = new THREE.Matrix4();
const _v = new THREE.Vector3();

export const SummonField = forwardRef<FieldHandle, SummonFieldProps>(function SummonField({ risings, highQuality, reducedMotion }, ref) {
  const drawingHeight = useThree((s) => s.size.height * s.viewport.dpr);
  const camera = useThree((s) => s.camera as THREE.PerspectiveCamera);
  const atlas = useMemo(() => createSymbolAtlas(), []);

  const floor = useMemo(() => ({ uFloorY: { value: -1 }, uDepthBias: { value: 0.00002 } }), []);
  const time = useMemo(() => ({ value: 0 }), []);

  const sigils = useMemo(() => {
    const geometry = new THREE.PlaneGeometry(HALO * 2, HALO * 2, 36, 36).rotateX(-Math.PI / 2);
    geometry.setAttribute('aState', instanced(CIRCLES, 4));
    geometry.setAttribute('aTint', instanced(CIRCLES, 4));
    geometry.setAttribute('aMisc', instanced(CIRCLES, 4));
    const material = new THREE.ShaderMaterial({
      vertexShader: SIGIL_VERT,
      fragmentShader: SIGIL_FRAG,
      uniforms: { ...floor, uSymbols: { value: atlas }, uTime: time },
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      fog: false,
    });
    const mesh = new THREE.InstancedMesh(geometry, material, CIRCLES);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    return mesh;
  }, [atlas, floor, time]);

  const billboards = (fragmentShader: string, renderOrder: number) => {
    const geometry = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    geometry.setAttribute('aState', instanced(CIRCLES, 4));
    geometry.setAttribute('aTint', instanced(CIRCLES, 4));
    const material = new THREE.ShaderMaterial({
      vertexShader: SYMBOL_VERT,
      fragmentShader,
      uniforms: { uSymbols: { value: atlas }, uTime: time },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    const mesh = new THREE.InstancedMesh(geometry, material, CIRCLES);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.renderOrder = renderOrder;
    return mesh;
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const symbols = useMemo(() => billboards(SYMBOL_FRAG, 4), [atlas, time]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const columns = useMemo(() => billboards(COLUMN_FRAG, 4), [atlas, time]);

  const particles = useMemo(() => {
    const scale = highQuality ? 1 : 0.5;
    const n = (count: number) => Math.max(1, Math.round(count * scale));
    const light: { circle: number; kind: number; count: number }[] = [];
    const dark: { circle: number; kind: number; count: number }[] = [];
    const C = PARTICLES.common;
    light.push({ circle: 0, kind: 0, count: n(PARTICLES.character.motes) });
    light.push({ circle: 0, kind: 9, count: n(PARTICLES.character.around) });
    dark.push({ circle: 0, kind: 10, count: n(PARTICLES.character.flow) });
    risings.forEach((rising, i) => {
      const circle = i + 1;
      light.push({ circle, kind: 0, count: n(C.motes) }, { circle, kind: 1, count: n(C.sparks) });
      dark.push({ circle, kind: 4, count: n(C.mist) }, { circle, kind: 5, count: n(C.smoke) });
      if (!rising) return;
      const r = PARTICLES.rising[rising];
      (r.kind === 2 || r.kind === 3 ? light : dark).push({ circle, kind: r.kind, count: n(r.count) });
    });
    const uniforms = {
      uTime: time,
      uArmyT: { value: -100 },
      uAriseAt: { value: 1 },
      uProj: { value: 800 },
      uCharge: { value: 0 },
      uFrames: { value: Array.from({ length: CIRCLES }, () => new THREE.Matrix4()) },
      uState: { value: Array.from({ length: CIRCLES }, () => new THREE.Vector4()) },
      uRise: { value: Array.from({ length: CIRCLES }, () => new THREE.Vector4(0, -100, -1, 2)) },
      uTint: { value: Array.from({ length: CIRCLES }, () => new THREE.Vector4(1, 1, 1, 1)) },
    };
    const points = (entries: typeof light, fragmentShader: string, additive: boolean, renderOrder: number) => {
      const p = new THREE.Points(
        particleGeometry(entries),
        new THREE.ShaderMaterial({
          vertexShader: PARTICLE_VERT,
          fragmentShader,
          uniforms,
          transparent: true,
          depthWrite: false,
          blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
          fog: false,
        })
      );
      p.frustumCulled = false;
      p.renderOrder = renderOrder;
      return p;
    };
    return { uniforms, light: points(light, PARTICLE_LIGHT_FRAG, true, 5), dark: points(dark, PARTICLE_DARK_FRAG, false, 3) };
  }, [risings, highQuality, time]);

  const shock = useMemo(() => {
    const material = new THREE.ShaderMaterial({
      vertexShader: SHOCK_VERT,
      fragmentShader: SHOCK_FRAG,
      uniforms: { ...floor, uRadius: { value: 0 }, uWidth: { value: 0.05 }, uStrength: { value: 0 }, uColor: { value: new THREE.Color('#5fb8ff') } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2, 48, 48).rotateX(-Math.PI / 2), material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    mesh.visible = false;
    return mesh;
  }, [floor]);

  useEffect(
    () => () => {
      for (const o of [sigils, symbols, columns, particles.light, particles.dark, shock]) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
      atlas.dispose();
    },
    [sigils, symbols, columns, particles, shock, atlas]
  );

  useImperativeHandle(
    ref,
    () => ({
      update(f) {
        time.value = f.time;
        floor.uFloorY.value = f.floorY;
        const sState = sigils.geometry.getAttribute('aState') as THREE.InstancedBufferAttribute;
        const sTint = sigils.geometry.getAttribute('aTint') as THREE.InstancedBufferAttribute;
        const sMisc = sigils.geometry.getAttribute('aMisc') as THREE.InstancedBufferAttribute;
        const yState = symbols.geometry.getAttribute('aState') as THREE.InstancedBufferAttribute;
        const yTint = symbols.geometry.getAttribute('aTint') as THREE.InstancedBufferAttribute;
        const cState = columns.geometry.getAttribute('aState') as THREE.InstancedBufferAttribute;
        const cTint = columns.geometry.getAttribute('aTint') as THREE.InstancedBufferAttribute;
        const u = particles.uniforms;
        let anySigil = false;
        let anySymbol = false;
        let anyColumn = false;
        for (let i = 0; i < CIRCLES; i++) {
          const c = f.circles[i];
          const on = !!c && c.visible && c.state.reveal > 0.002;
          if (!c || !on) {
            sState.setXYZW(i, 0, 0, 0, 0);
            yState.setXYZW(i, 0, 0, 0, 0);
            cState.setXYZW(i, 0, 0, 0, 0);
            u.uState.value[i].set(0, 0, 0, 0);
            u.uRise.value[i].set(0, -100, -1, 2);
            sigils.setMatrixAt(i, _m.makeScale(0, 0, 0));
            symbols.setMatrixAt(i, _m);
            columns.setMatrixAt(i, _m);
            continue;
          }
          anySigil = true;
          const st = c.state;
          sigils.setMatrixAt(i, _m.copy(c.matrix).multiply(_s.makeScale(c.radius, c.radius, c.radius)));
          sState.setXYZW(i, st.reveal, st.glow, st.flare, st.settle);
          sTint.setXYZW(i, c.tint.r, c.tint.g, c.tint.b, c.symbol);
          sMisc.setXYZW(i, c.seed, c.focus, 0, 0);
          const symbolHeight = SYMBOL.size + SYMBOL.thread;
          const symbolOn = c.symbolStrength > 0.002 && c.symbol >= 0;
          anySymbol ||= symbolOn;
          symbols.setMatrixAt(i, _m.copy(c.matrix).multiply(_s.makeScale(SYMBOL.size, symbolHeight, 1)));
          yState.setXYZW(i, symbolOn ? c.symbolStrength : 0, SYMBOL.size / symbolHeight, c.symbol, 0);
          yTint.setXYZW(i, c.tint.r, c.tint.g, c.tint.b, 0);
          const columnOn = c.column > 0.002;
          anyColumn ||= columnOn;
          columns.setMatrixAt(i, _m.copy(c.matrix).multiply(_s.makeScale(COLUMN.width, COLUMN.height, 1)));
          cState.setXYZW(i, columnOn ? c.column : 0, c.columnReach, 0, 0);
          cTint.setXYZW(i, c.tint.r, c.tint.g, c.tint.b, 0);
          u.uFrames.value[i].copy(c.matrix);
          u.uState.value[i].set(st.reveal, st.glow, st.flare, st.settle);
          u.uRise.value[i].set(c.progress, c.since, c.style, c.height);
          u.uTint.value[i].set(c.tint.r, c.tint.g, c.tint.b, _v.setFromMatrixColumn(c.matrix, 1).length());
        }
        for (const a of [sState, sTint, sMisc, yState, yTint, cState, cTint]) a.needsUpdate = true;
        for (const mesh of [sigils, symbols, columns]) mesh.instanceMatrix.needsUpdate = true;
        sigils.visible = anySigil;
        symbols.visible = anySymbol;
        columns.visible = anyColumn && !reducedMotion;

        u.uArmyT.value = f.armyT;
        u.uAriseAt.value = f.ariseAt;
        u.uCharge.value = f.charge;
        u.uProj.value = drawingHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
        particles.light.visible = !reducedMotion && (anySigil || f.charge > 0.001);
        particles.dark.visible = particles.light.visible;

        const sh = f.shock;
        shock.visible = !!sh && sh.strength > 0.002 && !reducedMotion;
        if (sh && shock.visible) {
          const extent = sh.radius + sh.width * 3;
          shock.position.copy(sh.centre);
          shock.scale.setScalar(extent);
          const m = shock.material as THREE.ShaderMaterial;
          m.uniforms.uRadius.value = sh.radius / extent;
          m.uniforms.uWidth.value = sh.width / extent;
          m.uniforms.uStrength.value = sh.strength;
        }
      },
    }),
    [sigils, symbols, columns, particles, shock, floor, time, drawingHeight, camera, reducedMotion]
  );

  return (
    <>
      <primitive object={sigils} />
      <primitive object={shock} />
      <primitive object={columns} />
      <primitive object={symbols} />
      <primitive object={particles.dark} />
      <primitive object={particles.light} />
    </>
  );
});
