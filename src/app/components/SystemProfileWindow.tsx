import { motion, useReducedMotion } from 'motion/react';
import { ArrowRight, Atom, BrainCircuit, Hexagon, Layers, SquareUserRound, X } from 'lucide-react';
import { useEffect, useRef, type MutableRefObject, type ReactNode } from 'react';
import { systemProfiles } from '@/data/systemProfiles';
import { systemStatus, type SystemSkillIcon } from '@/data/systemStatus';
import type { SystemDom } from './dragon/systemDom';
import { Portrait } from './SystemPanel';

/**
 * The System's profile window: called up by a click on the hero's character after ARISE, it
 * materialises out of the energy gathered at his palm (PalmEnergy, SYSTEM_OPEN) and floats beside it,
 * where the scene keeps it each frame (Character.tsx sets this element's transform; its `--palm-x` /
 * `--palm-y` say where the palm is, which it grows out of). His profile, his skills as tiles (from
 * src/data/systemStatus.ts), and the way to the whole status window (View Details: SystemPanel).
 */

const CYAN = '#00E0FF';
const VIOLET = '#9d7bff';

/** The window's corners are cut, as on the System's panel this was modelled on (Meshy's "Neon Shadow Developer Profile"). */
const CUT = 18;

/** A box's outline with its corners cut at 45° by `cut` px, inset by `inset` px: clip-path polygon points. */
function chamfer(cut: number, inset = 0): string[] {
  const a = `${cut + inset * (Math.SQRT2 - 1)}px`;
  const b = `calc(100% - ${cut + inset * (Math.SQRT2 - 1)}px)`;
  const lo = `${inset}px`;
  const hi = `calc(100% - ${inset}px)`;
  return [`${a} ${lo}`, `${b} ${lo}`, `${hi} ${a}`, `${hi} ${b}`, `${b} ${hi}`, `${a} ${hi}`, `${lo} ${b}`, `${lo} ${a}`];
}

/** A line along the outline, from `from` to `to` px in from its edge (a polygon with a hole: evenodd). */
function chamferLine(cut: number, from: number, to: number): string {
  const outer = chamfer(cut, from);
  const inner = chamfer(cut, to);
  return `polygon(evenodd, ${[...outer, outer[0], ...inner, inner[0]].join(', ')})`;
}

const GLASS = `polygon(${chamfer(CUT).join(', ')})`;
const EDGE = chamferLine(CUT, 0, 1.5);
const INNER_EDGE = chamferLine(CUT, 5, 6);

interface SystemProfileWindowProps {
  /** Where the scene finds this window and its size. */
  domRef: MutableRefObject<SystemDom>;
  onClose: () => void;
  /** View Details: the System's status window on his profile. */
  onDetails: () => void;
}

