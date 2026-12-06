import { ArrowLeft, ArrowRight, ChevronRight, Code2, ExternalLink, Gauge, Layers, Lock, RotateCw, TrendingUp, Workflow } from 'lucide-react';
import { motion } from 'motion/react';
import { useRef, useState, type ReactNode } from 'react';
import type { Project } from '@/types';
import { AppIcon, hostOf, tint } from '../DeviceScreen';
import { DISCLAIMER, architectureSteps, businessMetrics, engineeringMetrics, stackIn } from './content';

/**
 * A project's web app, illustrated, in a browser on the laptop's screen: its pages (overview,
 * features, architecture, impact) drawn from its details, with working navigation (the browser's
 * back, forward and reload too), scrolling, and links to the real site and source in new tabs. Laid
 * out by the screen's own width (container queries: from about 480 px to 1200 px).
 */

type Page = 'overview' | 'features' | 'architecture' | 'impact';

const PAGES: { id: Page; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'features', label: 'Features' },
  { id: 'architecture', label: 'Architecture' },
  { id: 'impact', label: 'Impact' },
];

interface History {
  stack: Page[];
  at: number;
}

function ChromeButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className="flex h-7 w-7 items-center justify-center rounded-md text-[#CBD5E1] transition-colors hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-30 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3BA4FF]"
    >
      {children}
    </button>
  );
}

function Chip({ children, color }: { children: ReactNode; color: string }) {
  return (
    <span className="rounded-md border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[#CBD5E1]" style={{ borderColor: `${color}55`, background: `${color}14` }}>
      {children}
    </span>
  );
}

function Overview({ project, go, pick }: { project: Project; go: (p: Page) => void; pick: (i: number) => void }) {
  const c = project.glowColor;
  return (
    <>
      <section className="px-6 pb-10 pt-10 @3xl:px-12 @3xl:pt-16">
        <div className="grid gap-10 @3xl:grid-cols-[1.15fr_0.85fr] @3xl:items-center">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[11px] font-bold uppercase tracking-[0.16em]" style={{ color: c, borderColor: `${c}66`, background: `${c}12` }}>
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: c }} />
              {project.tier}
            </span>
            <h1 className="mt-4 font-carved text-[38px] leading-[1.05] text-white @3xl:text-[56px]">{project.name}</h1>
            <p className="mt-2 text-[17px] font-medium text-[#E2E8F0] @3xl:text-[20px]">{project.subtitle}</p>
            <p className="mt-4 max-w-[60ch] text-[14px] leading-relaxed text-[#94A3B8] @3xl:text-[15px]">{project.description}</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => go('features')}
                className="inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-[13px] font-semibold text-white transition-[filter] hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                style={{ background: `linear-gradient(90deg, ${c}, ${tint(c, 70)})`, boxShadow: `0 0 22px ${c}55` }}
              >
                Explore features <ChevronRight size={15} aria-hidden="true" />
              </button>
              {project.demo && (
                <a
                  href={project.demo}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-full border border-white/20 px-5 py-2.5 text-[13px] font-semibold text-[#E2E8F0] transition-colors hover:border-white/40 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  Visit live site <ExternalLink size={14} aria-hidden="true" />
                </a>
              )}
            </div>
          </div>
          <div className="rounded-2xl border border-white/10 p-5" style={{ background: `linear-gradient(160deg, ${c}22 0%, rgba(255,255,255,0.02) 60%)` }}>
            <div className="flex items-center gap-3">
              <AppIcon project={project} size={40} />
              <div>
                <p className="text-[14px] font-semibold text-white">{project.name}</p>
                <p className="text-[12px] text-[#94A3B8]">{project.role}</p>
              </div>
            </div>
            <ol className="mt-5 flex flex-col gap-2">
              {architectureSteps(project).map((step, i) => (
                <li key={step} className="flex items-center gap-3 rounded-lg border border-white/[0.07] bg-white/[0.03] px-3 py-2 text-[12.5px] text-[#CBD5E1]">
                  <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white" style={{ background: c }}>
                    {i + 1}
                  </span>
                  {step}
                </li>
              ))}
            </ol>
            <div className="mt-5 flex flex-wrap gap-1.5">
              {project.stack.map((t) => (
                <Chip key={t} color={c}>
                  {t}
                </Chip>
              ))}
            </div>
          </div>
        </div>
      </section>
      <section className="border-t border-white/[0.06] px-6 py-10 @3xl:px-12">
        <h2 className="text-[12px] font-bold uppercase tracking-[0.2em] text-[#64748B]">Highlights</h2>
        <div className="mt-4 grid gap-3 @2xl:grid-cols-3">
          {project.technicalHighlights.map((h, i) => (
            <button
              key={h}
              type="button"
              onClick={() => pick(i)}
              className="group rounded-xl border border-white/[0.08] bg-white/[0.03] p-4 text-left transition-colors hover:border-white/20 hover:bg-white/[0.06] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3BA4FF]"
            >
              <span className="text-[11px] font-bold" style={{ color: c }}>
                0{i + 1}
              </span>
              <p className="mt-2 text-[14px] leading-snug text-[#E2E8F0]">{h}</p>
              <span className="mt-3 inline-flex items-center gap-1 text-[12px] font-semibold text-[#94A3B8] transition-colors group-hover:text-white">
                Read more <ChevronRight size={13} aria-hidden="true" />
              </span>
            </button>
          ))}
        </div>
      </section>
    </>
  );
}

