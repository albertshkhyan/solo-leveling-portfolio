import { BarChart3, BatteryFull, ChevronRight, Code2, ExternalLink, House, Info, Signal, Sparkles, Wifi, X, type LucideIcon } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { Project } from '@/types';
import { AppIcon, tint } from '../DeviceScreen';
import { DISCLAIMER, architectureSteps, businessMetrics, engineeringMetrics } from './content';

/**
 * A project's mobile app, illustrated, on the phone's screen: four tabs (home, features, stats,
 * about) drawn from its details, a row of highlights to swipe through, and a sheet that slides up
 * with one. Its lists scroll inside the phone (and only there: they do not carry on into the page).
 * Laid out at the phone's own width (about 275 to 410 px), its status bar clear of the camera's
 * island and its tab bar of the home bar (shares of the width, as the glass is drawn: cqw).
 */

type Tab = 'home' | 'features' | 'stats' | 'about';

const TABS: { id: Tab; label: string; Icon: LucideIcon }[] = [
  { id: 'home', label: 'Home', Icon: House },
  { id: 'features', label: 'Features', Icon: Sparkles },
  { id: 'stats', label: 'Stats', Icon: BarChart3 },
  { id: 'about', label: 'About', Icon: Info },
];

function StatusBar() {
  return (
    <div className="flex flex-shrink-0 items-start justify-between px-[8.5cqw] text-white" style={{ height: '16cqw', paddingTop: '5.6cqw' }} aria-hidden="true">
      <span className="text-[13px] font-semibold tabular-nums">9:41</span>
      <span className="flex items-center gap-1">
        <Signal size={13} strokeWidth={2.4} />
        <Wifi size={13} strokeWidth={2.4} />
        <BatteryFull size={17} strokeWidth={2} />
      </span>
    </div>
  );
}

function Highlights({ project, open }: { project: Project; open: (i: number) => void }) {
  const c = project.glowColor;
  return (
    <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain px-4 pb-1" style={{ scrollbarWidth: 'none' }}>
      {project.technicalHighlights.map((h, i) => (
        <button
          key={h}
          type="button"
          onClick={() => open(i)}
          className="flex w-[78%] flex-shrink-0 snap-center flex-col justify-between rounded-2xl border border-white/10 p-4 text-left active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3BA4FF]"
          style={{ minHeight: 132, background: `linear-gradient(150deg, ${c}${i === 0 ? '44' : '24'} 0%, rgba(255,255,255,0.03) 75%)` }}
        >
          <span className="text-[11px] font-bold" style={{ color: c }}>
            0{i + 1}
          </span>
          <span className="mt-2 text-[14.5px] font-semibold leading-snug text-white">{h}</span>
          <span className="mt-3 inline-flex items-center gap-1 text-[12px] font-semibold text-[#94A3B8]">
            Details <ChevronRight size={13} aria-hidden="true" />
          </span>
        </button>
      ))}
    </div>
  );
}

function Home({ project, open, go }: { project: Project; open: (i: number) => void; go: (t: Tab) => void }) {
  const c = project.glowColor;
  return (
    <div className="flex flex-col gap-6 px-4 pb-6 pt-2">
      <div className="rounded-3xl p-5" style={{ background: `linear-gradient(150deg, ${c} 0%, ${tint(c, 55)} 100%)`, boxShadow: `0 12px 32px ${c}44` }}>
        <p className="text-[12px] font-bold uppercase tracking-[0.16em] text-white/80">{project.tier}</p>
        <p className="mt-2 font-carved text-[28px] leading-tight text-white">{project.subtitle}</p>
        <p className="mt-2 line-clamp-3 text-[13px] leading-relaxed text-white/85">{project.description}</p>
        <button
          type="button"
          onClick={() => go('features')}
          className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-[13px] font-semibold active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0a0f1f]"
          style={{ color: tint(c, 85) }}
        >
          See features <ChevronRight size={14} aria-hidden="true" />
        </button>
      </div>
      <section>
        <h2 className="mb-3 text-[15px] font-semibold text-white">Highlights</h2>
        <Highlights project={project} open={open} />
      </section>
      <section>
        <h2 className="mb-3 text-[15px] font-semibold text-white">Built with</h2>
        <div className="flex flex-wrap gap-1.5">
          {project.stack.map((t) => (
            <span key={t} className="rounded-full border px-3 py-1 text-[12px] font-medium text-[#E2E8F0]" style={{ borderColor: `${c}55`, background: `${c}14` }}>
              {t}
            </span>
          ))}
        </div>
      </section>
    </div>
  );
}

