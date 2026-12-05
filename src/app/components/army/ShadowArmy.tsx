import { Suspense, createRef, useEffect, useMemo, useRef, useState, type MutableRefObject, type RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { ErrorBoundary } from '../ErrorBoundary';
import { HERO } from '../dragon/hero';
import { guardianIdle, smoothstep } from '../dragon/choreography';
import type { Director } from '../dragon/director';
import type { StageRef } from '../dragon/Ground';
import { createPosterFrame, fitPosterFrame } from '../dragon/cel';
import { posterPoint } from '../dragon/layout';
import { ARMY_TIMING, armyReadyAt, circleState, emergeStart, emerging, shockwave } from './armyTimeline';
import { armyRegion, boundsTop, boundsWidth, packFormation, type FormationEntry, type Placement, type Region } from './formation';
import { carouselDragged, carouselPlace, carouselStart, carouselStepPx, type CarouselPlace } from './carousel';
import { EMERGENCE_STYLE, ModelFigure, PlaceholderFigure, type FigureHandle } from './ArmyFigure';
import { CIRCLES, SummonField, type CircleFrame, type FieldHandle, type RisingKind } from './SummonField';
import { SOLDIER_MODELS } from './soldierLooks';
import { SYMBOL_CELLS } from './symbolAtlas';
import type { ArmyDom } from './armyDom';
import type { ActiveSummon, Box, SummonSlot } from './summons';

/**
 * The shadow army in the hero (army/summons.ts says who is in it). Before the summon nothing of it
 * shows. While Summon is charged its circles appear on the ground one by one, each with its skill's
 * symbol standing over it, and a circle opens under the character's own feet. Clicked, they hold and
 * build toward the word; at ARISE a shockwave runs out from his feet, every circle flares and throws
 * up smoke and sparks, the lightning strikes, and the summons rise, each from its own circle, each its
 * own way (EMERGENCE_STYLE), in turn. Risen, each idles as it is built to, its circle burnt down to a
 * pool of shadow under it, and the army can be picked: the page (HeroSection) asks the picker which
 * summon is under the pointer, and the scene keeps the label and the focus targets over them.
 *
 * Igris (the Backend & APIs card) is his own component (Igris.tsx): here only his circle, his label
 * and what the pointer hits on him. Phones have no room beside the character: there the army is a
 * carousel behind him (carousel.ts), the summon in front taller than he is and its neighbours to
 * either side, which a swipe moves along (director.carouselIndex, carouselDrag, carouselPos); Igris
 * stands in it too (director.igrisCarousel), and each summon has its own label there (ArmyDom.row).
 *
 * One frame callback does it all, in order: placing, the timeline, the figures, the ground, the page.
 */

export type { ArmyDom } from './armyDom';

export interface ArmyPicker {
  /** The summon under this point of the canvas (NDC), unless the character stands in front of it. */
  pick(ndc: THREE.Vector2): SummonSlot | null;
}

const LOOK = {
  /** The character's own circle: radius (metres), colour. */
  character: { radius: 0.75, tint: '#3BA4FF' },
  /** Haze between the summons and the camera by rank (their depth): a little, so the far ones sit back. */
  haze: { front: 0, middle: 0.05, back: 0.1 } as Record<'front' | 'middle' | 'back', number>,
  hazeColor: new THREE.Color('#0a1228'),
  /** The aura's strength at rest, its surge as a summon finishes rising, and under the pointer. */
  aura: 0.32,
  surge: 1.3,
  focusAura: 0.9,
  /** The word's lightning (a share of a full strike), and the camera's shake with it (world units). */
  flash: 0.85,
  shake: 0.012,
  /** Each summon's own flash as it starts to rise. */
  riseFlash: 0.22,
  /** The shockwave: how far it runs (world units) and its band. */
  shockReach: 46,
  shockWidth: 0.9,
  /** Idle: breath (share of height) and its length (s), the sway (degrees), a floater's bob (metres). */
  breath: { planted: [0.006, 4.6], float: [0.004, 5.2], beast: [0.013, 6.4] } as Record<string, [number, number]>,
  swayDeg: 1.2,
  bob: 0.035,
  /** The page's label keeps this far from the screen's sides, and below its header (px). */
  labelMarginPx: 16,
  labelTopPx: 84,
  /** Phones: his height (metres of his plane), which the row is sized by. */
  characterHeight: 1.87,
  /**
   * Phones: the row's labels. Beside the one in front they are smaller and dimmer, and gone this many
   * places out. Each hangs on a thread over its summon's head (px: at least, and at most, so a label
   * comes down with a head far below it), its box at a height of its own: the one in front's just
   * under the header (px below labelTopPx), its neighbours' lower (share of the screen's height, still
   * above his head), so none of them is ever over another, or over him. Two that meet halfway, as
   * the row moves, fade by `passFade` as they pass.
   */
  rowLabel: { sideScale: 0.76, sideOpacity: 0.78, reach: 1.5, frontDrop: 8, sideTop: 0.29, thread: [12, 130] as const, passFade: 0.6 },
} as const;

/** Igris's bodies, kneeling and standing (metres from between his feet), for the pointer. */
const IGRIS_BOUNDS: Record<'kneel' | 'stand', Box> = {
  kneel: { x: [-0.55, 0.75], y: [0, 1.75], z: [-0.6, 0.4] },
  stand: { x: [-0.42, 0.42], y: [0, 2.3], z: [-0.25, 0.3] },
};
const IGRIS_LABEL = { kneel: 1.6, stand: 2.45 } as const;
/** Phones: the dot at the foot of a row label's thread, on the head (px it adds below the thread). */
const ROW_LABEL_DOT_PX = 4;
/** The character's body (metres from between his feet), for whether he stands in front of a summon. */
const CHARACTER_BOUNDS: Box = { x: [-0.5, 0.5], y: [0, 1.95], z: [-0.35, 0.4] };

interface SlotState {
  summon: ActiveSummon;
  circle: CircleFrame;
  figure: RefObject<FigureHandle>;
  ready: boolean;
  /** Seconds its rising waited for its model (it rises late, not unseen). */
  delay: number;
  focus: number;
  seed: number;
  /** Metres to the world for its figure (with its idle), and its height. */
  world: THREE.Matrix4;
  height: number;
  pickable: boolean;
  target: { left: number; top: number; width: number; height: number; shown: boolean };
}

interface ShadowArmyProps {
  director: Director;
  stage: StageRef;
  baseCamera: THREE.PerspectiveCamera;
  reducedMotion: boolean;
  highQuality: boolean;
  mobile: boolean;
  summons: readonly ActiveSummon[];
  /** Fetch and build the figures (after the character is drawn; before the click, if the browser is idle). */
  load: boolean;
  dom?: RefObject<ArmyDom>;
  picker: MutableRefObject<ArmyPicker | null>;
  /** Called once the whole army has risen and can be picked. */
  onReady?: () => void;
}

const _p0 = new THREE.Vector3();
const _feet = new THREE.Vector3();
const _aim = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camForward = new THREE.Vector3();
const _look = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _yaw = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _probe = new THREE.Vector3();
const _corner = new THREE.Vector3();
const _inv = new THREE.Matrix4();
const _ray = new THREE.Ray();
const _box = new THREE.Box3();
const _hit = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _Y = new THREE.Vector3(0, 1, 0);

function hitDistance(ray: THREE.Ray, world: THREE.Matrix4, boxes: readonly Box[]): number {
  _inv.copy(world).invert();
  _ray.copy(ray).applyMatrix4(_inv);
  let best = Infinity;
  for (const b of boxes) {
    _box.min.set(b.x[0], b.y[0], b.z[0]);
    _box.max.set(b.x[1], b.y[1], b.z[1]);
    if (_ray.intersectBox(_box, _hit)) best = Math.min(best, _hit.applyMatrix4(world).distanceTo(ray.origin));
  }
  return best;
}

export function ShadowArmy({ director, stage, baseCamera, reducedMotion, highQuality, mobile, summons, load, dom, picker, onReady }: ShadowArmyProps) {
  const { camera, size, scene } = useThree();
  const field = useRef<FieldHandle>(null);
  const frame = useMemo(() => createPosterFrame(), []);
  const [, setLoaded] = useState(0);
  const readyTold = useRef(false);
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const held = useRef(0);
  const flashDone = useRef<Set<number>>(new Set());

  const haze = LOOK.hazeColor;
  const slots = useMemo<SlotState[]>(
    () =>
      summons.map((summon, i) => ({
        summon,
        circle: {
          visible: false,
          matrix: new THREE.Matrix4(),
          radius: summon.spec.circleRadius,
          state: { reveal: 0, glow: 0, flare: 0, settle: 0 },
          tint: new THREE.Color(summon.spec.aura),
          symbol: SYMBOL_CELLS[summon.spec.symbol],
          seed: 0.13 + i * 0.37,
          focus: 0,
          progress: 0,
          since: -100,
          style: EMERGENCE_STYLE[summon.spec.emergence],
          height: 2.28,
          symbolStrength: 0,
          column: 0,
          columnReach: 0,
        },
        figure: createRef<FigureHandle>(),
        ready: summon.spec.body.kind === 'igris',
        delay: 0,
        focus: 0,
        seed: i * 1.7 + 0.4,
        world: new THREE.Matrix4(),
        height: 2.28,
        pickable: false,
        target: { left: 0, top: 0, width: 0, height: 0, shown: false },
      })),
    [summons]
  );
  const character = useMemo<CircleFrame>(
    () => ({
      visible: false,
      matrix: new THREE.Matrix4(),
      radius: LOOK.character.radius,
      state: { reveal: 0, glow: 0, flare: 0, settle: 0 },
      tint: new THREE.Color(LOOK.character.tint),
      symbol: SYMBOL_CELLS.monarch,
      seed: 0.71,
      focus: 0,
      progress: 0,
      since: -100,
      style: -1,
      height: 1.87,
      symbolStrength: 0,
      column: 0,
      columnReach: 0,
    }),
    []
  );
  const circles = useMemo(() => [character, ...slots.map((s) => s.circle)].slice(0, CIRCLES), [character, slots]);
  const risings = useMemo<(RisingKind | null)[]>(
    () => slots.map((s) => (s.summon.spec.body.kind === 'igris' ? null : s.summon.spec.emergence)),
    [slots]
  );
  const readyAt = useMemo(() => armyReadyAt(slots.map((s) => s.summon.spec)), [slots]);
  // The formation (formation.ts): who stands where, packed again only when the ground changes.
  const entries = useMemo<FormationEntry[]>(
    () =>
      slots
        .filter((s) => s.summon.spec.body.kind !== 'igris')
        .map(({ summon: { spec } }) => ({ slot: spec.slot, order: spec.place.x, depth: spec.place.depth, scale: spec.scale, width: boundsWidth(spec.bounds) })),
    [slots]
  );
  const packed = useRef<{ region: Region; places: Map<SummonSlot, Placement> } | null>(null);

  // Phones: the row starts with Igris in front (or the middle one), and the page moves it from there.
  const lead = useMemo(() => slots.findIndex((s) => s.summon.spec.body.kind === 'igris'), [slots]);
  useEffect(() => {
    director.igrisCarousel.on = mobile && lead >= 0;
    if (!mobile) return;
    director.carouselIndex = carouselStart(slots.length, lead);
    director.carouselDrag = 0;
    director.carouselPos = NaN;
    return () => {
      director.igrisCarousel.on = false;
    };
  }, [mobile, lead, slots, director]);

  // The models: fetched once the scene asks (load), together.
  useEffect(() => {
    if (!load) return;
    for (const s of slots) if (s.summon.spec.body.kind === 'model') useGLTF.preload(SOLDIER_MODELS[s.summon.spec.body.model].url, false, true);
  }, [load, slots]);

  // What the pointer hits.
  const jinwooMeshes = useRef<THREE.Object3D[]>([]);
  useEffect(() => {
    picker.current = {
      pick(ndc) {
        _raycaster.setFromCamera(ndc, camera);
        const ray = _raycaster.ray;
        let best = Infinity;
        let slot: SummonSlot | null = null;
        for (const s of slots) {
          if (!s.pickable) continue;
          const spec = s.summon.spec;
          const boxes = spec.body.kind === 'igris' ? [director.igrisStand > 0.5 ? IGRIS_BOUNDS.stand : IGRIS_BOUNDS.kneel] : spec.bounds;
          const d = hitDistance(ray, s.world, boxes);
          if (d < best) {
            best = d;
            slot = spec.slot;
          }
        }
        if (slot === null) return null;
        // The character, in front: his box first, then (only then) his body itself.
        const charWorld = _look.compose(frame.origin, frame.quaternion, _scale.setScalar(frame.scale));
        if (hitDistance(ray, charWorld, [CHARACTER_BOUNDS]) < best) {
          // His poses come and go (and load late): looked up each time, and only when needed.
          const meshes = jinwooMeshes.current;
          meshes.length = 0;
          scene.traverse((o) => {
            if (!(o as THREE.Mesh).isMesh || o.userData.actor !== 'jinwoo') return;
            for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return;
            meshes.push(o);
          });
          const hit = _raycaster.intersectObjects(meshes, false)[0];
          if (hit && hit.distance < best) return null;
        }
        return slot;
      },
    };
    return () => {
      picker.current = null;
    };
  }, [picker, camera, slots, director, frame, scene]);

  useFrame((_, rawDelta) => {
    const s = stage.current;
    const f = field.current;
    const dt = Math.min(rawDelta, 1 / 20);
    if (!s) return;

    // Where: the character's plane, and the army's ground beside him.
    // His plane faces the camera, so it recedes away from his feet across the screen: the army is
    // placed in screen metres instead (his plane's metre at his feet, carried straight across the
    // screen), each summon at its own depth on the ground.
    fitPosterFrame(s, baseCamera, frame);
    const ndcX = (x: number) => posterPoint(frame, x, 0, _probe).project(baseCamera).x;
    const x0 = ndcX(0);
    const ndcPerMetre = (ndcX(0.25) - ndcX(-0.25)) / 0.5;
    const toScreenMetres = (ndc: number) => (ndc - x0) / ndcPerMetre;
    const screenLeft = toScreenMetres(-1);
    const screenRight = toScreenMetres(1);
    const screenMiddle = (screenLeft + screenRight) / 2;
    const screenWidth = screenRight - screenLeft;
    let places: Map<SummonSlot, Placement> | null = null;
    if (!mobile) {
      // Desktops and tablets: the formation on the ground beside him.
      const igrisX = Number.isFinite(director.igrisPlaneX) ? director.igrisPlaneX : HERO.igris.place.x;
      const region = armyRegion({
        screenLeft,
        screenRight,
        metresPerPx: 2 / (ndcPerMetre * size.width),
        characterLeft: toScreenMetres(ndcX(HERO.character.frame.left)),
        igris: { x: toScreenMetres(ndcX(igrisX)), scale: HERO.igris.place.scale },
      });
      const last = packed.current;
      if (!last || Math.abs(last.region.left - region.left) > 1e-4 || Math.abs(last.region.right - region.right) > 1e-4) {
        packed.current = { region, places: packFormation(entries, region) };
      }
      places = packed.current!.places;
    } else {
      // Phones: the row behind him, under the finger, or settling on the summon in front.
      const target = carouselDragged(director.carouselIndex, director.carouselDrag, carouselStepPx(size.width), slots.length);
      const pos = director.carouselPos;
      director.carouselPos = reducedMotion || !Number.isFinite(pos) ? target : THREE.MathUtils.damp(pos, target, director.carouselDrag !== 0 ? 30 : 9, dt);
    }
    _camUp.copy(_Y).applyQuaternion(baseCamera.quaternion);
    _camRight.set(1, 0, 0).applyQuaternion(baseCamera.quaternion);
    _camForward.set(0, 0, -1).applyQuaternion(baseCamera.quaternion);
    const tanH = Math.tan(THREE.MathUtils.degToRad(baseCamera.fov / 2)) * baseCamera.aspect;
    const characterDepth = _p0.copy(frame.origin).sub(baseCamera.position).dot(_camForward);

    // When: the charge, then the summon's own clock.
    const charge = reducedMotion ? Math.min(1, director.charge * 1.5) : director.charge;
    held.current = director.armyCalled ? Math.min(1, held.current + dt / 0.35) : 0;
    const circleCharge = Math.max(charge, held.current);
    const t = director.armyAt === null ? null : director.time - director.armyAt;
    const word = ARMY_TIMING.ariseAt;

    // The character's own circle: while Summon is charged, held through the click, gone after the word.
    character.matrix.compose(frame.origin, frame.quaternion, _scale.setScalar(frame.scale));
    const afterWord = t === null ? 0 : smoothstep(word, word + 0.8, t);
    character.state.reveal = Math.max(charge, held.current) * (1 - afterWord);
    character.state.glow = 0.5 + 0.5 * charge;
    character.state.flare = t !== null && t >= word ? Math.exp(-(t - word) * 4) : 0;
    character.state.settle = 0;
    character.visible = !director.actorsHidden && character.state.reveal > 0.002;
    character.symbolStrength = 0;

    let lastRise = 0;
    slots.forEach((slot, i) => {
      const spec = slot.summon.spec;
      const c = slot.circle;
      const igris = spec.body.kind === 'igris';
      const handle = slot.figure.current;
      slot.ready = igris || !!handle;

      // Its place: in the formation, Igris's own, or (phones) in the row, as big as its place there.
      let row: CarouselPlace | null = null;
      let pl: Placement | null = null;
      if (mobile) {
        row = carouselPlace(i - director.carouselPos);
        const tall = igris ? IGRIS_BOUNDS.stand.y[1] : boundsTop(spec.bounds);
        const wide = igris ? IGRIS_BOUNDS.stand.x[1] - IGRIS_BOUNDS.stand.x[0] : boundsWidth(spec.bounds);
        const scale = Math.min((row.height * LOOK.characterHeight * row.depth) / tall, (row.width * screenWidth * row.depth) / wide);
        pl = { x: screenMiddle + row.x * screenWidth, depth: row.depth, scale };
      } else if (!igris) pl = places!.get(spec.slot)!;
      const inRow = row?.shown ?? true;
      let perMetre: number;
      if (!pl) {
        c.matrix.copy(director.igrisFrame);
        perMetre = _scale.setFromMatrixScale(c.matrix).x;
      } else {
        // On the ground, `depth` times as far as he is, at its place across the screen.
        const D = pl.depth * characterDepth;
        const Xv = (x0 + pl.x * ndcPerMetre) * D * tanH;
        const Yv = (s.groundY - baseCamera.position.y - Xv * _camRight.y - D * _camForward.y) / _camUp.y;
        _feet.copy(baseCamera.position).addScaledVector(_camRight, Xv).addScaledVector(_camUp, Yv).addScaledVector(_camForward, D);
        perMetre = frame.scale * pl.scale;
        _aim.copy(_feet).addScaledVector(_Y, 1.1 * perMetre);
        _look.lookAt(baseCamera.position, _aim, _camUp);
        _q.setFromRotationMatrix(_look).multiply(_yaw.setFromAxisAngle(_Y, THREE.MathUtils.degToRad(spec.yawDeg)));
        c.matrix.compose(_feet, _q, _scale.setScalar(perMetre));
        // Igris draws himself (Igris.tsx): in the row, he stands where it puts him.
        if (igris) director.igrisCarousel.matrix.copy(c.matrix);
      }

      // Its rising: late if its model was not in yet.
      const start = emergeStart(spec);
      if (t !== null && t >= start + slot.delay && !slot.ready) slot.delay = t - start + dt;
      const tt = t === null ? null : t - slot.delay;
      const em = emerging(tt, spec);
      const progress = reducedMotion ? (tt !== null && tt >= start ? 1 : 0) : em.progress;
      lastRise = Math.max(lastRise, slot.delay);
      const state = circleState(tt, circleCharge, spec, i + 1, slots.length + 1);
      if (reducedMotion) state.flare = 0;
      c.state = state;
      c.visible = !(igris && director.actorsHidden) && inRow;
      c.progress = progress;
      c.since = em.since;
      c.height = slot.height;
      c.symbolStrength = state.reveal * (0.55 + 0.45 * state.glow) * (1 - smoothstep(-0.2, 0.3, em.since)) * (1 - state.settle);
      // A column of light at the word on every circle, and the column a summon may rise in.
      const wordColumn = t !== null && t >= word ? 0.45 * Math.exp(-(t - word) * 3.5) : 0;
      const ownColumn = spec.emergence === 'column' && em.started ? 1.6 * smoothstep(0, 0.15, em.since) * (1 - smoothstep(0.7, 1.35, em.since)) : 0;
      c.column = igris ? 0 : Math.max(wordColumn, ownColumn);
      c.columnReach = ownColumn > wordColumn ? smoothstep(0, 0.25, em.since) : t === null ? 0 : smoothstep(word, word + 0.3, t);
      slot.focus = THREE.MathUtils.damp(slot.focus, director.armyFocus === spec.slot || director.armySelected === spec.slot ? 1 : 0, 10, dt);
      c.focus = slot.focus;

      // Each summon's own small strike as it starts to rise.
      if (!reducedMotion && em.started && em.since < 0.3 && !flashDone.current.has(spec.slot)) {
        flashDone.current.add(spec.slot);
        if (director.flash < LOOK.riseFlash) {
          director.flash = LOOK.riseFlash;
          director.flashSeed = 300 + spec.slot;
          director.flashBig = false;
        }
      }
      if (t === null) flashDone.current.delete(spec.slot);

      // Its figure (Igris draws his own).
      if (igris) {
        const stand = director.igrisStand;
        slot.world.copy(c.matrix);
        slot.height = THREE.MathUtils.lerp(1.74, 2.3, stand);
        slot.pickable = director.igrisShown && inRow;
        return;
      }
      if (!handle) {
        slot.pickable = false;
        return;
      }
      const shown = inRow && tt !== null && (reducedMotion ? progress >= 1 : em.since >= (spec.emergence === 'column' ? 0.12 : -0.02));
      handle.root.visible = shown;
      slot.height = handle.height;
      if (!shown) {
        slot.pickable = false;
        return;
      }
      handle.root.matrix.copy(c.matrix);
      handle.root.matrix.decompose(handle.root.position, handle.root.quaternion, handle.root.scale);
      // Idle: breath, a slow sway; floaters bob above the ground.
      const [amount, period] = LOOK.breath[spec.idle];
      const idle = guardianIdle(director.time + slot.seed * 3, period);
      const life = reducedMotion ? 0 : smoothstep(0.6, 1, progress);
      const b = idle.breath * amount * life;
      handle.inner.scale.set(1 - b * 0.35, 1 + b, 1 - b * 0.35);
      handle.inner.rotation.y = idle.sway * THREE.MathUtils.degToRad(LOOK.swayDeg) * life;
      const lift = spec.groundOffset * smoothstep(0.3, 1, progress) + (spec.idle === 'float' ? LOOK.bob * Math.sin(director.time * 1.3 + slot.seed * 5) * life : 0);
      handle.inner.position.y = lift;
      // Rising out of a pool: sunk, coming up (as Igris).
      const ease = (1 - Math.cos(Math.PI * progress)) / 2;
      const sink = spec.emergence === 'pool' && !reducedMotion ? (1 - ease) * handle.height * 1.03 : 0;
      const settledFor = em.since - ARMY_TIMING.emergeS[spec.emergence];
      const surge = em.started ? Math.exp(-Math.max(0, settledFor) * 1.4) * smoothstep(0.5, 1, progress) : 0;
      handle.update({
        progress,
        sink,
        focus: slot.focus,
        flash: reducedMotion ? 0 : director.flash,
        time: reducedMotion ? 0 : director.time,
        haze: row ? LOOK.haze.middle * (1 - row.front) : LOOK.haze[spec.row],
        aura: (LOOK.aura * smoothstep(0.55, 1, progress) + LOOK.surge * surge + LOOK.focusAura * slot.focus) * (1 + 0.5 * director.flash),
        surge,
        perMetre,
      });
      handle.root.updateMatrixWorld(true);
      slot.world.copy(handle.inner.matrixWorld);
      slot.pickable = progress >= 1;
    });

    // The word: lightning, a touch of shake, the shockwave from his feet.
    if (!reducedMotion && t !== null && t >= word) {
      const x = t - word;
      const strike = Math.exp(-x * 9) + (x > 0.16 ? 0.55 * Math.exp(-(x - 0.16) * 11) : 0);
      const amount = LOOK.flash * strike * director.fadeIn;
      if (amount > director.flash) {
        director.flash = amount;
        director.flashSeed = 250 + (x > 0.16 ? 1 : 0);
        director.flashBig = false;
      }
      director.shake = Math.max(director.shake, LOOK.shake * Math.exp(-x * 5));
    }
    const shock = shockwave(t);
    f?.update({
      time: director.time,
      armyT: t ?? -100,
      ariseAt: word,
      charge: director.actorsHidden || director.armyAt !== null ? 0 : charge,
      circles,
      floorY: s.groundY,
      shock:
        shock < 0
          ? null
          : {
              centre: _feet.set(frame.origin.x, s.groundY, frame.origin.z),
              radius: shock * LOOK.shockReach,
              width: LOOK.shockWidth * (0.6 + shock),
              strength: (1 - shock) * 1.4,
            },
    });

    // Ready to be picked once all have risen.
    if (!readyTold.current && t !== null && t >= (reducedMotion ? word + 0.3 : readyAt + lastRise)) {
      readyTold.current = true;
      onReadyRef.current?.();
    }

    // The page: the label at the summon under the pointer, the focus targets over their bodies.
    const el = dom?.current;
    if (!el) return;
    const labelled = director.armyFocus || director.armySelected;
    if (!mobile && el.label && labelled) {
      const slot = slots.find((x) => x.summon.spec.slot === labelled);
      if (slot) {
        const spec = slot.summon.spec;
        const head = spec.body.kind === 'igris' ? THREE.MathUtils.lerp(IGRIS_LABEL.kneel, IGRIS_LABEL.stand, director.igrisStand) : spec.labelAnchor[1];
        _corner.set(spec.labelAnchor[0], head, spec.labelAnchor[2]).applyMatrix4(slot.world).project(camera);
        const x = ((_corner.x + 1) / 2) * size.width;
        const top = ((1 - _corner.y) / 2) * size.height;
        // Kept under the page's header, and inside the screen: the box slides, its thread stays on the summon.
        const y = Math.max(top, LOOK.labelTopPx + el.labelSize.height);
        el.label.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
        const half = el.labelSize.width / 2;
        const shiftX = Math.min(Math.max(x, LOOK.labelMarginPx + half), size.width - LOOK.labelMarginPx - half) - x;
        el.label.style.setProperty('--label-shift', `${shiftX.toFixed(1)}px`);
      }
    }
    // Phones: each summon's own label, on a thread over its head: the one in front whole and high, its
    // neighbours smaller, dimmer and lower, the rest gone; none while a window is open over the row.
    if (mobile) {
      const R = LOOK.rowLabel;
      const open = director.armySelected !== 0;
      const frontTop = LOOK.labelTopPx + R.frontDrop;
      const sideTop = Math.max(R.sideTop * size.height, frontTop + 64);
      slots.forEach((slot, i) => {
        const label = el.row.get(slot.summon.spec.slot);
        if (!label) return;
        const a = Math.abs(i - director.carouselPos);
        const opacity =
          !readyTold.current || !slot.pickable || open
            ? 0
            : a <= 1
              ? (1 - (1 - R.sideOpacity) * a) * (1 - R.passFade * (1 - Math.abs(2 * a - 1)))
              : R.sideOpacity * THREE.MathUtils.clamp((R.reach - a) / (R.reach - 1), 0, 1);
        const style = label.el.style;
        if (opacity < 0.01) {
          if (style.visibility !== 'hidden') style.visibility = 'hidden';
          return;
        }
        const spec = slot.summon.spec;
        const head = spec.body.kind === 'igris' ? THREE.MathUtils.lerp(IGRIS_LABEL.kneel, IGRIS_LABEL.stand, director.igrisStand) : spec.labelAnchor[1];
        _corner.set(spec.labelAnchor[0], head, spec.labelAnchor[2]).applyMatrix4(slot.world).project(camera);
        const x = ((_corner.x + 1) / 2) * size.width;
        const top = ((1 - _corner.y) / 2) * size.height;
        const scale = 1 - (1 - R.sideScale) * Math.min(1, a);
        // Its box on its height (between the front's and the neighbours' as it moves), the thread down
        // to the head as long as that takes, within its bounds; under the header, the thread gives.
        const box = label.height * scale;
        const tail = ROW_LABEL_DOT_PX * scale;
        const band = THREE.MathUtils.lerp(sideTop, frontTop, Math.max(0, 1 - a));
        const thread = THREE.MathUtils.clamp(top - tail - band - box, R.thread[0], R.thread[1]);
        const bottom = Math.max(top - tail - thread, LOOK.labelTopPx + box);
        const length = Math.max(0, top - tail - bottom);
        const y = bottom + length + tail;
        const half = (label.width * scale) / 2;
        const shiftX = Math.min(Math.max(x, LOOK.labelMarginPx + half), size.width - LOOK.labelMarginPx - half) - x;
        style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
        style.setProperty('--label-shift', `${shiftX.toFixed(1)}px`);
        style.setProperty('--label-thread', `${(length / scale).toFixed(1)}px`);
        style.setProperty('--label-scale', scale.toFixed(3));
        style.setProperty('--label-front', Math.max(0, 1 - a).toFixed(3));
        style.opacity = opacity.toFixed(3);
        if (style.visibility !== 'visible') style.visibility = 'visible';
      });
    }
    for (const slot of slots) {
      const target = el.targets.get(slot.summon.spec.slot);
      if (!target) continue;
      const b = slot.target;
      const shown = slot.pickable && readyTold.current;
      if (shown) {
        const spec = slot.summon.spec;
        const boxes = spec.body.kind === 'igris' ? [director.igrisStand > 0.5 ? IGRIS_BOUNDS.stand : IGRIS_BOUNDS.kneel] : spec.bounds;
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const box of boxes)
          for (const cx of box.x)
            for (const cy of box.y)
              for (const cz of box.z) {
                _corner.set(cx, cy, cz).applyMatrix4(slot.world).project(camera);
                minX = Math.min(minX, _corner.x);
                maxX = Math.max(maxX, _corner.x);
                minY = Math.min(minY, _corner.y);
                maxY = Math.max(maxY, _corner.y);
              }
        const left = ((minX + 1) / 2) * size.width;
        const right = ((maxX + 1) / 2) * size.width;
        const top = ((1 - maxY) / 2) * size.height;
        const bottom = ((1 - minY) / 2) * size.height;
        if (Math.abs(left - b.left) > 1 || Math.abs(top - b.top) > 1 || Math.abs(right - left - b.width) > 1 || Math.abs(bottom - top - b.height) > 1) {
          b.left = left;
          b.top = top;
          b.width = right - left;
          b.height = bottom - top;
          target.style.left = `${left.toFixed(1)}px`;
          target.style.top = `${top.toFixed(1)}px`;
          target.style.width = `${b.width.toFixed(1)}px`;
          target.style.height = `${b.height.toFixed(1)}px`;
        }
      }
      if (shown !== b.shown) {
        b.shown = shown;
        target.style.visibility = shown ? 'visible' : 'hidden';
      }
    }
  });

  const onFigureReady = useMemo(() => () => setLoaded((n) => n + 1), []);
  return (
    <group>
      <SummonField ref={field} risings={risings} highQuality={highQuality} reducedMotion={reducedMotion} />
      {load &&
        slots.map((slot) => {
          const spec = slot.summon.spec;
          const style = EMERGENCE_STYLE[spec.emergence];
          if (spec.body.kind === 'igris') return null;
          return (
            <ErrorBoundary key={spec.slot} fallback={null}>
              <Suspense fallback={null}>
                {spec.body.kind === 'model' ? (
                  <ModelFigure
                    ref={slot.figure}
                    model={spec.body.model}
                    style={style}
                    aura={spec.aura}
                    haze={haze}
                    withAura={highQuality}
                    onReady={onFigureReady}
                  />
                ) : (
                  <PlaceholderFigure ref={slot.figure} style={style} aura={spec.aura} haze={haze} onReady={onFigureReady} />
                )}
              </Suspense>
            </ErrorBoundary>
          );
        })}
    </group>
  );
}
