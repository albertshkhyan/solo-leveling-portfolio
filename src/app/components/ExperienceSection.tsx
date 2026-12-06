import { motion, useReducedMotion } from 'motion/react';
import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { careerData } from '@/data/career';
import { ErrorBoundary } from './ErrorBoundary';
import { pathRoles } from './experience/career';
import { ExperienceSky } from './experience/ExperienceSky';
import type { Box, PathFrame } from './experience/path';
import { createPathStore } from './experience/pathStore';
import { RoleCard } from './experience/RoleCard';
import { RoleDetails } from './experience/RoleDetails';

/** The world round the path, drawn in 3D: loaded as the section nears the screen. */
const ExperienceStage = lazy(() => import('./experience/ExperienceStage'));

/**
 * Each card's centre across the path's column on a wider screen (a share of the column's width), top
 * first: right, left, right..., drifting a little, as in a climb.
 */
const ZIGZAG = [0.7, 0.42, 0.68, 0.4, 0.7, 0.44, 0.68, 0.42];

/** The title's light: white at its head, violet at its foot. */
const TITLE = 'linear-gradient(180deg, #FFFFFF 8%, #E9E4FF 46%, #B9A7FF 100%)';

/** `el`'s layout box in `root` (CSS px), its transforms left out: where it stands, not where it is moving. */
function boxIn(el: HTMLElement, root: HTMLElement): Box {
  let x = 0;
  let y = 0;
  for (let e: HTMLElement | null = el; e && e !== root; e = e.offsetParent as HTMLElement | null) {
    x += e.offsetLeft;
    y += e.offsetTop;
  }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
}

/** Where the page cannot draw in 3D: says so (the cards then stand on their light alone). */
function NoStage({ onFail }: { onFail: () => void }) {
  useEffect(() => onFail(), [onFail]);
  return null;
}

/**
 * The career as a levelling path: each role a card standing on a floating island, the islands
 * climbing in a zigzag from the figure on his rock at the foot (the first role, level 1) to the gate
 * at the top (the latest). The cards are HTML; the islands, the gate, the rock, the figure and the
 * lightning between them are the 3D stage's, drawn behind the cards where the page measures them.
 */