function Features({ project, open }: { project: Project; open: (i: number) => void }) {
  const c = project.glowColor;
  return (
    <div className="px-4 pb-6 pt-2">
      <h1 className="mb-4 text-[24px] font-bold text-white">Features</h1>
      <ul className="flex flex-col gap-2.5">
        {project.technicalHighlights.map((h, i) => (
          <li key={h}>
            <button
              type="button"
              onClick={() => open(i)}
              className="flex w-full items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.04] p-4 text-left active:bg-white/[0.08] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3BA4FF]"
            >
              <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl text-[13px] font-bold text-white" style={{ background: c }}>
                {i + 1}
              </span>
              <span className="flex-1 text-[14px] leading-snug text-[#E2E8F0]">{h}</span>
              <ChevronRight size={16} className="flex-shrink-0 text-[#64748B]" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Stats({ project }: { project: Project }) {
  const c = project.glowColor;
  const groups = [
    { title: 'Business', items: businessMetrics(project) },
    { title: 'Engineering', items: engineeringMetrics(project) },
  ];
  return (
    <div className="px-4 pb-6 pt-2">
      <h1 className="mb-4 text-[24px] font-bold text-white">Stats</h1>
      {groups.map((g) => (
        <section key={g.title} className="mb-5">
          <h2 className="mb-2 text-[12px] font-bold uppercase tracking-[0.16em] text-[#64748B]">{g.title}</h2>
          <dl className="grid grid-cols-2 gap-2.5">
            {g.items.map((m) => (
              <div key={m.label} className="rounded-2xl border border-white/[0.08] bg-white/[0.04] p-3.5">
                <dt className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: c }}>
                  {m.label}
                </dt>
                <dd className="mt-1.5 text-[13px] leading-snug text-[#E2E8F0]">{m.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}

function About({ project }: { project: Project }) {
  const c = project.glowColor;
  return (
    <div className="px-4 pb-6 pt-2">
      <div className="flex flex-col items-center pt-2 text-center">
        <AppIcon project={project} size={64} />
        <p className="mt-3 text-[20px] font-bold text-white">{project.name}</p>
        <p className="text-[13px] text-[#94A3B8]">{project.subtitle}</p>
      </div>
      <dl className="mt-6 flex flex-col gap-2.5">
        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.04] p-4">
          <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">Role</dt>
          <dd className="mt-1 text-[14px] text-white">{project.role}</dd>
        </div>
        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.04] p-4">
          <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">Architecture</dt>
          <dd className="mt-2 flex flex-col gap-1.5">
            {architectureSteps(project).map((s, i) => (
              <span key={s} className="flex items-center gap-2 text-[13px] text-[#E2E8F0]">
                <span className="flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold text-white" style={{ background: c }}>
                  {i + 1}
                </span>
                {s}
              </span>
            ))}
          </dd>
        </div>
      </dl>
      <div className="mt-4 flex flex-col gap-2">
        {project.demo && (
          <a
            href={project.demo}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 rounded-2xl py-3 text-[14px] font-semibold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
            style={{ background: c }}
          >
            Open the live site <ExternalLink size={14} aria-hidden="true" />
          </a>
        )}
        {project.github && (
          <a
            href={project.github}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 rounded-2xl border border-white/15 py-3 text-[14px] font-semibold text-[#E2E8F0] focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <Code2 size={15} aria-hidden="true" /> Source
          </a>
        )}
      </div>
      <p className="mt-6 text-center text-[11.5px] leading-relaxed text-[#64748B]">{DISCLAIMER}</p>
    </div>
  );
}

export function PhoneDemo({ project }: { project: Project }) {
  const c = project.glowColor;
  const [tab, setTab] = useState<Tab>('home');
  const [sheet, setSheet] = useState<number | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const go = (t: Tab) => {
    setTab(t);
    list.current?.scrollTo({ top: 0 });
  };
  const highlight = sheet === null ? null : project.technicalHighlights[sheet];

  // The sheet takes focus as it opens, and gives it back to what opened it as it closes.
  const open = (i: number) => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSheet(i);
  };
  const close = () => {
    setSheet(null);
    opener.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (highlight) closeButton.current?.focus({ preventScroll: true });
  }, [highlight]);
  // Escape closes the sheet first (the view before the viewer leaves it to the demo while it is open).
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Escape' || sheet === null) return;
    e.stopPropagation();
    close();
  };

  return (
    <div
      data-own-escape={sheet === null ? undefined : ''}
      onKeyDown={onKeyDown}
      className="absolute inset-0 flex flex-col overflow-hidden bg-[#070b18] text-left font-sans text-[#E2E8F0]"
      style={{ background: `radial-gradient(120% 50% at 50% 0%, ${c}30 0%, transparent 60%), #070b18` }}
    >
      <StatusBar />
      <div className="flex flex-shrink-0 items-center gap-2.5 px-4 pb-3">
        <AppIcon project={project} size={30} />
        <div className="min-w-0">
          <p className="truncate text-[16px] font-bold leading-tight text-white">{project.name}</p>
          <p className="truncate text-[11.5px] text-[#94A3B8]">{project.subtitle}</p>
        </div>
      </div>

      <div ref={list} className="min-h-0 flex-1 overflow-y-auto overscroll-contain" style={{ scrollbarWidth: 'none' }}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={tab} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.18, ease: 'easeOut' }}>
            {tab === 'home' && <Home project={project} open={open} go={go} />}
            {tab === 'features' && <Features project={project} open={open} />}
            {tab === 'stats' && <Stats project={project} />}
            {tab === 'about' && <About project={project} />}
          </motion.div>
        </AnimatePresence>
      </div>

      <nav className="flex flex-shrink-0 border-t border-white/[0.08] bg-[#0b1022]/95 px-2 pt-1.5 backdrop-blur" style={{ paddingBottom: '7cqw' }} aria-label={`${project.name} tabs`}>
        {TABS.map(({ id, label, Icon }) => {
          const on = id === tab;
          return (
            <button
              key={id}
              type="button"
              onClick={() => go(id)}
              aria-current={on ? 'page' : undefined}
              className="flex flex-1 flex-col items-center gap-0.5 rounded-xl py-1.5 text-[10.5px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3BA4FF]"
              style={{ color: on ? c : '#64748B' }}
            >
              <Icon size={20} strokeWidth={on ? 2.4 : 2} aria-hidden="true" />
              {label}
            </button>
          );
        })}
      </nav>

      <AnimatePresence>
        {highlight && (
          <>
            <motion.button
              key="scrim"
              type="button"
              aria-label="Close"
              className="absolute inset-0 z-20 bg-black/55"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={close}
            />
            <motion.div
              key="sheet"
              role="dialog"
              aria-label={highlight}
              className="absolute inset-x-0 bottom-0 z-30 rounded-t-[28px] border-t border-white/10 bg-[#111729] px-5 pt-3"
              style={{ paddingBottom: '9cqw' }}
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', visualDuration: 0.32, bounce: 0 }}
            >
              <span className="mx-auto block h-1 w-10 rounded-full bg-white/25" aria-hidden="true" />
              <div className="mt-4 flex items-start gap-3">
                <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl text-[14px] font-bold text-white" style={{ background: c }}>
                  {(sheet ?? 0) + 1}
                </span>
                <p className="flex-1 text-[16px] font-semibold leading-snug text-white">{highlight}</p>
                <button ref={closeButton} type="button" aria-label="Close" onClick={close} className="rounded-full p-1.5 text-[#94A3B8] hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3BA4FF]">
                  <X size={16} />
                </button>
              </div>
              <p className="mt-4 text-[12px] font-bold uppercase tracking-[0.16em] text-[#64748B]">Built with</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {project.stack.map((t) => (
                  <span key={t} className="rounded-full border px-2.5 py-0.5 text-[11.5px] text-[#E2E8F0]" style={{ borderColor: `${c}55`, background: `${c}14` }}>
                    {t}
                  </span>
                ))}
              </div>
              <p className="mt-4 text-[12.5px] leading-relaxed text-[#94A3B8]">{project.architecture}</p>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
