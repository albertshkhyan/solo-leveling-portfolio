import { animate, motion, useMotionValue, useTransform, type MotionValue } from 'motion/react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  Suspense,
  forwardRef,
  lazy,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import type { Project } from '@/types';
import { ErrorBoundary } from '../ErrorBoundary';
import { CARD, CARD_HEIGHT, ProjectCard } from './ProjectCard';
import { layoutFor, releaseSteps, ringOffset, slotFor, stepPx, wrap, type CoverflowLayout } from './coverflow';
import { DeviceFocusOverlay, HoverHint } from './DeviceFocus';
import { VIEW, bandAbout, phaseOf } from './platform';
import { FocusProvider, useFocusController } from './useFocusController';

/** The cards' platforms, drawn in 3D: loaded as the section nears the screen. */
const PlatformStage = lazy(() => import('./PlatformStage'));

type ViewMode = 'business' | 'engineering';

/** The row's glide to a card. */
const GLIDE = { type: 'spring', stiffness: 200, damping: 30, restDelta: 0.0005 } as const;
/** A drag starts once the pointer has moved this far across (CSS px), and more across than down. */
const DRAG_START = 8;
/** A horizontal wheel or trackpad swipe moves the row one card once it has scrolled this far (CSS px). */
const WHEEL_STEP = 50;
/** After a wheel step, the rest of that swipe (its momentum) is ignored until the wheel has been still this long (ms). */
const WHEEL_QUIET = 140;