export function ExperienceSection() {
  const roles = useMemo(() => pathRoles(careerData), []);
  const reducedMotion = useReducedMotion() ?? false;
  const [store] = useState(() => createPathStore(roles.length));
  const field = useRef<HTMLElement>(null);
  const header = useRef<HTMLElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const cards = useRef<(HTMLDivElement | null)[]>([]);
  const steps = useRef<(HTMLLIElement | null)[]>([]);
  const [near, setNear] = useState(false);
  const [seen, setSeen] = useState(false);
  const [stage, setStage] = useState<'loading' | 'live' | 'off'>('loading');
  const [shown, setShown] = useState<boolean[]>(() => roles.map(() => false));
  const [open, setOpen] = useState<number | null>(null);
  const onStageReady = useCallback(() => setStage((s) => (s === 'off' ? s : 'live')), []);
  const onStageFail = useCallback(() => setStage('off'), []);
  const close = useCallback(() => setOpen(null), []);

  // What the stage draws round: the section, the path's column, each card and the header's foot,
  // measured again whenever any of them changes size.
  useLayoutEffect(() => {
    const root = field.current;
    const column = list.current;
    const head = header.current;
    if (!root || !column || !head) return;
    const phone = window.matchMedia('(max-width: 767px)');
    const measure = () => {
      const col = boxIn(column, root);
      store.setFrame({
        width: root.offsetWidth,
        height: root.offsetHeight,
        column: { x: col.x, w: col.w },
        cards: roles.map((_, i) => {
          const card = cards.current[i];
          return card ? boxIn(card, root) : { x: 0, y: 0, w: 0, h: 0 };
        }),
        headerBottom: boxIn(head, root).y + head.offsetHeight,
        phone: phone.matches,
      } satisfies PathFrame);
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const el of [root, column, head, ...cards.current]) if (el) observer.observe(el);
    phone.addEventListener('change', measure);
    return () => {
      observer.disconnect();
      phone.removeEventListener('change', measure);
    };
  }, [roles, store]);

  // Each role rises into place as it first comes into view, its island with it.
  useEffect(() => {
    if (reducedMotion || typeof IntersectionObserver === 'undefined') {
      roles.forEach((_, i) => store.reveal(i, -Infinity));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const i = Number((entry.target as HTMLElement).dataset.step);
          store.reveal(i, performance.now());
          setShown((s) => (s[i] ? s : s.map((v, k) => v || k === i)));
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.2 }
    );
    for (const step of steps.current) if (step) observer.observe(step);
    return () => observer.disconnect();
  }, [reducedMotion, roles, store]);

  // The stage loads as the section nears the screen, and draws while it is on screen.
  useEffect(() => {
    const el = field.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const nearing = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setNear(true);
        nearing.disconnect();
      },
      { rootMargin: '1400px 0px' }
    );
    const onScreen = new IntersectionObserver(([entry]) => setSeen(entry.isIntersecting), { rootMargin: '80px 0px' });
    nearing.observe(el);
    onScreen.observe(el);
    return () => {
      nearing.disconnect();
      onScreen.disconnect();
    };
  }, []);

  const everyShown = reducedMotion || typeof IntersectionObserver === 'undefined';

  return (
    <section
      ref={field}
      id="experience"
      aria-labelledby="experience-title"
      className="relative overflow-hidden bg-[#0A0F1F] pb-[400px] pt-24 sm:pt-28 md:pb-[250px]"
    >
      <ExperienceSky moving={!reducedMotion} />

      {near && stage !== 'off' && (
        <ErrorBoundary fallback={<NoStage onFail={onStageFail} />}>
          <Suspense fallback={null}>
            <ExperienceStage store={store} seen={seen && open === null} moving={!reducedMotion} live={stage === 'live'} onReady={onStageReady} />
          </Suspense>
        </ErrorBoundary>
      )}

      {/* The rock at the path's foot sinks into the next section's navy */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-[120px] bg-[linear-gradient(180deg,transparent,rgba(10,15,31,0.7)_60%,#0A0F1F)]" />

      <div className="relative z-10 mx-auto max-w-[1240px] px-4 sm:px-6 md:px-8">
        <motion.header
          ref={header}
          className="relative mx-auto max-w-[440px] text-center md:mx-0 md:text-left"
          initial={reducedMotion ? false : { opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6 }}
        >
          <h2 id="experience-title">
            <span className="block pl-[0.62em] text-[12px] font-medium uppercase tracking-[0.62em] text-[#B4A6FF] sm:text-[14px] md:pl-0">
              Experience
            </span>
            <span
              className="mt-2 inline-block bg-clip-text pr-[0.14em] font-title text-[54px] font-bold uppercase italic leading-[1.02] tracking-[0.015em] text-transparent sm:text-[70px] lg:text-[84px]"
              style={{ backgroundImage: TITLE, filter: 'drop-shadow(0 0 16px rgba(139, 92, 246, 0.6)) drop-shadow(0 2px 2px rgba(0, 0, 0, 0.55))' }}
            >
              Timeline
            </span>
          </h2>
          <p className="mx-auto mt-4 max-w-[330px] text-[15px] leading-[1.65] text-[#AEB5CC] sm:text-[17px] md:mx-0">
            My professional journey, like a leveling path — from foundations to greater challenges.
          </p>
        </motion.header>

        <ol ref={list} aria-label="Roles, the latest first" className="relative mt-[196px] md:mt-12">
          {roles.map(({ role, level }, i) => (
            <li
              key={role.id}
              ref={(el) => {
                steps.current[i] = el;
              }}
              data-step={i}
              className="relative pb-[124px] last:pb-0 md:pb-[176px]"
              style={{ '--x': ZIGZAG[i % ZIGZAG.length] } as CSSProperties}
              onPointerEnter={() => store.setActive(i)}
              onPointerLeave={() => store.release(i)}
              onFocus={() => store.setActive(i)}
              onBlur={() => store.release(i)}
            >
              <RoleCard
                ref={(el) => {
                  cards.current[i] = el;
                  store.attach(i, el);
                }}
                role={role}
                level={level}
                indent={i % 2 === 1}
                shown={everyShown || shown[i]}
                onOpen={() => setOpen(i)}
              />
            </li>
          ))}
        </ol>
      </div>

      <RoleDetails entry={open === null ? null : roles[open]} onClose={close} />
    </section>
  );
}
