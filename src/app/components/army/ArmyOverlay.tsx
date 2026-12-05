import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ChevronLeft, ChevronRight, Pointer, ScrollText, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type RefObject } from 'react';
import { allSoldiers } from '@/data/shadowArmy';
import { careerData } from '@/data/career';
import type { SystemProfileId } from '@/data/systemProfiles';
import type { ShadowSoldier } from '@/types';
import type { SceneApi } from '../dragon/DragonScene';
import { Corners, Scanline } from '../SystemPanel';
import type { ArmyDom, RowLabel } from './armyDom';
import { carouselRelease, carouselStart, carouselStepPx } from './carousel';
import { SYMBOL_ICONS } from './symbolIcons';
import type { ActiveSummon, SummonSlot, SummonSpec } from './summons';

/**
 * The army on the page, once it has risen: the scene is the way to the skills. The pointer over a
 * summon (the scene says which: ArmyPicker) labels it, one at a time, with a small window of the
 * System hung over its head; a click opens its window, with what the page already says of that skill
 * (its card, the projects, the career's own lines) and nothing more. A touch labels a summon first and
 * opens it on a second touch. The keyboard has a target over each summon (kept there by the scene).
 *
 * On phones the army is a carousel behind the character (carousel.ts): the summon in front and its
 * neighbours are labelled; a swipe, the arrows or the dots bring another to the front; a tap on the
 * one in front (or its label) opens its window, a tap on a neighbour brings it to the front, and an
 * open window follows the row. A hint says to swipe until the row is first moved.
 */

/** A summon's label stays this long after the pointer leaves it (no flicker across a gap in it). */
const LABEL_GRACE_MS = 140;
/** A touch that moves further than this (CSS px) is a swipe, not a tap. */
const SWIPE_PX = 10;

export interface ArmyOverlayProps {
  section: RefObject<HTMLElement>;
  sceneApi: MutableRefObject<SceneApi | null>;
  dom: MutableRefObject<ArmyDom>;
  summons: readonly ActiveSummon[];
  /** The whole army has risen: it can be picked. */
  ready: boolean;
  /** A window of the page's own is open over everything: nothing is picked. */
  paused: boolean;
  /** Phones: the army is a carousel behind him. */
  mobile: boolean;
  /** Phones: called once, the first time the visitor moves the row (its hint has done its work). */
  onExplore?: () => void;
  /** Opens one of the System's status windows (Igris's), and a card's full window (the Skills section's). */
  onStatus: (id: SystemProfileId) => void;
  onDossier: (soldier: ShadowSoldier) => void;
}

interface Entry {
  spec: SummonSpec;
  soldier: ShadowSoldier;
  placeholder: boolean;
}