/** The page's width, without a scrollbar (CSS px). */
function useViewportWidth() {
  const [width, setWidth] = useState(() => document.documentElement.clientWidth);
  useEffect(() => {
    const onResize = () => setWidth(document.documentElement.clientWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return width;
}

interface SlideProps {
  i: number;
  count: number;
  /** The row's place on the ring. */
  at: MotionValue<number>;
  layout: CoverflowLayout;
  label: string;
  /** Out of sight (past the neighbours shown): hidden from assistive tech too. */
  away: boolean;
  children: ReactNode;
}

/** One card's place in the row, following the row as it moves. */
function Slide({ i, count, at, layout, label, away, children }: SlideProps) {
  const slot = (v: number) => slotFor(ringOffset(i, v, count), layout, CARD.width);
  const x = useTransform(at, (v) => slot(v).x);
  const scale = useTransform(at, (v) => slot(v).scale);
  const opacity = useTransform(at, (v) => slot(v).opacity);
  const zIndex = useTransform(at, (v) => slot(v).z);
  const pointerEvents = useTransform(opacity, (o) => (o < 0.05 ? 'none' : 'auto'));
  return (
    <motion.div
      role="group"
      aria-roledescription="slide"
      aria-label={label}
      aria-hidden={away || undefined}
      className="absolute left-1/2 will-change-transform"
      style={{
        // Grown and shrunk about where its platform stands, so all stand on one ground.
        top: -CARD.stand * (1 - layout.scale),
        width: CARD.width,
        height: CARD_HEIGHT,
        marginLeft: -CARD.width / 2,
        transformOrigin: `50% ${CARD.stand}px`,
        x,
        scale,
        opacity,
        zIndex,
        pointerEvents,
      }}
    >
      {children}
    </motion.div>
  );
}

/** A ring of light on the ground about the middle card's platform, in its project's colour, seen as the platforms are. */
function GroundRing({ color, scale, ground, reducedMotion }: { color: string; scale: number; ground: number; reducedMotion: boolean }) {
  const w = 390 * scale;
  const h = w * VIEW.sin;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute left-1/2"
      style={{ top: ground - h / 2, width: w, height: h, marginLeft: -w / 2 }}
    >
      <span
        className="absolute inset-0 rounded-[50%]"
        style={{ background: `radial-gradient(closest-side, ${color}38, ${color}12 62%, transparent)` }}
      />
      <motion.span
        className="absolute inset-0 rounded-[50%] border-[1.5px] transition-[border-color,box-shadow] duration-700"
        style={{ borderColor: `${color}a6`, boxShadow: `0 0 22px ${color}66, inset 0 0 20px ${color}4d` }}
        animate={reducedMotion ? { opacity: 0.9 } : { opacity: [0.65, 1, 0.65] }}
        transition={reducedMotion ? { duration: 0 } : { duration: 4, repeat: Infinity, ease: 'easeInOut' }}
      />
      <span
        className="absolute rounded-[50%] border transition-[border-color] duration-700"
        style={{ inset: '17% 14%', borderColor: `${color}55` }}
      />
    </div>
  );
}

/** Where the page cannot draw the platforms: says so (the cards then stand on pedestals of their own). */
function NoPlatforms({ onFail }: { onFail: () => void }) {
  useEffect(() => onFail(), [onFail]);
  return null;
}

interface ArrowProps {
  dir: -1 | 1;
  onClick: () => void;
  /** Its centre's distance from the row's middle (CSS px). */
  x: number;
  /** Its centre's height in the row (CSS px). */
  y: number;
  size: number;
}

function Arrow({ dir, onClick, x, y, size }: ArrowProps) {
  const Icon = dir < 0 ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={dir < 0 ? 'Previous project' : 'Next project'}
      className="absolute left-1/2 z-[120] flex items-center justify-center rounded-full border border-[#A78BFA]/45 bg-[#0B0D22]/85 text-[#DDD6FE] shadow-[0_0_18px_rgba(139,92,246,0.35),inset_0_0_12px_rgba(139,92,246,0.18)] transition-[color,border-color,box-shadow,transform] duration-200 hover:border-[#C4B5FD] hover:text-white hover:shadow-[0_0_26px_rgba(139,92,246,0.6),inset_0_0_14px_rgba(139,92,246,0.3)] active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3BA4FF] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0A0F1F] touch-manipulation"
      style={{ width: size, height: size, top: y - size / 2, marginLeft: dir * x - size / 2 }}
    >
      <Icon size={Math.round(size * 0.5)} strokeWidth={2.2} />
    </button>
  );
}

export interface ProjectCarouselHandle {
  /** Moves focus to the middle card (after its project's details close). */
  focusCentre: () => void;
}

interface ProjectCarouselProps {
  projects: Project[];
  viewMode: ViewMode;
  /** The project in the middle. */
  index: number;
  onIndexChange: (index: number) => void;
  /** The middle card was chosen: show its project's details. */
  onOpen: (index: number) => void;
  reducedMotion: boolean;
  /** Drawn behind the cards, across the row: its scenery. `--ground` is where the cards meet the ground (px from the row's top), `--s` the middle card's scale. */
  backdrop?: ReactNode;
}

/**
 * The projects as a ring of cards: one in the middle, lit, its neighbours smaller to either side.
 * Drag or swipe it, scroll it sideways, use the arrows, the dots or the arrow keys; choose a
 * neighbour to bring it to the middle, and the middle card to open its project. A device on the
 * middle card can be chosen too: it flies to the viewer, its screen live (DeviceFocus); the row
 * holds still until it is back.
 */
export const ProjectCarousel = forwardRef<ProjectCarouselHandle, ProjectCarouselProps>(function ProjectCarousel(
  { projects, viewMode, index, onIndexChange, onOpen, reducedMotion, backdrop },
  ref
) {
  const count = projects.length;
  const viewport = useViewportWidth();
  const layout = layoutFor(viewport, CARD.width);
  const step = stepPx(layout, CARD.width);
  const height = CARD_HEIGHT * layout.scale;
  /** Where the cards' platforms stand, the ground line (px from the row's top). */
  const ground = CARD.stand * layout.scale;
  const band = bandAbout(layout.scale);

  // The platforms: their canvas loads as the row nears the screen and stays; it draws while the row
  // is on screen. Until it has drawn they are not shown; where it cannot draw, the cards stand on
  // pedestals of their own.
  const row = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [seen, setSeen] = useState(false);
  const [platform, setPlatform] = useState<'loading' | 'live' | 'css'>('loading');
  const onPlatformsReady = useCallback(() => setPlatform((p) => (p === 'css' ? p : 'live')), []);
  const onPlatformsFail = useCallback(() => setPlatform('css'), []);
  useEffect(() => {
    const el = row.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const nearing = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setNear(true);
        nearing.disconnect();
      },
      { rootMargin: '1200px 0px' }
    );
    const onScreen = new IntersectionObserver(([entry]) => setSeen(entry.isIntersecting), { rootMargin: '80px 0px' });
    nearing.observe(el);
    onScreen.observe(el);
    return () => {
      nearing.disconnect();
      onScreen.disconnect();
    };
  }, []);

  // A device brought before the viewer: the row holds still meanwhile. Its 3D stage loads once the
  // row has been seen, when the page is idle, so the first device chosen flies at once.
  const focus = useFocusController({ projects, index, reducedMotion, flat: platform === 'css' });
  const locked = useRef(false);
  useEffect(() => {
    locked.current = focus.away;
  }, [focus.away]);
  const { warm } = focus;
  useEffect(() => {
    if (!seen || platform === 'css') return;
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(() => warm(), { timeout: 3000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(warm, 1200);
    return () => window.clearTimeout(id);
  }, [seen, platform, warm]);

  // The row's place on the ring: whole on a card, between two as it moves, counting on round the ring.
  const at = useMotionValue(index);
  const target = useRef(index);
  const glide = useRef<ReturnType<typeof animate> | null>(null);

  const goTo = useCallback(
    (to: number) => {
      if (locked.current) return;
      target.current = to;
      glide.current?.stop();
      if (reducedMotion) at.set(to);
      else glide.current = animate(at, to, GLIDE);
      onIndexChange(wrap(to, count));
    },
    [at, count, onIndexChange, reducedMotion]
  );
  /** To project `i`, the short way round. */
  const goToIndex = useCallback((i: number) => goTo(target.current + ringOffset(i, target.current, count)), [goTo, count]);

  // Follow the project shown when it changes from outside (the details' previous and next).
  useEffect(() => {
    if (wrap(target.current, count) !== index) goToIndex(index);
  }, [index, count, goToIndex]);

  useEffect(() => () => glide.current?.stop(), []);

  // Roving focus: only the middle card and the current dot are in the tab order. When the arrow keys
  // move the row, focus follows to the new middle card, or the new dot.
  const cards = useRef<(HTMLButtonElement | null)[]>([]);
  const dots = useRef<(HTMLButtonElement | null)[]>([]);
  const refocus = useRef<'card' | 'dot' | null>(null);
  useEffect(() => {
    const kind = refocus.current;
    refocus.current = null;
    if (kind === 'card') cards.current[index]?.focus({ preventScroll: true });
    if (kind === 'dot') dots.current[index]?.focus({ preventScroll: true });
  }, [index]);

  useImperativeHandle(ref, () => ({ focusCentre: () => cards.current[index]?.focus({ preventScroll: true }) }), [index]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const from = target.current;
    let to: number;
    if (e.key === 'ArrowLeft') to = from - 1;
    else if (e.key === 'ArrowRight') to = from + 1;
    else if (e.key === 'Home') to = from + ringOffset(0, from, count);
    else if (e.key === 'End') to = from + ringOffset(count - 1, from, count);
    else return;
    e.preventDefault();
    const kind = (e.target as HTMLElement).dataset.carousel;
    if (to !== from) refocus.current = kind === 'card' || kind === 'dot' ? kind : null;
    goTo(to);
  };

  // Dragging: the row follows the pointer, and on letting go glides on to the nearest card (or the
  // next one, for a flick). Vertical moves are left to the page (touch-action: pan-y).
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; base: number; on: boolean; trail: { t: number; x: number }[] } | null>(null);
  const dragged = useRef(false);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (locked.current) return;
    dragged.current = false;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, base: at.get(), on: false, trail: [] };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    if (!d.on) {
      const dx = Math.abs(e.clientX - d.x);
      const dy = Math.abs(e.clientY - d.y);
      if (dy > DRAG_START && dy > dx) {
        drag.current = null;
        return;
      }
      if (dx < DRAG_START || dx < dy) return;
      d.on = true;
      glide.current?.stop();
      d.base = at.get();
      stage.current?.setPointerCapture(e.pointerId);
    }
    at.set(d.base - (e.clientX - d.x) / step);
    d.trail.push({ t: e.timeStamp, x: e.clientX });
    while (d.trail.length > 2 && e.timeStamp - d.trail[0].t > 100) d.trail.shift();
  };
  const endDrag = (e: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    if (!d.on) return;
    dragged.current = true;
    const first = d.trail[0];
    const last = d.trail[d.trail.length - 1];
    const recent = last && e.timeStamp - last.t < 80;
    const velocity = !cancelled && recent && first && last.t > first.t ? (last.x - first.x) / (last.t - first.t) : 0;
    // A cancelled pointer may not say where it was (some browsers give 0): go by its last move.
    const x = cancelled ? (last?.x ?? d.x) : e.clientX;
    goTo(Math.round(d.base) + releaseSteps(x - d.x, velocity, step, layout.reach));
  };

  // A horizontal wheel or trackpad swipe moves the row one card a swipe.
  const wheelStep = useRef(goTo);
  useEffect(() => {
    wheelStep.current = goTo;
  }, [goTo]);
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    let sum = 0;
    let last = 0;
    let spent = false;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) || locked.current) return;
      e.preventDefault();
      if (e.timeStamp - last > WHEEL_QUIET) {
        sum = 0;
        spent = false;
      }
      last = e.timeStamp;
      if (spent) return;
      sum += e.deltaX;
      if (Math.abs(sum) >= WHEEL_STEP) {
        wheelStep.current(target.current + Math.sign(sum));
        spent = true;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // The arrows sit just past the outermost cards shown, kept on screen.
  const arrowSize = viewport < 640 ? 40 : 48;
  const outer = slotFor(layout.reach, layout, CARD.width);
  const arrowX = Math.min(outer.x + (CARD.width * outer.scale) / 2 + 12 + arrowSize / 2, viewport / 2 - arrowSize / 2 - 6);
  const arrowY = (CARD.frameHeight * layout.scale) / 2;
  const project = projects[index];

  return (
    <FocusProvider value={focus}>
      <div role="region" aria-roledescription="carousel" aria-label="Projects" onKeyDown={onKeyDown}>
        <div ref={row} className="relative" style={{ height, '--ground': `${ground}px`, '--s': layout.scale } as CSSProperties}>
          {backdrop}
          {/* In the tab order: the previous arrow, the middle card, the next arrow, then the dots */}
          <Arrow dir={-1} onClick={() => goTo(target.current - 1)} x={arrowX} y={arrowY} size={arrowSize} />
          <div
            ref={stage}
            className="absolute inset-0 z-10 cursor-grab touch-pan-y select-none active:cursor-grabbing"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={(e) => endDrag(e, false)}
            onPointerCancel={(e) => endDrag(e, true)}
            onClickCapture={(e) => {
              // The click that ends a drag chooses nothing.
              if (dragged.current) {
                e.stopPropagation();
                e.preventDefault();
                dragged.current = false;
              }
            }}
          >
            <GroundRing color={project.glowColor} scale={layout.scale} ground={ground} reducedMotion={reducedMotion} />
            {near && platform !== 'css' && (
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute left-1/2 transition-opacity duration-700 ${platform === 'live' ? 'opacity-100' : 'opacity-0'}`}
                style={{ top: ground - band.above, height: band.above + band.below, width: viewport, marginLeft: -viewport / 2 }}
              >
                <ErrorBoundary fallback={<NoPlatforms onFail={onPlatformsFail} />}>
                  <Suspense fallback={null}>
                    <PlatformStage
                      projects={projects}
                      at={at}
                      layout={layout}
                      cardWidth={CARD.width}
                      ground={band.above}
                      moving={!reducedMotion}
                      seen={seen && !focus.away}
                      onReady={onPlatformsReady}
                    />
                  </Suspense>
                </ErrorBoundary>
              </div>
            )}
            {projects.map((p, i) => {
              const offset = ringOffset(i, index, count);
              const active = i === index;
              const away = Math.abs(offset) > layout.reach;
              return (
                <Slide
                  key={p.name}
                  i={i}
                  count={count}
                  at={at}
                  layout={layout}
                  label={`${i + 1} of ${count}: ${p.name}`}
                  away={away}
                >
                  <ProjectCard
                    ref={(el) => {
                      cards.current[i] = el;
                    }}
                    project={p}
                    viewMode={viewMode}
                    active={active}
                    place={i}
                    focusable={active}
                    floating={!reducedMotion && seen && !away && !focus.away}
                    phase={phaseOf(i)}
                    platform={platform}
                    onSelect={() => (active ? onOpen(i) : goToIndex(i))}
                  />
                </Slide>
              );
            })}
          </div>
          <Arrow dir={1} onClick={() => goTo(target.current + 1)} x={arrowX} y={arrowY} size={arrowSize} />
        </div>

        <div className="relative z-10 mt-5 flex justify-center sm:mt-7">
          {projects.map((p, i) => {
            const active = i === index;
            return (
              <button
                key={p.name}
                ref={(el) => {
                  dots.current[i] = el;
                }}
                type="button"
                data-carousel="dot"
                tabIndex={active ? 0 : -1}
                aria-label={`${p.name}, project ${i + 1} of ${count}`}
                aria-current={active || undefined}
                onClick={() => goToIndex(i)}
                className="group flex h-6 w-6 items-center justify-center focus:outline-none touch-manipulation"
              >
                <span
                  className="block rounded-full transition-[width,height,background-color,box-shadow] duration-300 group-hover:bg-[#CBD5E1] group-focus-visible:ring-2 group-focus-visible:ring-[#3BA4FF] group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-[#0A0F1F]"
                  style={
                    active
                      ? { width: 10, height: 10, background: p.glowColor, boxShadow: `0 0 0 3px ${p.glowColor}33, 0 0 12px ${p.glowColor}` }
                      : { width: 7, height: 7, background: 'rgba(148, 163, 184, 0.38)' }
                  }
                />
              </button>
            );
          })}
        </div>
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          Project {index + 1} of {count}: {project.name}
        </div>
        <DeviceFocusOverlay focus={focus} />
        <HoverHint focus={focus} />
      </div>
    </FocusProvider>
  );
});
