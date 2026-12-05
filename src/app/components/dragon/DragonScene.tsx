import { Suspense, useEffect, useMemo, useRef, useState, type MutableRefObject, type RefObject } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { PerformanceMonitor, useGLTF } from '@react-three/drei';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import * as THREE from 'three';
import { DRAGON_MODEL_URL, Dragon } from './Dragon';
import { StageOnly } from './StageOnly';
import { HERO } from './hero';
import { Atmosphere, Embers, RoarShockwave } from './Effects';
import { hasSeenIntro } from './introMemory';
import { SETTLED_TIME } from './choreography';
import { Sky } from './Sky';
import { Lightning } from './Lightning';
import { FireBreath } from './Fire';
import { BreathEmbers, FeetMist, GroundCracks, Sun } from './Cinematic';
import { Ground, ImpactBurst, type StageRef } from './Ground';
import { Mist } from './Mist';
import { Environment } from './Environment';
import { Foreground } from './Foreground';
import { Character, CHARACTER_MODEL_URL } from './Character';
import { Igris } from './Igris';
import { ShadowReach } from './ShadowReach';
import { ChargeUp } from './Charge';
import { createDirector, type Director } from './director';
import { ShadowArmy, type ArmyDom, type ArmyPicker } from '../army/ShadowArmy';
import { activeSummons, type SummonSlot } from '../army/summons';
import { CAMERA_FOV, CAMERA_PITCH, CAMERA_Z, containedImageRect, createBaseCamera, toNdc, type StageLayout } from './layout';

function supportsWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

export interface DragonSceneProps {
  /** Flips the dragon into a shadow soldier ("ARISE"). */
  summoned: boolean;
  /** The character's <img> (his poster): the 3D stage and his model are fitted to where it sits on the page. */
  characterImg: RefObject<HTMLImageElement>;
  /** The text column; the dragon's wings are kept clear of it. */
  textColumn?: RefObject<HTMLElement>;
  /** Called once the scene draws the character itself, so the DOM image can be hidden. */
  onCharacterReady?: () => void;
  /** Jump straight to the landed dragon. */
  skipIntro?: boolean;
  /** Called once the entrance is over (played to the end, skipped, or not played at all). */
  onIntroEnd?: () => void;
  /** Hides the dragon and the character (and what hangs off them), leaving the storm, while
   *  something else plays them: the pre-rendered summon video. */
  actorsHidden?: boolean;
  /** Igris: not summoned ('down'), rising out of his pool from now on ('rise': the live summon), or
   *  already standing ('up': the summon video played his rise). */
  igris?: IgrisCall;
  /** Summon is being charged (pointed at, held down or focused): the scene gathers itself (HERO.charge). */
  charging?: boolean;
  /** The character has been clicked after ARISE: he changes into the System pose, his phone out. */
  system?: boolean;
  /** Called once the System's status window is fully drawn on his phone. */
  onSystemOpened?: () => void;
  /** An element to lay over Igris once he stands (the click that opens his status): the scene keeps its box over him. */
  igrisTarget?: RefObject<HTMLElement>;
  /** Called once Igris has stood up and can be clicked. */
  onIgrisStood?: () => void;
  /** Filled with what the page can ask the scene (hit tests on the actors), while the scene is up. */
  sceneApi?: MutableRefObject<SceneApi | null>;
  /**
   * The shadow army (army/ShadowArmy.tsx): 'called' from the click on (its circles hold), 'summoned'
   * once the shout starts (the word ARISE a second later, then the summons rise).
   */
  army?: ArmyCall;
  /** The page's label and focus targets over the summons, which the scene keeps placed. */
  armyDom?: RefObject<ArmyDom>;
  /** Called once the whole army has risen and can be picked. */
  onArmyReady?: () => void;
}

export type ArmyCall = 'none' | 'called' | 'summoned';

export type IgrisCall = 'down' | 'rise' | 'up';

/** Who can be clicked in the scene. */
export type Actor = 'jinwoo' | 'igris';