export function ArmyOverlay({ section, sceneApi, dom, summons, ready, paused, mobile, onExplore, onStatus, onDossier }: ArmyOverlayProps) {
  const reduced = Boolean(useReducedMotion());
  const entries = useMemo<Entry[]>(
    () =>
      summons.flatMap(({ spec, placeholder }) => {
        const soldier = allSoldiers.find((s) => s.id === spec.soldierId);
        return soldier ? [{ spec, soldier, placeholder }] : [];
      }),
    [summons]
  );
  const bySlot = useCallback((slot: SummonSlot | null) => entries.find((e) => e.spec.slot === slot) ?? null, [entries]);

  // The summon under the pointer (or labelled by a first touch), the one the keyboard is on, and the one whose window is open.
  const [hover, setHover] = useState<SummonSlot | null>(null);
  const [keyFocus, setKeyFocus] = useState<SummonSlot | null>(null);
  const [selected, setSelected] = useState<SummonSlot | null>(null);
  const [touch, setTouch] = useState(false);
  const openedByKey = useRef(false);
  const live = ready && !paused;
  const labelled = live ? (hover ?? keyFocus) : null;
  // Phones label every summon near the front instead (the row's labels).
  const showLabel = !mobile && labelled !== null && labelled !== selected;
  // The label keeps its last summon while it fades out.
  const [labelSlot, setLabelSlot] = useState<SummonSlot | null>(null);
  if (labelled !== null && labelled !== labelSlot) setLabelSlot(labelled);
  const label = bySlot(labelSlot);
  const open = bySlot(selected);

  // Phones: the row. The summon in front (its index in the army), Igris to start with, and whether the visitor has moved it yet.
  const [front, setFront] = useState(() =>
    carouselStart(
      entries.length,
      entries.findIndex((e) => e.spec.body.kind === 'igris')
    )
  );
  const [explored, setExplored] = useState(false);
  const onExploreRef = useRef(onExplore);
  onExploreRef.current = onExplore;
  const frontSlot = entries[front]?.spec.slot ?? null;

  // What the handlers below need of this render.
  const state = useRef({
    hover,
    selected,
    touch: false,
    swiped: false,
    front,
    explored: false,
    moveTo: (() => {}) as (index: number, byVisitor?: boolean) => void,
  });
  state.current.hover = hover;
  state.current.selected = selected;
  state.current.front = front;

  /** Brings summon `index` of the army to the front of the row (an open window follows it). */
  const moveTo = useCallback(
    (index: number, byVisitor = true) => {
      const next = Math.min(Math.max(index, 0), Math.max(0, entries.length - 1));
      sceneApi.current?.setCarousel(next, 0);
      setFront(next);
      if (state.current.selected !== null && entries[next]) setSelected(entries[next].spec.slot);
      if (byVisitor && !state.current.explored) {
        state.current.explored = true;
        setExplored(true);
        onExploreRef.current?.();
      }
    },
    [entries, sceneApi]
  );
  state.current.moveTo = moveTo;

  // The scene lights the labelled summon (on phones, the one in front) and the open one, and keeps the row where the page has it.
  useEffect(() => {
    const focus = mobile ? (live ? frontSlot : null) : labelled;
    sceneApi.current?.setArmyFocus(focus ?? 0, live ? (selected ?? 0) : 0);
  }, [mobile, frontSlot, labelled, selected, live, sceneApi]);
  useEffect(() => {
    if (mobile) sceneApi.current?.setCarousel(front, 0);
  }, [mobile, front, sceneApi]);

  // What the pointer does over the hero.
  useEffect(() => {
    const el = section.current;
    if (!el || !live) return;
    let raf = 0;
    let scheduled = false;
    let leave = 0;
    let pending: { x: number; y: number; ui: boolean } | null = null;
    const pick = (x: number, y: number) => sceneApi.current?.pickSummon(x, y) ?? null;
    const isUi = (t: EventTarget | null) => t instanceof Element && t.closest('[data-army-ui], [role="dialog"]') !== null;
    const flush = () => {
      scheduled = false;
      if (!pending) return;
      const slot = pending.ui ? null : pick(pending.x, pending.y);
      pending = null;
      el.style.cursor = slot !== null ? 'pointer' : '';
      if (slot !== null) {
        window.clearTimeout(leave);
        leave = 0;
        setHover(slot);
      } else if (state.current.hover !== null && !leave) {
        leave = window.setTimeout(() => {
          leave = 0;
          setHover(null);
        }, LABEL_GRACE_MS);
      }
    };
    const onDown = (e: PointerEvent) => {
      state.current.touch = e.pointerType === 'touch';
      setTouch(state.current.touch);
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      pending = { x: e.clientX, y: e.clientY, ui: isUi(e.target) };
      if (!scheduled) {
        scheduled = true;
        raf = requestAnimationFrame(flush);
      }
    };
    const onLeave = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      pending = null;
      el.style.cursor = '';
      setHover(null);
    };
    const onClick = (e: MouseEvent) => {
      if (isUi(e.target) || state.current.swiped) return;
      const slot = pick(e.clientX, e.clientY);
      const byTouch = state.current.touch;
      if (slot === null) {
        // A click on nothing puts the label and the window away.
        if (byTouch) setHover(null);
        if (state.current.selected !== null) setSelected(null);
        return;
      }
      // Phones: the one in front opens; a neighbour comes to the front.
      if (mobile) {
        const index = entries.findIndex((x) => x.spec.slot === slot);
        if (index === state.current.front) {
          openedByKey.current = false;
          setSelected(slot);
        } else state.current.moveTo(index);
        return;
      }
      // A first touch labels it; a second (or the label) opens it.
      if (byTouch && state.current.hover !== slot && state.current.selected !== slot) {
        setHover(slot);
        return;
      }
      openedByKey.current = false;
      if (byTouch) setHover(null);
      setSelected(slot);
    };
    el.addEventListener('pointerdown', onDown, { passive: true });
    el.addEventListener('pointermove', onMove, { passive: true });
    el.addEventListener('pointerleave', onLeave);
    el.addEventListener('click', onClick);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(leave);
      el.style.cursor = '';
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerleave', onLeave);
      el.removeEventListener('click', onClick);
    };
  }, [live, mobile, entries, section, sceneApi]);

  // Phones: a sideways swipe drags the row under the finger, and lets it settle on the summon it was
  // dragged to (or flicked toward); the page still scrolls with an upward one. A swipe is not a tap.
  useEffect(() => {
    const el = section.current;
    if (!el || !mobile || !live) return;
    const before = el.style.touchAction;
    el.style.touchAction = 'pan-y';
    let start: number | null = null;
    let samples: { x: number; t: number }[] = [];
    const onDown = (e: PointerEvent) => {
      // Any new press is a tap until a finger moves far enough.
      state.current.swiped = false;
      if (e.pointerType !== 'touch') return;
      start = e.clientX;
      samples = [{ x: e.clientX, t: performance.now() }];
    };
    const onMove = (e: PointerEvent) => {
      if (start === null || e.pointerType !== 'touch') return;
      const drag = e.clientX - start;
      if (Math.abs(drag) > SWIPE_PX) state.current.swiped = true;
      const now = performance.now();
      samples.push({ x: e.clientX, t: now });
      // The last tenth of a second says how fast it is going.
      while (samples.length > 2 && now - samples[0].t > 100) samples.shift();
      if (state.current.swiped) sceneApi.current?.setCarousel(state.current.front, drag);
    };
    const onUp = (e: PointerEvent) => {
      if (start === null || e.pointerType !== 'touch') return;
      const drag = e.clientX - start;
      start = null;
      if (!state.current.swiped) return;
      const first = samples[0];
      const velocity = first ? (e.clientX - first.x) / Math.max(16, performance.now() - first.t) : 0;
      const step = carouselStepPx(el.clientWidth || window.innerWidth);
      state.current.moveTo(carouselRelease(state.current.front, drag, velocity, step, entries.length));
    };
    const onCancel = () => {
      if (start === null) return;
      start = null;
      sceneApi.current?.setCarousel(state.current.front, 0);
    };
    el.addEventListener('pointerdown', onDown, { passive: true });
    el.addEventListener('pointermove', onMove, { passive: true });
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onCancel);
    return () => {
      el.style.touchAction = before;
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onCancel);
    };
  }, [mobile, live, entries.length, section, sceneApi]);

  // Covered by another window: the label goes.
  useEffect(() => {
    if (!live) setHover(null);
  }, [live]);

  const close = useCallback(() => {
    const slot = selected;
    setSelected(null);
    // Back to the summon's target when the window was opened from it.
    if (openedByKey.current && slot !== null) dom.current.targets.get(slot)?.focus();
    openedByKey.current = false;
  }, [selected, dom]);

  useEffect(() => {
    if (selected === null || paused) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, paused, close]);

  // The label's size, for the scene to keep it on the screen without measuring it each frame.
  const labelRef = useRef<HTMLDivElement>(null);
  const labelBody = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = labelRef.current;
    const body = labelBody.current;
    const armyDom = dom.current;
    armyDom.label = el;
    if (!el || !body) return;
    const ro = new ResizeObserver(() => {
      armyDom.labelSize.width = body.offsetWidth;
      armyDom.labelSize.height = body.offsetHeight;
    });
    ro.observe(body);
    return () => {
      ro.disconnect();
      armyDom.label = null;
    };
  }, [dom]);

  const LabelIcon = label ? SYMBOL_ICONS[label.spec.symbol] : null;
  const showRow = mobile && live;
  const tapRow = (index: number) => {
    if (state.current.swiped || !entries[index]) return;
    if (index !== front) return moveTo(index);
    openedByKey.current = false;
    setSelected(entries[index].spec.slot);
  };

  return (
    <>
      {/* The label: the scene keeps it over the labelled summon's head (its transform). */}
      <div ref={labelRef} data-army-ui className="absolute left-0 top-0 z-30 pointer-events-none" style={{ willChange: 'transform' }} aria-hidden={!showLabel}>
        <div ref={labelBody} className="absolute left-0 bottom-0 -translate-x-1/2 flex flex-col items-center">
          <div
            className={`flex items-center gap-2.5 pl-2 pr-3.5 py-1.5 rounded-lg border border-[#00E0FF]/55 bg-[#07101f]/75 backdrop-blur-md shadow-[0_0_22px_rgba(0,224,255,0.28),inset_0_0_12px_rgba(0,224,255,0.08)] whitespace-nowrap ${
              showLabel && touch ? 'pointer-events-auto cursor-pointer' : ''
            }`}
            style={{
              transform: `translateX(var(--label-shift, 0px)) translateY(${showLabel || reduced ? 0 : 8}px)`,
              opacity: showLabel ? 1 : 0,
              transition: reduced ? 'opacity 120ms linear' : 'opacity 180ms ease-out, transform 220ms ease-out',
            }}
            onClick={() => {
              if (!showLabel || labelSlot === null) return;
              openedByKey.current = false;
              setHover(null);
              setSelected(labelSlot);
            }}
          >
            {LabelIcon && label && (
              <span
                className="grid place-items-center w-7 h-7 rounded-md border"
                style={{ borderColor: `${label.spec.aura}99`, background: `${label.spec.aura}22`, color: label.spec.aura }}
              >
                <LabelIcon className="w-4 h-4" strokeWidth={1.75} />
              </span>
            )}
            {label && (
              <span className="flex flex-col leading-tight">
                <span className="text-[13px] font-semibold tracking-wide text-[#F5F7FA]">
                  {label.soldier.name}
                  {label.soldier.draft && <span className="ml-1.5 text-[10px] font-medium uppercase tracking-[0.15em] text-[#9BA6B2]">Draft</span>}
                </span>
                <span className="text-[11px] text-[#7fdcff]">{touch ? 'Tap again for details' : label.placeholder ? 'Model to come' : label.soldier.title}</span>
              </span>
            )}
          </div>
          {/* The thread down to its head. */}
          <span
            className="block w-px h-7 bg-gradient-to-b from-[#00E0FF]/80 to-[#00E0FF]/0"
            style={{ opacity: showLabel ? 1 : 0, transition: 'opacity 180ms ease-out' }}
          />
          <span
            className="block w-1.5 h-1.5 -mt-0.5 rounded-full bg-[#00E0FF] shadow-[0_0_8px_#00E0FF]"
            style={{ opacity: showLabel ? 0.9 : 0, transition: 'opacity 180ms ease-out' }}
          />
        </div>
      </div>

      {/* Phones: a label for each summon, which the scene shows for the one in front and its neighbours. */}
      {mobile && entries.map((entry, i) => <RowLabelView key={entry.spec.slot} entry={entry} dom={dom} onTap={() => tapRow(i)} />)}

      {/* A target over each summon, for the keyboard (the pointer goes by the scene's own pick). */}
      {entries.map(({ spec, soldier }, i) => (
        <button
          key={spec.slot}
          ref={(el) => {
            if (el) dom.current.targets.set(spec.slot, el);
            else dom.current.targets.delete(spec.slot);
          }}
          type="button"
          data-army-ui
          tabIndex={ready ? 0 : -1}
          aria-label={`${soldier.name}${soldier.draft ? ' (draft)' : ''}: open its window`}
          className="absolute z-20 rounded-2xl pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E0FF]/70"
          style={{ left: 0, top: 0, width: 0, height: 0, visibility: 'hidden' }}
          onFocus={() => {
            setKeyFocus(spec.slot);
            // Phones: the row brings it to the front, where it can be seen.
            if (mobile && i !== state.current.front) moveTo(i, false);
          }}
          onBlur={() => setKeyFocus((k) => (k === spec.slot ? null : k))}
          onClick={() => {
            openedByKey.current = true;
            setSelected(spec.slot);
          }}
        />
      ))}

      <AnimatePresence>
        {open && live && <SummonWindow key={open.spec.slot} entry={open} reduced={reduced} onClose={close} onStatus={onStatus} onDossier={onDossier} />}
      </AnimatePresence>

      {/* Phones: the arrows either side of the row, its dots, and until it is first moved, how to move it. */}
      <AnimatePresence>
        {showRow && front > 0 && (
          <RowArrow key="previous" side="left" label={`Previous skill: ${entries[front - 1].soldier.name}`} onClick={() => moveTo(front - 1)} />
        )}
        {showRow && front < entries.length - 1 && (
          <RowArrow key="next" side="right" label={`Next skill: ${entries[front + 1].soldier.name}`} onClick={() => moveTo(front + 1)} />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {showRow && (
          <motion.div
            key="dots"
            data-army-ui
            role="group"
            aria-label="The shadow army"
            className="absolute z-30 bottom-16 left-1/2 -translate-x-1/2 flex items-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { delay: 0.3, duration: 0.4 } }}
            exit={{ opacity: 0, transition: { duration: 0.2 } }}
          >
            {entries.map((entry, i) => (
              <button
                key={entry.spec.slot}
                type="button"
                aria-label={`${entry.soldier.name}${entry.soldier.draft ? ' (draft)' : ''}`}
                aria-current={i === front ? 'true' : undefined}
                className="grid place-items-center w-6 h-6 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E0FF]/70"
                onClick={() => moveTo(i)}
              >
                <span
                  className={`block rounded-full border transition-all duration-300 ${
                    i === front ? 'w-2.5 h-2.5 bg-[#e8f8ff] border-[#00E0FF] shadow-[0_0_10px_rgba(0,224,255,0.9)]' : 'w-2 h-2 bg-transparent border-[#9fe8ff]/65'
                  }`}
                />
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {showRow && !explored && selected === null && (
          <motion.div
            key="swipe-hint"
            aria-hidden
            className="absolute z-30 bottom-5 left-1/2 -translate-x-1/2 flex items-center gap-2 px-3.5 py-1.5 rounded-full text-[13px] tracking-wide text-[#e8f8ff] bg-[#07101f]/45 backdrop-blur-sm pointer-events-none whitespace-nowrap [text-shadow:0_0_12px_rgba(0,224,255,0.45)]"
            initial={{ opacity: 0, y: reduced ? 0 : 6 }}
            animate={{ opacity: 1, y: 0, transition: { delay: 0.6, duration: 0.4 } }}
            exit={{ opacity: 0, transition: { duration: 0.25 } }}
          >
            <motion.span
              className="grid place-items-center"
              animate={reduced ? undefined : { x: [0, -7, 7, 0] }}
              transition={{ duration: 1.8, repeat: Infinity, repeatDelay: 1, ease: 'easeInOut' }}
            >
              <Pointer className="w-4 h-4" />
            </motion.span>
            Swipe to explore skills
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

/** Phones: one summon's label in the row. The scene places it (ArmyDom.row); the page keeps its size there. */
function RowLabelView({ entry, dom, onTap }: { entry: Entry; dom: MutableRefObject<ArmyDom>; onTap: () => void }) {
  const outer = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLButtonElement>(null);
  const slot = entry.spec.slot;
  useEffect(() => {
    const el = outer.current;
    const b = box.current;
    if (!el || !b) return;
    const armyDom = dom.current;
    const label: RowLabel = { el, width: b.offsetWidth, height: b.offsetHeight };
    armyDom.row.set(slot, label);
    const ro = new ResizeObserver(() => {
      label.width = b.offsetWidth;
      label.height = b.offsetHeight;
    });
    ro.observe(b);
    return () => {
      ro.disconnect();
      if (armyDom.row.get(slot) === label) armyDom.row.delete(slot);
    };
  }, [dom, slot]);
  const { spec, soldier } = entry;
  const Icon = SYMBOL_ICONS[spec.symbol];
  return (
    <div ref={outer} data-army-ui className="absolute left-0 top-0 z-30" style={{ visibility: 'hidden', opacity: 0, willChange: 'transform, opacity' }}>
      <div
        className="absolute left-0 bottom-0 -translate-x-1/2 flex flex-col items-center"
        style={{ transform: 'scale(var(--label-scale, 1))', transformOrigin: '50% 100%' }}
      >
        <button
          ref={box}
          type="button"
          tabIndex={-1}
          aria-hidden
          className="flex items-center gap-2.5 pl-2 pr-3.5 py-1.5 rounded-xl border border-[#00E0FF]/55 bg-[#07101f]/75 backdrop-blur-md shadow-[0_0_22px_rgba(0,224,255,0.28),inset_0_0_12px_rgba(0,224,255,0.08)] whitespace-nowrap text-left"
          style={{ transform: 'translateX(calc(var(--label-shift, 0px) / var(--label-scale, 1)))' }}
          onClick={onTap}
        >
          <span className="grid place-items-center w-7 h-7 rounded-md border" style={{ borderColor: `${spec.aura}99`, background: `${spec.aura}22`, color: spec.aura }}>
            <Icon className="w-4 h-4" strokeWidth={1.75} />
          </span>
          {/* Beside the front, without its line of what a tap does, its name in the middle of the box. */}
          <span className="flex flex-col leading-tight" style={{ transform: 'translateY(calc((1 - var(--label-front, 0)) * 7px))' }}>
            <span className="text-[13px] font-semibold tracking-wide text-[#F5F7FA]">
              {soldier.name}
              {soldier.draft && <span className="ml-1.5 text-[10px] font-medium uppercase tracking-[0.15em] text-[#9BA6B2]">Draft</span>}
            </span>
            <span className="text-[11px] text-[#7fdcff]" style={{ opacity: 'var(--label-front, 0)' }}>
              Tap for details
            </span>
          </span>
        </button>
        {/* The thread down to its head (the scene sets its length). */}
        <span className="block w-px bg-gradient-to-b from-[#00E0FF]/80 to-[#00E0FF]/10" style={{ height: 'var(--label-thread, 24px)' }} />
        <span className="block w-1.5 h-1.5 -mt-0.5 rounded-full bg-[#00E0FF] shadow-[0_0_8px_#00E0FF] opacity-90" />
      </div>
    </div>
  );
}

/** Phones: an arrow at the screen's edge that steps the row (on a dark disc: it is over the summons, bright or dark). */
function RowArrow({ side, label, onClick }: { side: 'left' | 'right'; label: string; onClick: () => void }) {
  const Chevron = side === 'left' ? ChevronLeft : ChevronRight;
  return (
    <motion.button
      type="button"
      data-army-ui
      aria-label={label}
      className={`absolute z-30 top-[64%] -translate-y-1/2 ${side === 'left' ? 'left-1.5' : 'right-1.5'} grid place-items-center w-11 h-11 rounded-full border border-[#00E0FF]/35 bg-[#07101f]/55 backdrop-blur-sm text-[#e8f8ff] shadow-[0_0_16px_rgba(0,224,255,0.3)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E0FF]/70`}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { delay: 0.3, duration: 0.4 } }}
      exit={{ opacity: 0, transition: { duration: 0.2 } }}
      onClick={onClick}
    >
      <Chevron className="w-6 h-6 [filter:drop-shadow(0_0_5px_rgba(0,224,255,0.8))]" strokeWidth={1.75} />
    </motion.button>
  );
}

/** What the window lists: the card's own technologies (its skills, or its tooling where it has none). */
export function summonTechnologies(soldier: ShadowSoldier): string[] {
  const names = soldier.skills.length ? soldier.skills.map((s) => s.name) : soldier.tooling.flatMap((t) => t.tools);
  return [...new Set(names)];
}

/** A career line's role, as the career section names it. */
export function roleOf(id: string): string {
  const role = careerData.find((r) => r.id === id);
  if (!role) return id;
  return [role.title, role.company, role.period].filter(Boolean).join(' · ');
}

interface SummonWindowProps {
  entry: Entry;
  reduced: boolean;
  onClose: () => void;
  onStatus: (id: SystemProfileId) => void;
  onDossier: (soldier: ShadowSoldier) => void;
}

/** A summon's window: compact, in the System's look, over the sky above the army. */
export function SummonWindow({ entry, reduced, onClose, onStatus, onDossier }: SummonWindowProps) {
  const { spec, soldier, placeholder } = entry;
  const Icon = SYMBOL_ICONS[spec.symbol];
  const technologies = summonTechnologies(soldier);
  const titleId = `army-window-${spec.slot}`;
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
  }, []);
  const description = soldier.subtitle || soldier.description;

  return (
    <motion.div
      data-army-ui
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      className="absolute z-30 inset-x-3 top-[5.25rem] max-h-[50%] md:inset-x-auto md:left-8 lg:left-16 md:top-24 md:w-[400px] lg:w-[540px] md:max-h-[46%] overflow-y-auto custom-scrollbar rounded-2xl border border-[#00E0FF]/40 bg-gradient-to-b from-[#0a1222]/88 to-[#05080f]/88 backdrop-blur-md shadow-[0_0_40px_rgba(0,224,255,0.16)] text-[#F5F7FA]"
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.985 }}
      animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.985 }}
      transition={{ duration: reduced ? 0.12 : 0.26, ease: 'easeOut' }}
    >
      <Corners />
      <Scanline reduced={reduced} />
      <div className="flex items-center justify-between px-4 pt-3 pb-2 border-b border-[#00E0FF]/20">
        <div className="flex items-baseline gap-2">
          <span className="text-xs font-bold tracking-[0.3em] text-[#00E0FF]">SYSTEM</span>
          <span className="text-[10px] tracking-[0.25em] text-[#00E0FF]/60">SHADOW SOLDIER</span>
        </div>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label="Close the window"
          className="p-1.5 rounded-lg text-[#9BA6B2] hover:text-[#F5F7FA] hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E0FF]/70 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="px-4 pt-3 pb-4 lg:grid lg:grid-cols-[1fr_1fr] lg:gap-x-6">
        <div>
          <div className="flex items-center gap-3">
            <span
              className="grid place-items-center w-10 h-10 shrink-0 rounded-xl border"
              style={{ borderColor: `${spec.aura}aa`, background: `${spec.aura}1f`, color: spec.aura, boxShadow: `0 0 16px ${spec.aura}40` }}
            >
              <Icon className="w-5 h-5" strokeWidth={1.75} />
            </span>
            <div className="min-w-0">
              <h3 id={titleId} className="text-base font-bold tracking-wide leading-tight">
                {soldier.name}
              </h3>
              <p className="text-[13px] text-[#3BA4FF] leading-snug">{soldier.title}</p>
            </div>
            {soldier.draft && (
              <span className="ml-auto self-start text-[10px] uppercase tracking-[0.15em] text-[#9BA6B2] border border-[#9BA6B2]/40 rounded px-1.5 py-0.5">
                Draft
              </span>
            )}
          </div>
          <p className="mt-3 text-[13px] leading-relaxed text-[#b8c2cc]">{description}</p>
          {soldier.draft && (
            <p className="mt-2 text-[12px] leading-relaxed text-[#9BA6B2]">
              This card is still being written: it shows only what the page already says.
              {placeholder && ' Its figure is a stand-in until its model is made.'}
            </p>
          )}
          {technologies.length > 0 && (
            <Section title="Technologies">
              <ul className="flex flex-wrap gap-1.5">
                {technologies.map((t) => (
                  <li key={t} className="px-2 py-0.5 rounded-md text-[12px] text-[#dbe6f0] bg-[#0F1A33]/80 border border-[#3BA4FF]/25">
                    {t}
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
        <div>
          {spec.projects.length > 0 && (
            <Section title="Projects">
              <ul className="flex flex-wrap gap-1.5">
                {spec.projects.map((p) => (
                  <li key={p}>
                    <a
                      href="#projects"
                      className="block px-2 py-0.5 rounded-md text-[12px] text-[#7fdcff] bg-[#00E0FF]/8 border border-[#00E0FF]/30 hover:border-[#00E0FF]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E0FF]/70"
                    >
                      {p}
                    </a>
                  </li>
                ))}
              </ul>
            </Section>
          )}
          {spec.experience.length > 0 && (
            <Section title="Experience">
              <ul className="space-y-2">
                {spec.experience.map((x) => (
                  <li key={x.line} className="text-[12px] leading-snug">
                    <span className="block text-[#dbe6f0]">{x.line}</span>
                    <span className="block text-[11px] text-[#9BA6B2]">{roleOf(x.role)}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
          {(!soldier.draft || spec.body.kind === 'igris') && (
            <div className="mt-4 flex flex-wrap gap-2">
              {!soldier.draft && (
                <button
                  type="button"
                  onClick={() => onDossier(soldier)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] text-[#00E0FF] border border-[#00E0FF]/40 bg-[#00E0FF]/8 hover:bg-[#00E0FF]/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E0FF]/70 transition-colors"
                >
                  <ScrollText className="w-3.5 h-3.5" /> Full card
                </button>
              )}
              {spec.body.kind === 'igris' && (
                <button
                  type="button"
                  onClick={() => onStatus('igris')}
                  className="px-3 py-1.5 rounded-lg text-[12px] text-[#b9a6ff] border border-[#7b5cff]/50 bg-[#7b5cff]/10 hover:bg-[#7b5cff]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7b5cff]/70 transition-colors"
                >
                  Igris&rsquo;s status
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-3">
      <h4 className="mb-1.5 text-[10px] uppercase tracking-[0.25em] text-[#00E0FF]">{title}</h4>
      {children}
    </div>
  );
}