export function SystemProfileWindow({ domRef, onClose, onDetails }: SystemProfileWindowProps) {
  const root = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  const reduced = Boolean(useReducedMotion());
  const me = systemProfiles.jinwoo;

  // The scene places the window (it is off the screen until then): it needs the element, and its
  // size whenever that changes (the observer reports it once at the start).
  useEffect(() => {
    const el = root.current;
    const systemDom = domRef.current;
    systemDom.window = el;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      systemDom.size.width = el.offsetWidth;
      systemDom.size.height = el.offsetHeight;
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      if (systemDom.window === el) systemDom.window = null;
    };
  }, [domRef]);

  // Opened from his click (whose target is gone now): the focus comes into the window, as into a
  // summon's; Escape closes it. Not the Escape that closed the status window over it, though, which
  // brings it back while that key is still on its way up to here: only keys pressed since it opened.
  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
    const openedAt = performance.now();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && e.timeStamp >= openedAt) onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // In from the palm: a flash of light that opens into the window, then its rows, one after another.
  const at = (delay: number) =>
    reduced
      ? { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { duration: 0.2 } }
      : { initial: { opacity: 0, y: 6, filter: 'blur(4px)' }, animate: { opacity: 1, y: 0, filter: 'blur(0px)' }, transition: { duration: 0.35, delay, ease: 'easeOut' as const } };

  return (
    <div
      ref={root}
      role="dialog"
      aria-modal="false"
      aria-labelledby="system-profile-title"
      className="absolute left-0 top-0 w-[min(340px,calc(100vw_-_24px))] pointer-events-auto"
      style={{ transform: 'translate3d(-9999px, 0, 0)' }}
    >
      <motion.div
        className="relative"
        style={{ transformOrigin: 'var(--palm-x, 50%) var(--palm-y, 100%)' }}
        initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.12, filter: 'brightness(3) blur(8px)' }}
        // The filter goes once it is in: left on, it would cut the glass off from the scene behind it.
        animate={reduced ? { opacity: 1 } : { opacity: [0, 1, 0.55, 1], scale: 1, filter: 'brightness(1) blur(0px)', transitionEnd: { filter: 'none' } }}
        transition={reduced ? { duration: 0.2 } : { duration: 0.6, ease: [0.2, 0.9, 0.3, 1], opacity: { duration: 0.6, times: [0, 0.35, 0.55, 1] } }}
      >
        <Frame reduced={reduced}>
          {/* Header */}
          <motion.div className="flex items-center justify-between px-4 pt-3.5 pb-3" {...at(0.2)}>
            <div className="flex items-center gap-2 text-[#7FD8FF]">
              <SquareUserRound className="w-4 h-4" aria-hidden />
              <h2 id="system-profile-title" className="text-[13px] font-semibold tracking-[0.22em]">
                SYSTEM <span className="text-[#7FD8FF]/60">/</span> PROFILE
              </h2>
            </div>
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              aria-label="Close the System"
              className="p-1.5 -mr-1 rounded-lg text-[#9BA6B2] hover:text-[#F5F7FA] hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E0FF]/70 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </motion.div>
          <div className="mx-4 h-px bg-gradient-to-r from-transparent via-[#00E0FF]/45 to-transparent" aria-hidden />

          {/* Him */}
          <motion.div className="flex items-center gap-3.5 px-4 pt-3.5 pb-3" {...at(0.32)}>
            <Portrait portrait={me.portrait} />
            <div className="min-w-0">
              <div className="text-[19px] font-bold italic leading-tight text-[#F5F7FA] [text-shadow:0_0_12px_rgba(0,224,255,0.35)]">{systemStatus.title}</div>
              <div className="mt-1 text-[13px] text-[#B8C4D6]">{systemStatus.class}</div>
              <div className="text-[13px] text-[#B8C4D6] capitalize">{systemStatus.experience} experience</div>
            </div>
          </motion.div>
          <div className="mx-4 h-px bg-gradient-to-r from-transparent via-[#00E0FF]/30 to-transparent" aria-hidden />

          {/* His skills */}
          <ul className="grid grid-cols-3 gap-2 px-4 pt-3.5" aria-label="Skills">
            {systemStatus.skills.map((skill, i) => (
              <motion.li
                key={skill.name}
                className="flex flex-col items-center justify-center gap-1.5 min-h-[74px] px-1.5 py-2 rounded-xl border border-[#00E0FF]/25 bg-[#0E1A3A]/60 shadow-[inset_0_0_14px_rgba(59,164,255,0.12)] text-center"
                {...at(0.45 + i * 0.06)}
              >
                <SkillIcon icon={skill.icon} />
                <span className="text-[11.5px] leading-tight text-[#E6EDF7]">{skill.name}</span>
              </motion.li>
            ))}
          </ul>

          {/* The whole status window */}
          <motion.div className="flex justify-center px-4 pt-3.5 pb-4" {...at(0.85)}>
            <button
              type="button"
              onClick={onDetails}
              className="group inline-flex items-center gap-2 px-6 py-2 rounded-full text-[14px] font-semibold text-[#F5F7FA] border border-[#3BA4FF]/70 bg-gradient-to-b from-[#1B3A8A]/80 to-[#0E1F55]/80 shadow-[0_0_18px_rgba(59,164,255,0.45)] hover:shadow-[0_0_26px_rgba(0,224,255,0.6)] hover:border-[#00E0FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E0FF]/70 transition-shadow"
            >
              View Details
              <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
            </button>
          </motion.div>
        </Frame>
      </motion.div>
    </div>
  );
}