function Features({ project, chosen, pick }: { project: Project; chosen: number; pick: (i: number) => void }) {
  const c = project.glowColor;
  const engineering = engineeringMetrics(project);
  const highlight = project.technicalHighlights[chosen] ?? project.technicalHighlights[0];
  return (
    <section className="px-6 py-10 @3xl:px-12">
      <h1 className="font-carved text-[32px] text-white @3xl:text-[42px]">Features</h1>
      <p className="mt-2 max-w-[60ch] text-[14px] text-[#94A3B8]">What {project.name} does, and how it was built.</p>
      <div className="mt-8 grid gap-6 @3xl:grid-cols-[0.9fr_1.1fr]">
        <div className="flex flex-col gap-2" role="tablist" aria-label="Features">
          {project.technicalHighlights.map((h, i) => {
            const on = i === chosen;
            return (
              <button
                key={h}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => pick(i)}
                className="flex items-start gap-3 rounded-xl border p-4 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3BA4FF]"
                style={{ borderColor: on ? `${c}88` : 'rgba(255,255,255,0.08)', background: on ? `${c}18` : 'rgba(255,255,255,0.03)' }}
              >
                <span className="mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-[11px] font-bold" style={{ background: on ? c : 'rgba(255,255,255,0.08)', color: on ? '#fff' : '#94A3B8' }}>
                  {i + 1}
                </span>
                <span className={`text-[14px] leading-snug ${on ? 'text-white' : 'text-[#CBD5E1]'}`}>{h}</span>
              </button>
            );
          })}
        </div>
        <motion.div
          key={chosen}
          role="tabpanel"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, ease: 'easeOut' }}
          className="rounded-2xl border border-white/10 p-6"
          style={{ background: `linear-gradient(160deg, ${c}1c 0%, rgba(255,255,255,0.02) 70%)` }}
        >
          <p className="text-[12px] font-bold uppercase tracking-[0.18em]" style={{ color: c }}>
            Feature {chosen + 1}
          </p>
          <p className="mt-3 text-[20px] font-semibold leading-snug text-white">{highlight}</p>
          <p className="mt-5 text-[12px] font-bold uppercase tracking-[0.16em] text-[#64748B]">Built with</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {project.stack.map((t) => (
              <Chip key={t} color={c}>
                {t}
              </Chip>
            ))}
          </div>
          <dl className="mt-6 grid gap-3 @xl:grid-cols-2">
            {engineering.map((m) => (
              <div key={m.label} className="rounded-lg border border-white/[0.07] bg-black/20 p-3">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">{m.label}</dt>
                <dd className="mt-1 text-[13px] text-[#E2E8F0]">{m.value}</dd>
              </div>
            ))}
          </dl>
        </motion.div>
      </div>
    </section>
  );
}