export interface SceneApi {
  /** Which actor is under this point of the page (CSS px), if any: a ray through the scene, against their bodies. */
  hitTest(clientX: number, clientY: number): Actor | null;
  /** Which summon of the army is under this point of the page (CSS px), unless the character stands in front of it. */
  pickSummon(clientX: number, clientY: number): SummonSlot | null;
  /** The summon under the pointer or focused (its slot), and the one whose window is open (0: none). */
  setArmyFocus(focus: number, selected: number): void;
  /**
   * Phones, where the army is a carousel behind him: the summon in front (its index in the army), and
   * how far a finger is dragging the row from it (CSS px, + to the right; 0 once it lets go).
   */
  setCarousel(index: number, dragPx: number): void;
}

/** Whether an object and all it hangs from are visible. */
function shown(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

/** Puts the scene's API where the page can reach it (inside the Canvas, where the renderer's state is). */
function SceneBridge({
  api,
  picker,
  director,
}: {
  api: MutableRefObject<SceneApi | null>;
  picker: MutableRefObject<ArmyPicker | null>;
  director: Director;
}) {
  const { scene, camera, gl } = useThree();
  useEffect(() => {
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const candidates: THREE.Object3D[] = [];
    const toNdc = (clientX: number, clientY: number) => {
      const rect = gl.domElement.getBoundingClientRect();
      if (!rect.width || !rect.height) return false;
      ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      return true;
    };
    api.current = {
      pickSummon(clientX, clientY) {
        return picker.current && toNdc(clientX, clientY) ? picker.current.pick(ndc) : null;
      },
      setArmyFocus(focus, selected) {
        director.armyFocus = focus;
        director.armySelected = selected;
      },
      setCarousel(index, dragPx) {
        director.carouselIndex = index;
        director.carouselDrag = dragPx;
      },
      hitTest(clientX, clientY) {
        if (!toNdc(clientX, clientY)) return null;
        raycaster.setFromCamera(ndc, camera);
        candidates.length = 0;
        scene.traverse((o) => {
          if ((o as THREE.Mesh).isMesh && o.userData.actor && shown(o)) candidates.push(o);
        });
        const hit = raycaster.intersectObjects(candidates, false)[0];
        return hit ? (hit.object.userData.actor as Actor) : null;
      },
    };
    return () => {
      api.current = null;
    };
  }, [api, picker, director, scene, camera, gl]);
  return null;
}

/**
 * Full-bleed WebGL backdrop for the hero: a storm sky, Kamish's approach and landing behind
 * the character, and the shadow extraction on summon. Rendering pauses while off-screen.
 */
/** Box of what is actually drawn inside `el`, including children that overflow it (a long paragraph). */
function contentRect(el: HTMLElement): DOMRect {
  const range = document.createRange();
  range.selectNodeContents(el);
  const a = range.getBoundingClientRect();
  const b = el.getBoundingClientRect();
  const left = Math.min(a.left, b.left);
  const top = Math.min(a.top, b.top);
  return new DOMRect(left, top, Math.max(a.right, b.right) - left, Math.max(a.bottom, b.bottom) - top);
}

// Start the model downloads as soon as this chunk loads (no dragon on phones, which show none).
if (typeof window !== 'undefined') {
  useGLTF.preload(CHARACTER_MODEL_URL, false, true);
  if (window.innerWidth >= HERO.layout.mobileBelow) useGLTF.preload(DRAGON_MODEL_URL, false, true);
}

export default function DragonScene({
  summoned,
  characterImg,
  textColumn,
  onCharacterReady,
  skipIntro,
  onIntroEnd,
  actorsHidden = false,
  igris = 'down',
  charging = false,
  system = false,
  onSystemOpened,
  igrisTarget,
  onIgrisStood,
  sceneApi,
  army = 'none',
  armyDom,
  onArmyReady,
}: DragonSceneProps) {
  const director = useMemo(() => {
    const d = createDirector();
    // Return visits start with the dragon already landed.
    if (hasSeenIntro()) {
      d.introOffset = SETTLED_TIME;
      d.introSkipped = true;
    }
    return d;
  }, []);
  const stage = useMemo<StageRef>(() => ({ current: null }), []);
  const layout = useRef<StageLayout | null>(null);
  const baseCamera = useMemo(() => createBaseCamera(1), []);
  const reducedMotion = usePrefersReducedMotion();
  const [webgl] = useState(supportsWebGL);
  const [visible, setVisible] = useState(true);
  const [highQuality, setHighQuality] = useState(true);
  const wrapper = useRef<HTMLDivElement>(null);
  const isNarrow = typeof window !== 'undefined' && window.innerWidth < 768;
  // Phones get the storm and the character but no dragon (and never download the model).
  const [withDragon] = useState(() => typeof window === 'undefined' || window.innerWidth >= HERO.layout.mobileBelow);
  // Igris's model is fetched once the character is drawn, so it never holds him up.
  const [characterDrawn, setCharacterDrawn] = useState(false);
  // The army: every summon with a model (and, in development, the stand-ins for those still waiting
  // for theirs). Its models are fetched once the character is drawn and the browser is idle (on
  // phones, once Summon is first charged), or at the click at the latest.
  const summons = useMemo(() => activeSummons(import.meta.env.DEV), []);
  const armyPicker = useRef<ArmyPicker | null>(null);
  const [armyLoad, setArmyLoad] = useState(false);
  useEffect(() => {
    if (armyLoad || !characterDrawn) return;
    if (army !== 'none' || (!withDragon && charging)) {
      setArmyLoad(true);
      return;
    }
    if (!withDragon) return;
    const hasIdle = typeof window.requestIdleCallback === 'function';
    const go = () => setArmyLoad(true);
    const idle = hasIdle ? window.requestIdleCallback(go, { timeout: 4000 }) : window.setTimeout(go, 1500);
    return () => {
      if (hasIdle) window.cancelIdleCallback(idle);
      else window.clearTimeout(idle);
    };
  }, [armyLoad, characterDrawn, army, charging, withDragon]);

  useEffect(() => {
    director.actorsHidden = actorsHidden;
  }, [actorsHidden, director]);

  useEffect(() => {
    if (army !== 'none') director.armyCalled = true;
    if (army === 'summoned' && director.armyAt === null) director.armyAt = director.time;
  }, [army, director]);

  useEffect(() => {
    if (igris === 'down') director.igrisAt = null;
    else if (igris === 'up') director.igrisAt = -Infinity;
    else if (director.igrisAt === null) director.igrisAt = director.time;
  }, [igris, director]);

  useEffect(() => {
    director.charging = charging;
  }, [charging, director]);

  useEffect(() => {
    if (summoned && director.summonAt === null) director.summonAt = director.time;
  }, [summoned, director]);

  useEffect(() => {
    const el = wrapper.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Track where the character and the text sit on the canvas (layout changes only, not per frame).
  useEffect(() => {
    const el = wrapper.current;
    const img = characterImg.current;
    const text = textColumn?.current;
    if (!el || !img) return;
    const measure = () => {
      if (!img.naturalWidth) return;
      const canvas = el.getBoundingClientRect();
      layout.current = {
        character: toNdc(containedImageRect(img), canvas),
        text: text ? toNdc(contentRect(text), canvas) : null,
        viewportWidth: window.innerWidth,
      };
    };
    measure();
    img.addEventListener('load', measure);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(img);
    if (text) ro.observe(text);
    window.addEventListener('resize', measure);
    return () => {
      img.removeEventListener('load', measure);
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [characterImg, textColumn]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      director.pointer.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [director]);

  // Page scroll drives the fly-away: gone once the hero has scrolled `goneAt` of a screen.
  useEffect(() => {
    const onScroll = () => {
      director.flyTarget = Math.min(1, Math.max(0, window.scrollY / (window.innerHeight * HERO.scroll.goneAt)));
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [director]);

  // The sun and its light shafts: where the dragon is shown, at full quality only.
  const sunOn = HERO.fx.sun.enabled && withDragon && highQuality;
  // The ruins, ridge, rocks, moon and keep: wherever the dragon is. Cheap (about 36k triangles, one
  // simple shader), so a dip in frame rate does not take the whole world away mid-scene.
  const envOn = withDragon;

  if (!webgl) return null;

  return (
    <div ref={wrapper} className="absolute inset-0" aria-hidden="true">
      <Canvas
        frameloop={visible ? 'always' : 'never'}
        dpr={highQuality ? [1, 1.5] : 1}
        camera={{ position: [0, 0, CAMERA_Z], rotation: [CAMERA_PITCH, 0, 0], fov: CAMERA_FOV, near: 0.5, far: 4000 }}
        gl={{ antialias: false, powerPreference: 'high-performance', toneMapping: THREE.ACESFilmicToneMapping }}
        onCreated={({ gl }) => gl.setClearColor('#000000')}
        style={{ pointerEvents: 'none' }}
      >
        <PerformanceMonitor onDecline={() => setHighQuality(false)} />
        {sceneApi && <SceneBridge api={sceneApi} picker={armyPicker} director={director} />}
        <Suspense fallback={null}>
          <Atmosphere director={director} reducedMotion={reducedMotion} />
          <Sky director={director} />
          <Lightning director={director} />
          {sunOn && <Sun director={director} stage={stage} />}
          <Ground director={director} stage={stage} />
          <Mist director={director} stage={stage} count={isNarrow ? 8 : 14} veil={withDragon ? 5 : 0} />
          {/* The world behind the dragon: its own Suspense, fetched once the character is drawn, and fades in. */}
          {envOn && characterDrawn && (
            <Suspense fallback={null}>
              <Environment director={director} stage={stage} />
            </Suspense>
          )}
          {/* The dragon stays through the summon video, which does not draw one. */}
          {withDragon ? (
            <group>
              <Dragon
                director={director}
                summoned={summoned}
                reducedMotion={reducedMotion}
                stage={stage}
                layout={layout}
                baseCamera={baseCamera}
                skipIntro={skipIntro}
                onIntroEnd={onIntroEnd}
              />
            </group>
          ) : (
            <StageOnly director={director} stage={stage} layout={layout} baseCamera={baseCamera} onIntroEnd={onIntroEnd} />
          )}
          {/* After the dragon (or StageOnly): it adds its flickers to the flash they set. */}
          <ChargeUp director={director} reducedMotion={reducedMotion} />
          {/* After the charge-up: the army's flashes are the strongest of the storm's, the charge's and its own. */}
          {characterDrawn && (
            <ShadowArmy
              director={director}
              stage={stage}
              baseCamera={baseCamera}
              reducedMotion={reducedMotion}
              highQuality={highQuality}
              mobile={!withDragon}
              summons={summons}
              load={armyLoad}
              dom={armyDom}
              picker={armyPicker}
              onReady={onArmyReady}
            />
          )}
          {/* His own Suspense: the storm does not wait for his model, and his poster shows until it is in. */}
          <Suspense fallback={null}>
            <group visible={!actorsHidden}>
              <Character
                director={director}
                summoned={summoned}
                system={system}
                onSystemOpened={onSystemOpened}
                stage={stage}
                baseCamera={baseCamera}
                reducedMotion={reducedMotion}
                onFirstFrame={() => {
                  setCharacterDrawn(true);
                  onCharacterReady?.();
                }}
              />
            </group>
          </Suspense>
          {characterDrawn && (
            <Suspense fallback={null}>
              <group visible={!actorsHidden}>
                <ShadowReach director={director} stage={stage} baseCamera={baseCamera} reducedMotion={reducedMotion} />
                <Igris
                  director={director}
                  stage={stage}
                  layout={layout}
                  baseCamera={baseCamera}
                  reducedMotion={reducedMotion}
                  highQuality={highQuality && !isNarrow}
                  target={igrisTarget}
                  onStood={onIgrisStood}
                  actorsHidden={actorsHidden}
                />
              </group>
            </Suspense>
          )}
          {/* Rock spires and crystals framing the bottom corners, in front of everything. */}
          {envOn && characterDrawn && <Foreground director={director} />}
          <ImpactBurst director={director} stage={stage} count={isNarrow ? 260 : 600} />
          <Embers director={director} stage={stage} count={isNarrow ? 160 : 380} />
          <RoarShockwave director={director} />
          {withDragon && (
            <group>
              <GroundCracks director={director} stage={stage} />
              <BreathEmbers director={director} />
              <FireBreath director={director} />
              <FeetMist director={director} stage={stage} />
            </group>
          )}
          <EffectComposer multisampling={highQuality ? 4 : 0}>
            {/* Threshold above 1 so only emissive embers, sparks and eyes bloom, not the shirt. */}
            <Bloom mipmapBlur intensity={1.0} luminanceThreshold={1.0} luminanceSmoothing={0.25} radius={0.75} />
            <Vignette offset={0.25} darkness={0.7} />
          </EffectComposer>
        </Suspense>
      </Canvas>
    </div>
  );
}