/**
 * The window's glass, its corners cut, and its edge of light: cyan into violet, slowly turning around
 * it like the energy at his palm, glowing out over the scene, with a fainter line inside it.
 */
function Frame({ reduced, children }: { reduced: boolean; children: ReactNode }) {
  return (
    <div className="relative text-[#F5F7FA]">
      <div className="relative bg-[#070C1E]/80 backdrop-blur-md" style={{ clipPath: GLASS }}>
        {/* A slow scanline, as in the System's other windows */}
        {!reduced && (
          <motion.div
            className="absolute inset-x-0 h-12 pointer-events-none"
            style={{ background: `linear-gradient(to bottom, transparent, ${CYAN}12, transparent)` }}
            initial={{ top: '-15%' }}
            animate={{ top: ['-15%', '115%'] }}
            transition={{ duration: 5, repeat: Infinity, ease: 'linear', delay: 1 }}
            aria-hidden
          />
        )}
        <div className="relative">{children}</div>
      </div>
      {/* The edge of light, and its glow (a sibling of the glass: a filter over the glass would cut it off from the scene) */}
      <div className="absolute inset-0 pointer-events-none [filter:drop-shadow(0_0_10px_rgba(0,224,255,0.45))_drop-shadow(0_0_26px_rgba(157,123,255,0.3))]" aria-hidden>
        <div className="absolute inset-0 overflow-hidden" style={{ clipPath: EDGE }}>
          <motion.div
            className="absolute left-1/2 top-1/2 w-[160%] aspect-square -translate-x-1/2 -translate-y-1/2"
            style={{ background: `conic-gradient(from 0deg, ${CYAN}, #3BA4FF, ${VIOLET}, #3BA4FF66, ${CYAN}, ${VIOLET}, ${CYAN})` }}
            animate={reduced ? undefined : { rotate: 360 }}
            transition={reduced ? undefined : { duration: 9, repeat: Infinity, ease: 'linear' }}
          />
        </div>
      </div>
      <div className="absolute inset-0 pointer-events-none bg-[#00E0FF]/25" style={{ clipPath: INNER_EDGE }} aria-hidden />
    </div>
  );
}

/** A skill's tile icon, cyan and glowing. */
function SkillIcon({ icon }: { icon: SystemSkillIcon }) {
  const glow = 'text-[#5FD3FF] drop-shadow-[0_0_6px_rgba(0,224,255,0.65)]';
  switch (icon) {
    case 'reactNative':
    case 'react':
      return <Atom className={`w-6 h-6 ${glow}`} aria-hidden />;
    case 'typescript':
      return (
        <span className={`inline-flex items-center justify-center w-6 h-6 rounded-[5px] border-[1.5px] border-current text-[10px] font-bold ${glow}`} aria-hidden>
          TS
        </span>
      );
    case 'node':
      return (
        <span className={`relative inline-flex items-center justify-center w-6 h-6 ${glow}`} aria-hidden>
          <Hexagon className="absolute inset-0 w-6 h-6" />
          <span className="relative text-[8px] font-bold">JS</span>
        </span>
      );
    case 'systemDesign':
      return <Layers className={`w-6 h-6 ${glow}`} aria-hidden />;
    case 'ai':
      return <BrainCircuit className={`w-6 h-6 ${glow}`} aria-hidden />;
  }
}
