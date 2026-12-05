import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
  type TargetAndTransition,
  type Transition,
} from 'motion/react';
import { lazy, Suspense, useCallback, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ErrorBoundary } from './ErrorBoundary';
import { SkillModal } from './SkillModal';
import { sparesData } from './summonVideo';
import { shadowArmy } from '@/data/shadowArmy';
import citadelImage from '@/assets/env/citadel.webp';
import crystalsImage from '@/assets/env/crystals.webp';
import type { ShadowSoldier } from '@/types';

/** A soldier's own model, live on his card (three.js: loaded only for a card that shows one). */
const SoldierModel = lazy(() => import('./army/SoldierModel'));

let modelsAllowed: boolean | undefined;
/**
 * Whether cards may show their soldiers' models: the browser draws WebGL, and does not ask to spare
 * the visitor's data (each model is about 0.7 MB). Otherwise every card keeps its picture.
 */
function canShowModels(): boolean {
  if (modelsAllowed === undefined) {
    try {
      const canvas = document.createElement('canvas');
      modelsAllowed = Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl')) && !sparesData();
    } catch {
      modelsAllowed = false;
    }
  }
  return modelsAllowed;
}

/**
 * The army's entrance: as each card comes into view, its soldier rises out of a pool of shadow, the
 * way Igris rises in the hero. The pool opens, he comes up out of it with his lower part still
 * swallowed in shadow and a line of light where he crosses its surface, then the shadow drains
 * from him and the pool closes to a dark patch at his feet. Times are seconds from his summon.
 */
const ARMY = {
  /** Between one soldier's summon and the next's, when several cards come into view together. */
  stagger: 0.3,
  /** The card shows, then the pool opens. */
  cardS: 0.5,
  poolAt: 0.15,
  poolS: 0.45,
  /** He rises, eased in and out. */
  riseAt: 0.45,
  riseS: 1.2,
  /** Then the shadow on him and the line of light drain away, and the pool closes. */
  settleS: 0.5,
  /** Height of the pool's surface above the bottom of the picture (px): nothing of him is drawn below it. */
  surfacePx: 18,
  /** Sparks that rise out of the pool with him. */
  motes: 8,
} as const;
const RISEN_AT = ARMY.riseAt + ARMY.riseS;

/** Columns on a wide screen: one row of five, two rows of three, or four and three. */
const WIDE_COLUMNS: Record<number, string> = { 5: 'lg:grid-cols-5', 6: 'lg:grid-cols-3', 7: 'lg:grid-cols-4' };
const COUNT_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

/** Shadow over the part of him nearest the pool's surface, fading out upward. */
const BAND_MASK = 'linear-gradient(to top, #000 0%, #000 10%, transparent 38%)';
/** The line of light: a few pixels right at the surface, softening upward. */
const EDGE_MASK = 'linear-gradient(to top, #000 0%, rgba(0, 0, 0, 0.45) 1.2%, transparent 3.5%)';

/** Paints an element in the shape of `image` (as `object-contain object-bottom` lays it out). */
function silhouette(image: string, color: string): CSSProperties {
  const shape = `url(${image})`;
  return {
    background: color,
    maskImage: shape,
    WebkitMaskImage: shape,
    maskSize: 'contain',
    WebkitMaskSize: 'contain',
    maskRepeat: 'no-repeat',
    WebkitMaskRepeat: 'no-repeat',
    maskPosition: 'center bottom',
    WebkitMaskPosition: 'center bottom',
  };
}

/** Where a keyframed animation ends, for showing it at once (reduced motion). */
function settled(to: TargetAndTransition): TargetAndTransition {
  return Object.fromEntries(
    Object.entries(to).map(([key, value]) => [key, Array.isArray(value) ? value[value.length - 1] : value])
  ) as TargetAndTransition;
}

interface SoldierCardProps {
  soldier: ShadowSoldier;
  selected: boolean;
  onSelect: () => void;
  /** Seconds to wait before this soldier's summon, so soldiers coming into view together rise in turn. */
  claimDelay: () => number;
  /** Called once he stands. */
  onRisen: () => void;
  reducedMotion: boolean;
}