function Architecture({ project }: { project: Project }) {
  const c = project.glowColor;
  const steps = architectureSteps(project);
  const [on, setOn] = useState(0);
  const step = steps[on] ?? steps[0] ?? '';
  const used = stackIn(step, project.stack);
  return (
    <section className="px-6 py-10 @3xl:px-12">
      <h1 className="font-carved text-[32px] text-white @3xl:text-[42px]">Architecture</h1>
      <p className="mt-2 text-[14px] text-[#94A3B8]">{project.architecture}</p>
      <div className="mt-8 flex flex-col items-stretch gap-2 @2xl:flex-row @2xl:items-center">
        {steps.map((s, i) => (
          <div key={s} className="flex flex-col items-center gap-2 @2xl:flex-1 @2xl:flex-row">
            <button
              type="button"
              onClick={() => setOn(i)}
              aria-pressed={i === on}
              className="w-full rounded-xl border px-4 py-4 text-center text-[14px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3BA4FF]"
              style={{ borderColor: i === on ? c : 'rgba(255,255,255,0.1)', background: i === on ? `${c}22` : 'rgba(255,255,255,0.03)', color: i === on ? '#fff' : '#CBD5E1', boxShadow: i === on ? `0 0 24px ${c}33` : undefined }}
            >
              {s}
            </button>
            {i < steps.length - 1 && <ArrowRight size={18} className="flex-shrink-0 rotate-90 text-[#64748B] @2xl:rotate-0" aria-hidden="true" />}
          </div>
        ))}
      </div>
      <div className="mt-6 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
        <p className="flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.16em] text-[#64748B]">
          <Layers size={14} aria-hidden="true" /> {step}
        </p>
        <p className="mt-3 text-[14px] text-[#CBD5E1]">
          {used.length ? `Stage ${on + 1} of ${steps.length}, built with ${used.join(', ')}.` : `Stage ${on + 1} of ${steps.length} of the system.`}
        </p>
      </div>
      <dl className="mt-6 grid gap-3 @2xl:grid-cols-2">
        {engineeringMetrics(project).map((m) => (
          <div key={m.label} className="flex items-start gap-3 rounded-xl border border-white/[0.07] bg-white/[0.03] p-4">
            <Gauge size={16} className="mt-0.5 flex-shrink-0" style={{ color: c }} aria-hidden="true" />
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">{m.label}</dt>
              <dd className="mt-1 text-[13.5px] text-[#E2E8F0]">{m.value}</dd>
            </div>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Impact({ project }: { project: Project }) {
  const c = project.glowColor;
  return (
    <section className="px-6 py-10 @3xl:px-12">
      <h1 className="font-carved text-[32px] text-white @3xl:text-[42px]">Impact</h1>
      <p className="mt-2 text-[14px] text-[#94A3B8]">
        {project.role} on {project.name}.
      </p>
      <div className="mt-8 grid gap-4 @3xl:grid-cols-3">
        {businessMetrics(project).map((m) => (
          <div key={m.label} className="rounded-2xl border border-white/10 p-5" style={{ background: `linear-gradient(160deg, ${c}1f 0%, rgba(255,255,255,0.02) 70%)` }}>
            <TrendingUp size={18} style={{ color: c }} aria-hidden="true" />
            <p className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">{m.label}</p>
            <p className="mt-1 text-[15px] font-semibold leading-snug text-white">{m.value}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

export function WebDemo({ project }: { project: Project }) {
  const c = project.glowColor;
  const host = hostOf(project.demo) ?? project.name;
  const [history, setHistory] = useState<History>({ stack: ['overview'], at: 0 });
  const [loads, setLoads] = useState(0);
  const [chosen, setChosen] = useState(0);
  const page = history.stack[history.at];
  const view = useRef<HTMLDivElement>(null);

  const top = () => view.current?.scrollTo({ top: 0 });
  const go = (to: Page) => {
    if (to === page) return top();
    setHistory((h) => ({ stack: [...h.stack.slice(0, h.at + 1), to], at: h.at + 1 }));
    setLoads((n) => n + 1);
    top();
  };
  const step = (by: -1 | 1) => {
    setHistory((h) => ({ ...h, at: Math.min(h.stack.length - 1, Math.max(0, h.at + by)) }));
    setLoads((n) => n + 1);
    top();
  };
  const pick = (i: number) => {
    setChosen(i);
    go('features');
  };

  return (
    <div className="absolute inset-0 flex flex-col bg-[#0a0f1f] text-left font-sans text-[#E2E8F0]">
      {/* The browser */}
      <div className="flex h-10 flex-shrink-0 items-center gap-1.5 border-b border-white/[0.07] bg-[#111729] px-3">
        <span className="mr-2 hidden gap-1.5 @xl:flex" aria-hidden="true">
          {['#ff5f57', '#febc2e', '#28c840'].map((dot) => (
            <span key={dot} className="h-2.5 w-2.5 rounded-full" style={{ background: dot }} />
          ))}
        </span>
        <ChromeButton label="Back" onClick={() => step(-1)} disabled={history.at === 0}>
          <ArrowLeft size={15} />
        </ChromeButton>
        <ChromeButton label="Forward" onClick={() => step(1)} disabled={history.at === history.stack.length - 1}>
          <ArrowRight size={15} />
        </ChromeButton>
        <ChromeButton label="Reload" onClick={() => setLoads((n) => n + 1)}>
          <RotateCw size={14} />
        </ChromeButton>
        <div className="ml-1 flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-full bg-white/[0.06] px-3 text-[12px] text-[#94A3B8]">
          <Lock size={11} aria-hidden="true" />
          <span className="truncate">
            <span className="text-[#E2E8F0]">{host}</span>
            {page !== 'overview' && `/${page}`}
          </span>
        </div>
      </div>
      <div className="relative h-[2px] flex-shrink-0 overflow-hidden" aria-hidden="true">
        <motion.span
          key={loads}
          className="absolute inset-y-0 left-0 w-full origin-left"
          style={{ background: c }}
          initial={{ scaleX: 0, opacity: 1 }}
          animate={{ scaleX: 1, opacity: 0 }}
          transition={{ scaleX: { duration: 0.45, ease: 'easeOut' }, opacity: { duration: 0.25, delay: 0.4 } }}
        />
      </div>

      {/* The site */}
      <div ref={view} className="min-h-0 flex-1 overflow-y-auto overscroll-contain" style={{ scrollbarWidth: 'thin' }}>
        <header className="sticky top-0 z-10 flex items-center gap-4 border-b border-white/[0.06] bg-[#0a0f1f]/90 px-6 py-3 backdrop-blur @3xl:px-12">
          <button type="button" onClick={() => go('overview')} className="flex items-center gap-2 rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3BA4FF]">
            <AppIcon project={project} size={26} />
            <span className="text-[14px] font-semibold text-white">{project.name}</span>
          </button>
          <nav className="ml-auto flex items-center gap-1" aria-label={`${project.name} pages`}>
            {PAGES.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => go(p.id)}
                aria-current={p.id === page ? 'page' : undefined}
                className="hidden rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors hover:bg-white/[0.06] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3BA4FF] @xl:block"
                style={{ color: p.id === page ? '#fff' : '#94A3B8', background: p.id === page ? `${c}26` : undefined }}
              >
                {p.label}
              </button>
            ))}
            <select
              aria-label="Page"
              value={page}
              onChange={(e) => go(e.target.value as Page)}
              className="rounded-md border border-white/15 bg-[#111729] px-2 py-1 text-[13px] text-white @xl:hidden"
            >
              {PAGES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </nav>
        </header>

        <motion.main key={`${page}-${loads}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.25 }}>
          {page === 'overview' && <Overview project={project} go={go} pick={pick} />}
          {page === 'features' && <Features project={project} chosen={chosen} pick={setChosen} />}
          {page === 'architecture' && <Architecture project={project} />}
          {page === 'impact' && <Impact project={project} />}
        </motion.main>

        <footer className="mt-4 border-t border-white/[0.06] px-6 py-6 text-[12px] text-[#64748B] @3xl:px-12">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <span className="flex items-center gap-1.5">
              <Workflow size={13} aria-hidden="true" /> {project.stack.join(' · ')}
            </span>
            {project.demo && (
              <a href={project.demo} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 hover:text-white">
                Live site <ExternalLink size={12} aria-hidden="true" />
              </a>
            )}
            {project.github && (
              <a href={project.github} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 hover:text-white">
                <Code2 size={13} aria-hidden="true" /> Source
              </a>
            )}
          </div>
          <p className="mt-3">{DISCLAIMER}</p>
        </footer>
      </div>
    </div>
  );
}
