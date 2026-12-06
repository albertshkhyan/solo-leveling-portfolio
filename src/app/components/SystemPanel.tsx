import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { systemProfiles, type SystemProfile, type SystemProfileId } from '@/data/systemProfiles';
import { useModalA11y } from '@/hooks/useModalA11y';

/**
 * The System's status window, on the page: the hero's profile and his shadow knight's, in the
 * System's look (cyan frame, corner marks, a scanline, bars that fill and numbers that count up).
 * Opened by a click on Igris once he stands, or from the hero's profile window (View Details:
 * SystemProfileWindow); the tabs change one profile into the other with a holographic wipe.
 */

const CYAN = '#00E0FF';

interface SystemPanelProps {
  /** Whose profile is open, or null when the window is closed. */
  profile: SystemProfileId | null;
  onClose: () => void;
}

export function SystemPanel({ profile, onClose }: SystemPanelProps) {
  const open = profile !== null;
  // The tab shown: the profile the window was opened on, until a tab is clicked.
  const [current, setCurrent] = useState<SystemProfileId>('igris');
  const [openedOn, setOpenedOn] = useState(profile);
  if (profile !== openedOn) {
    setOpenedOn(profile);
    if (profile) setCurrent(profile);
  }
  useModalA11y(open, onClose);
  const reduced = useReducedMotion();
  const data = systemProfiles[current];
  const tabs = (Object.keys(systemProfiles) as SystemProfileId[]).map((id) => systemProfiles[id]);

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            className="fixed inset-0 z-50 bg-[#02040a]/55 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            onClick={onClose}
            aria-hidden
          />
          <motion.div
            className="fixed z-50 inset-x-3 bottom-3 sm:inset-x-auto sm:right-6 sm:top-1/2 sm:bottom-auto sm:w-[400px] sm:max-h-[88vh] pointer-events-none"
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.98 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.98 }}
            transition={{ duration: 0.3, ease: 'easeOut' }}
            style={{ translateY: undefined }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="system-panel-title"
              className="relative pointer-events-auto sm:-translate-y-1/2 max-h-[80vh] sm:max-h-[88vh] overflow-y-auto custom-scrollbar rounded-2xl border border-[#00E0FF]/40 bg-gradient-to-b from-[#0a1222]/95 to-[#05080f]/95 shadow-[0_0_48px_rgba(0,224,255,0.18)] text-[#F5F7FA]"
            >
              <Corners />
              <Scanline reduced={Boolean(reduced)} />
              {/* Header, as the phone's */}
              <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-[#00E0FF]/25">
                <div className="flex items-baseline gap-2">
                  <span id="system-panel-title" className="text-sm font-bold tracking-[0.3em] text-[#00E0FF]">
                    SYSTEM
                  </span>
                  <span className="text-[11px] tracking-[0.25em] text-[#00E0FF]/60">STATUS</span>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close the status window"
                  className="p-1.5 rounded-lg text-[#9BA6B2] hover:text-[#F5F7FA] hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E0FF]/70 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Tabs: one profile or the other */}
              <div role="tablist" aria-label="Profiles" className="flex gap-1 px-5 pt-3">
                {tabs.map((p) => {
                  const active = p.id === current;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      aria-controls={`system-profile-${p.id}`}
                      onClick={() => setCurrent(p.id)}
                      className={`relative px-3 py-1.5 text-xs tracking-[0.18em] uppercase rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E0FF]/70 ${
                        active ? 'text-[#00E0FF] bg-[#00E0FF]/10' : 'text-[#9BA6B2] hover:text-[#F5F7FA] hover:bg-white/5'
                      }`}
                    >
                      {p.tab}
                      {active && <motion.span layoutId="system-tab-line" className="absolute left-2 right-2 -bottom-px h-px bg-[#00E0FF]" />}
                    </button>
                  );
                })}
              </div>

              <AnimatePresence mode="wait" initial={false}>
                <Profile key={data.id} data={data} reduced={Boolean(reduced)} />
              </AnimatePresence>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

/** One profile: the picture and name, the record, the attribute bars, and the description; wiped in and out like a hologram. */
function Profile({ data, reduced }: { data: SystemProfile; reduced: boolean }) {
  const wipe = reduced
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : {
        initial: { opacity: 0, clipPath: 'inset(0 0 100% 0)', filter: 'brightness(2)' },
        animate: { opacity: 1, clipPath: 'inset(0 0 0% 0)', filter: 'brightness(1)' },
        exit: { opacity: 0, clipPath: 'inset(100% 0 0 0)', filter: 'brightness(1.6)' },
      };
  return (
    <motion.div
      id={`system-profile-${data.id}`}
      role="tabpanel"
      className="px-5 pb-5 pt-4"
      {...wipe}
      transition={{ duration: reduced ? 0.15 : 0.32, ease: 'easeInOut' }}
    >
      <div className="flex items-center gap-4">
        <Portrait portrait={data.portrait} />
        <div className="min-w-0">
          <div className="text-lg font-bold tracking-[0.2em] text-[#F5F7FA]">{data.name}</div>
          <div className="text-sm text-[#3BA4FF]">{data.title}</div>
        </div>
      </div>

      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        {data.record.map((f) => (
          <div key={f.label} className="contents">
            <dt className="text-[11px] uppercase tracking-[0.18em] text-[#9BA6B2] pt-0.5">{f.label}</dt>
            <dd className="text-[#F5F7FA]">{f.value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-5 flex items-baseline justify-between gap-3">
        <h3 className="text-[11px] uppercase tracking-[0.25em] text-[#00E0FF]">{data.attributes.heading}</h3>
        {data.attributes.illustrative && (
          <span
            className="text-[10px] uppercase tracking-[0.15em] text-[#9BA6B2] border border-[#9BA6B2]/40 rounded px-1.5 py-0.5"
            title="Made up for this page, not from the story"
          >
            Illustrative
          </span>
        )}
      </div>
      <ul className="mt-2 space-y-2">
        {data.attributes.items.map((a, i) => (
          <li key={a.name} className="text-sm">
            <div className="flex justify-between text-[#F5F7FA]">
              <span>{a.name}</span>
              <Counter to={a.level} delay={0.1 + i * 0.1} reduced={reduced} />
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-[#0F1A33] overflow-hidden">
              <motion.div
                className="h-full rounded-full bg-gradient-to-r from-[#3BA4FF] to-[#00E0FF] shadow-[0_0_8px_rgba(0,224,255,0.6)]"
                initial={{ width: reduced ? `${a.level}%` : 0 }}
                animate={{ width: `${a.level}%` }}
                transition={{ duration: reduced ? 0 : 0.55, delay: reduced ? 0 : 0.1 + i * 0.1, ease: 'easeOut' }}
              />
            </div>
          </li>
        ))}
      </ul>
      {data.attributes.illustrative && (
        <p className="mt-2 text-[11px] text-[#9BA6B2]">
          The record above is from the story; these numbers are made up for this page.
        </p>
      )}

      <p className="mt-4 text-sm leading-relaxed text-[#9BA6B2]">{data.description}</p>
    </motion.div>
  );
}

/** A number counting up to `to`, as the bars fill on the phone. */
function Counter({ to, delay, reduced }: { to: number; delay: number; reduced: boolean }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (reduced) return;
    let raf = 0;
    const start = performance.now() + delay * 1000;
    const tick = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - start) / 550));
      setN(Math.round(to * (1 - (1 - k) * (1 - k) * (1 - k))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, delay, reduced]);
  return <span className="tabular-nums text-[#00E0FF]">{reduced ? to : n}</span>;
}

/** The picture, in a cyan frame: cropped to its square on a canvas where it is not one already. */
export function Portrait({ portrait }: { portrait: SystemProfile['portrait'] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { src, alt, crop } = portrait;
  useEffect(() => {
    if (!crop) return;
    const c = canvas.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      const sw = crop.half * 2 * img.naturalWidth;
      const sh = crop.half * 2 * img.naturalHeight;
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.drawImage(img, (crop.x - crop.half) * img.naturalWidth, (crop.y - crop.half) * img.naturalHeight, sw, sh, 0, 0, c.width, c.height);
    };
    img.src = src;
  }, [src, crop]);
  return (
    <div className="relative w-20 h-20 shrink-0 rounded-xl overflow-hidden border border-[#00E0FF]/50 bg-[#05080f] shadow-[0_0_18px_rgba(0,224,255,0.25)]">
      {crop ? <canvas ref={canvas} width={160} height={160} className="w-full h-full" role="img" aria-label={alt} /> : <img src={src} alt={alt} className="w-full h-full object-cover" />}
      <div className="absolute inset-0 pointer-events-none bg-gradient-to-t from-[#00E0FF]/10 to-transparent" />
    </div>
  );
}

/** The corner marks of the window's frame (the army's windows wear them too). */
export function Corners() {
  const mark = 'absolute w-3 h-3 border-[#00E0FF] pointer-events-none';
  return (
    <>
      <span className={`${mark} left-1.5 top-1.5 border-l-2 border-t-2`} aria-hidden />
      <span className={`${mark} right-1.5 top-1.5 border-r-2 border-t-2`} aria-hidden />
      <span className={`${mark} left-1.5 bottom-1.5 border-l-2 border-b-2`} aria-hidden />
      <span className={`${mark} right-1.5 bottom-1.5 border-r-2 border-b-2`} aria-hidden />
    </>
  );
}

/** A slow scanline down the window, as on the phone. */
export function Scanline({ reduced }: { reduced: boolean }) {
  if (reduced) return null;
  return (
    <motion.div
      className="absolute inset-x-0 h-10 pointer-events-none"
      style={{ background: `linear-gradient(to bottom, transparent, ${CYAN}14, transparent)` }}
      initial={{ top: '-10%' }}
      animate={{ top: ['-10%', '110%'] }}
      transition={{ duration: 5, repeat: Infinity, ease: 'linear' }}
      aria-hidden
    />
  );
}