function SoldierCard({ soldier, selected, onSelect, claimDelay, onRisen, reducedMotion }: SoldierCardProps) {
  // 1 = all of him under the pool's surface, 0 = standing on it. The figure, its shadow and its line
  // of light all move with this one value.
  const sink = useMotionValue(reducedMotion ? 0 : 1);
  const y = useTransform(sink, (v) => `${v * 100}%`);
  // Seconds from the moment the card came into view to his summon (null until then).
  const [start, setStart] = useState<number | null>(reducedMotion ? 0 : null);
  // Once he stands, his own model (if he has one, and it has loaded) takes the picture's place.
  const card = useRef<HTMLDivElement>(null);
  const [risen, setRisen] = useState(reducedMotion);
  const [modelDrawn, setModelDrawn] = useState(false);
  const onModelDrawn = useCallback(() => setModelDrawn(true), []);
  const withModel = soldier.model !== undefined && start !== null && canShowModels();
  const live = withModel && modelDrawn && risen;

  const summon = () => {
    if (start !== null) return;
    const delay = claimDelay();
    setStart(delay);
    animate(sink, 0, {
      delay: delay + ARMY.riseAt,
      duration: ARMY.riseS,
      ease: [0.45, 0, 0.55, 1],
      onComplete: () => {
        setRisen(true);
        onRisen();
      },
    });
  };

  /** `to`, played `at` seconds into his summon once it has started; shown at once in reduced motion. */
  const play = (to: TargetAndTransition, at: number, transition: Transition): TargetAndTransition | undefined => {
    if (reducedMotion) return settled(to);
    if (start === null) return undefined;
    return { ...to, transition: { ...transition, delay: start + at } };
  };
  const from = <T,>(value: T) => (reducedMotion ? false : value);

  const motes = useMemo(
    () =>
      Array.from({ length: ARMY.motes }, () => ({
        left: 22 + Math.random() * 56,
        rise: 70 + Math.random() * 120,
        delay: Math.random() * ARMY.riseS * 0.8,
        duration: 0.9 + Math.random() * 0.7,
      })),
    []
  );

  const poolS = RISEN_AT + ARMY.settleS - ARMY.poolAt;
  const poolTimes = [0, ARMY.poolS / poolS, (RISEN_AT - ARMY.poolAt) / poolS, 1];

  return (
    <motion.div
      ref={card}
      className={`group relative ${soldier.draft ? 'cursor-default' : 'cursor-pointer'}`}
      initial={from({ opacity: 0, y: 30 })}
      animate={play({ opacity: 1, y: 0 }, 0, { duration: ARMY.cardS, ease: 'easeOut' })}
      viewport={{ once: true, amount: 0.35 }}
      onViewportEnter={summon}
      onClick={onSelect}
      whileHover={{ scale: 1.05, z: 50 }}
    >
      {/* Card Container */}
      <div
        className="relative bg-gradient-to-b from-[#0F1A33] to-[#0A0F1F] rounded-2xl overflow-hidden border-2 transition-all duration-500"
        style={{
          borderColor: selected ? soldier.color : 'rgba(59, 164, 255, 0.2)',
          boxShadow: selected ? `0 0 60px ${soldier.color}80, 0 0 100px ${soldier.accentColor}40` : '0 0 0 transparent',
        }}
      >
        {/* Number Badge: once he stands */}
        <div className="absolute top-4 left-4 z-20">
          <motion.div
            className="w-10 h-10 rounded-full flex items-center justify-center font-bold text-white"
            style={{
              background: `linear-gradient(135deg, ${soldier.color}, ${soldier.accentColor})`,
              boxShadow: `0 0 20px ${soldier.color}80`,
            }}
            initial={from({ scale: 0, rotate: -180 })}
            animate={play({ scale: 1, rotate: 0 }, RISEN_AT - 0.1, { type: 'spring', bounce: 0.6 })}
          >
            {soldier.id}
          </motion.div>
        </div>

        {/* Shadow Soldier Image */}
        <div className="relative h-72 overflow-hidden">
          {/* Glow behind soldier: comes up as he stands */}
          <motion.div
            className="absolute inset-0"
            initial={from({ opacity: 0 })}
            animate={play({ opacity: 1 }, RISEN_AT - 0.3, { duration: 0.8 })}
          >
            <motion.div
              className="absolute inset-0 blur-2xl opacity-40"
              style={{ background: `radial-gradient(circle at center, ${soldier.color}, transparent 70%)` }}
              animate={{ scale: [1, 1.2, 1], opacity: [0.3, 0.6, 0.3] }}
              transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
            />
          </motion.div>

          {/* The pool of shadow he rises from: opens, holds while he rises, then closes to a patch at his feet */}
          <motion.div
            className="absolute left-1/2 h-5 w-[72%] rounded-[50%] pointer-events-none"
            style={{
              x: '-50%',
              bottom: ARMY.surfacePx - 10,
              background: 'radial-gradient(ellipse at center, rgba(4,5,12,0.95) 0%, rgba(4,5,12,0.9) 50%, transparent 72%)',
              boxShadow: `0 0 18px 3px ${soldier.color}70, inset 0 0 10px ${soldier.accentColor}90`,
            }}
            initial={from({ scaleX: 0, scaleY: 0, opacity: 0 })}
            animate={play(
              { scaleX: [0, 1, 1, 0.75], scaleY: [0, 1, 1, 0.75], opacity: [0, 1, 1, 0.55] },
              ARMY.poolAt,
              { duration: poolS, times: poolTimes, ease: 'easeOut' }
            )}
          />

          {/* He rises out of it: nothing of him below its surface (this box's bottom) is drawn */}
          <div className="absolute inset-x-0 top-0 overflow-hidden z-10" style={{ bottom: ARMY.surfacePx }}>
            {soldier.image ? (
              <motion.img
                src={soldier.image}
                alt={soldier.name}
                loading="lazy"
                decoding="async"
                className="absolute inset-0 w-full h-full object-contain object-bottom"
                style={{ y, filter: 'drop-shadow(0 10px 30px rgba(0, 0, 0, 0.8))' }}
                animate={{ opacity: live ? 0 : 1 }}
                transition={{ duration: 0.6 }}
              />
            ) : (
              // A draft without art yet: an empty frame that says so, rather than someone else's picture.
              <motion.div
                className="absolute inset-x-10 top-6 bottom-0 flex items-end justify-center rounded-t-[999px] border border-dashed pb-10 text-xs uppercase tracking-[0.2em] text-[#9BA6B2]"
                style={{ y, borderColor: `${soldier.color}66` }}
              >
                Art to come
              </motion.div>
            )}
            {/* His own model, live, once he stands: it loads while he rises, then fades in over the picture */}
            {withModel && (
              <motion.div
                className="absolute inset-0"
                initial={{ opacity: 0 }}
                animate={{ opacity: live ? 1 : 0 }}
                transition={{ duration: 0.6 }}
              >
                <ErrorBoundary fallback={null}>
                  <Suspense fallback={null}>
                    <SoldierModel name={soldier.model!} card={card} still={reducedMotion} onReady={onModelDrawn} />
                  </Suspense>
                </ErrorBoundary>
              </motion.div>
            )}
            {!reducedMotion && soldier.image && (
              <>
                {/* While he rises, the shadow still swallows the part of him nearest the surface... */}
                <motion.div
                  className="absolute inset-0 pointer-events-none"
                  style={{ maskImage: BAND_MASK, WebkitMaskImage: BAND_MASK }}
                  initial={{ opacity: 0.92 }}
                  animate={play({ opacity: 0 }, RISEN_AT, { duration: ARMY.settleS })}
                >
                  <motion.div className="absolute inset-0" style={{ y, ...silhouette(soldier.image, '#04050b') }} />
                </motion.div>
                {/* ...with a line of light where he crosses it */}
                <motion.div
                  className="absolute inset-0 pointer-events-none mix-blend-screen"
                  style={{ maskImage: EDGE_MASK, WebkitMaskImage: EDGE_MASK }}
                  initial={{ opacity: 0.85 }}
                  animate={play({ opacity: 0 }, RISEN_AT, { duration: ARMY.settleS })}
                >
                  <motion.div className="absolute inset-0" style={{ y, ...silhouette(soldier.image, soldier.accentColor) }} />
                </motion.div>
              </>
            )}
          </div>

          {/* Sparks rising out of the pool with him */}
          {!reducedMotion &&
            motes.map((m, i) => (
              <motion.span
                key={i}
                className="absolute w-1 h-1 rounded-full pointer-events-none z-20"
                style={{
                  left: `${m.left}%`,
                  bottom: ARMY.surfacePx,
                  background: i % 2 === 0 ? soldier.color : soldier.accentColor,
                  boxShadow: `0 0 6px ${i % 2 === 0 ? soldier.color : soldier.accentColor}`,
                }}
                initial={{ opacity: 0, y: 0 }}
                animate={play({ opacity: [0, 1, 0], y: -m.rise }, ARMY.riseAt + m.delay, {
                  duration: m.duration,
                  ease: 'easeOut',
                })}
              />
            ))}

          {/* Energy particles around soldier */}
          {selected && (
            <>
              {Array.from({ length: 12 }).map((_, i) => (
                <motion.div
                  key={i}
                  className="absolute w-2 h-2 rounded-full z-20"
                  style={{
                    background: i % 2 === 0 ? soldier.color : soldier.accentColor,
                    boxShadow: `0 0 10px ${i % 2 === 0 ? soldier.color : soldier.accentColor}`,
                    left: '50%',
                    top: '50%',
                  }}
                  animate={{
                    x: Math.cos((i * Math.PI * 2) / 12) * 100,
                    y: Math.sin((i * Math.PI * 2) / 12) * 100,
                    opacity: [0, 1, 0],
                    scale: [0, 1, 0],
                  }}
                  transition={{ duration: 1.5, repeat: Infinity, delay: i * 0.1 }}
                />
              ))}
            </>
          )}
        </div>

        {/* Info Section */}
        <div className="p-6 space-y-3 relative z-10">
          <h3 className="text-[18px] font-bold" style={{ color: soldier.color }}>
            {soldier.name}
          </h3>
          <p className="text-[14px] text-[#F5F7FA] font-medium">{soldier.title}</p>
          <p className="text-[13px] text-[#9BA6B2] leading-relaxed">{soldier.description}</p>
        </div>

        {/* Bottom glow bar: fills as he rises */}
        <motion.div
          className="absolute bottom-0 left-0 right-0 h-1"
          style={{ background: `linear-gradient(90deg, ${soldier.color}, ${soldier.accentColor})` }}
          initial={from({ scaleX: 0 })}
          animate={play({ scaleX: 1 }, ARMY.riseAt, { duration: ARMY.riseS, ease: 'easeInOut' })}
        />

        {/* Hover glow effect */}
        <div
          className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none rounded-2xl"
          style={{ background: `radial-gradient(circle at center, ${soldier.color}20, transparent 70%)` }}
        />
      </div>

      {/* Floating lightning effect: once he stands */}
      <motion.div
        className="absolute inset-0 pointer-events-none"
        initial={from({ opacity: 0 })}
        animate={play({ opacity: 1 }, RISEN_AT, { duration: 0.6 })}
      >
        {[0, 1, 2].map((i) => (
          <motion.div
            key={i}
            className="absolute w-px h-8 rounded-full"
            style={{
              background: `linear-gradient(to bottom, ${soldier.color}, transparent)`,
              left: `${30 + i * 20}%`,
              top: '10%',
            }}
            animate={{ y: [0, 280], opacity: [0, 1, 0] }}
            transition={{ duration: 2, repeat: Infinity, delay: i * 0.4 + Math.random() * 2, ease: 'linear' }}
          />
        ))}
      </motion.div>
    </motion.div>
  );
}

export function SkillsSection() {
  const [selectedSoldier, setSelectedSoldier] = useState<number | null>(null);
  const reducedMotion = useReducedMotion() ?? false;
  // How many soldiers stand: the count under the grid goes up as each one rises.
  const [risen, setRisen] = useState(() => (reducedMotion ? shadowArmy.length : 0));
  const onRisen = useCallback(() => setRisen((n) => n + 1), []);
  // When the next soldier may be summoned (performance.now() ms): those that come into view together
  // rise one after another, and one coming into view alone rises at once.
  const nextSummon = useRef(0);
  const claimDelay = useCallback(() => {
    const now = performance.now();
    const at = Math.max(now, nextSummon.current);
    nextSummon.current = at + ARMY.stagger * 1000;
    return (at - now) / 1000;
  }, []);

  const ambientParticles = useMemo(
    () =>
      Array.from({ length: 20 }, () => ({
        left: Math.random() * 100,
        top: Math.random() * 100,
        duration: 3 + Math.random() * 2,
        delay: Math.random() * 2,
      })),
    []
  );

  const selectedSoldierData = selectedSoldier ? shadowArmy.find((s) => s.id === selectedSoldier) || null : null;

  return (
    <>
      <section id="skills" className="py-32 relative overflow-hidden">
        {/* Background */}
        <div className="absolute inset-0 bg-gradient-to-b from-[#0A0F1F] via-[#0F1A33] to-[#0A0F1F]" />

        {/* The Shadow Monarch's citadel, far off behind the heading (scripts/models/prepare-env.mjs) */}
        <img
          src={citadelImage}
          alt=""
          aria-hidden="true"
          loading="lazy"
          decoding="async"
          className="pointer-events-none select-none absolute left-1/2 top-0 w-[min(980px,92%)] -translate-x-1/2 opacity-[0.22] mix-blend-screen [mask-image:linear-gradient(to_bottom,black_35%,transparent_95%)]"
        />

        {/* Mana crystals at either side of the army, md and up */}
        <img
          src={crystalsImage}
          alt=""
          aria-hidden="true"
          loading="lazy"
          decoding="async"
          className="pointer-events-none select-none absolute -left-10 bottom-10 hidden md:block w-[280px] lg:w-[340px] opacity-40 drop-shadow-[0_0_40px_rgba(59,164,255,0.45)] [mask-image:linear-gradient(to_top,transparent_0%,black_30%)]"
        />
        <img
          src={crystalsImage}
          alt=""
          aria-hidden="true"
          loading="lazy"
          decoding="async"
          className="pointer-events-none select-none absolute -right-10 bottom-24 hidden md:block w-[220px] lg:w-[270px] -scale-x-100 opacity-30 drop-shadow-[0_0_40px_rgba(59,164,255,0.45)] [mask-image:linear-gradient(to_top,transparent_0%,black_30%)]"
        />

        {/* Ambient particles */}
        <div className="absolute inset-0 opacity-30">
          {ambientParticles.map((p, i) => (
            <motion.div
              key={i}
              className="absolute w-1 h-1 bg-[#3BA4FF] rounded-full"
              style={{
                left: `${p.left}%`,
                top: `${p.top}%`,
              }}
              animate={{
                y: [0, -30, 0],
                opacity: [0.2, 1, 0.2],
              }}
              transition={{
                duration: p.duration,
                repeat: Infinity,
                delay: p.delay,
              }}
            />
          ))}
        </div>

        <div className="max-w-[1400px] mx-auto px-8 relative z-10">
          {/* Header */}
          <motion.div
            className="text-center mb-20"
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6 }}
          >
            <motion.h2
              className="text-[48px] md:text-[64px] leading-tight font-bold mb-6"
              initial={{ opacity: 0, scale: 0.9 }}
              whileInView={{ opacity: 1, scale: 1 }}
              viewport={{ once: true }}
              transition={{ duration: 0.8 }}
            >
              <span className="bg-gradient-to-r from-[#3BA4FF] via-[#00E0FF] to-[#A855F7] bg-clip-text text-transparent">
                Shadow Army
              </span>
            </motion.h2>
            <p className="text-[20px] text-[#9BA6B2] max-w-2xl mx-auto">
              {COUNT_WORDS[shadowArmy.length] ?? shadowArmy.length} elite warriors summoned to conquer any technical challenge
            </p>
          </motion.div>

          {/* Shadow Army Grid */}
          <div className={`grid grid-cols-1 md:grid-cols-2 ${WIDE_COLUMNS[shadowArmy.length] ?? 'lg:grid-cols-3'} gap-6`}>
            {shadowArmy.map((soldier) => (
              <SoldierCard
                key={soldier.id}
                soldier={soldier}
                selected={selectedSoldier === soldier.id}
                onSelect={() => {
                  if (!soldier.draft) setSelectedSoldier(soldier.id);
                }}
                claimDelay={claimDelay}
                onRisen={onRisen}
                reducedMotion={reducedMotion}
              />
            ))}
          </div>

          {/* Summoned count: goes up as each soldier stands */}
          <motion.div
            className="text-center mt-16"
            initial={{ opacity: 0 }}
            whileInView={{ opacity: 1 }}
            viewport={{ once: true }}
            transition={{ delay: 0.4 }}
          >
            <p className="text-[#3BA4FF] text-sm tracking-wider">
              SOLDIERS SUMMONED:{' '}
              <motion.span
                key={risen}
                className="inline-block font-bold text-[#00E0FF]"
                initial={reducedMotion || risen === 0 ? false : { scale: 1.5, textShadow: '0 0 12px #00E0FF' }}
                animate={{ scale: 1, textShadow: '0 0 0px #00E0FF' }}
                transition={{ duration: 0.4 }}
              >
                {risen} / {shadowArmy.length}
              </motion.span>
            </p>
          </motion.div>
        </div>
      </section>

      {/* Skill Modal */}
      {selectedSoldierData && (
        <SkillModal
          soldier={selectedSoldierData}
          isOpen={selectedSoldier !== null}
          onClose={() => setSelectedSoldier(null)}
        />
      )}
    </>
  );
}
