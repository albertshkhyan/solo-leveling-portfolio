import { Check } from 'lucide-react';
import type { Project } from '@/types';

/** The pedestal's height (design px), and how far up into the card's frame its top reaches. */
export const PEDESTAL = { height: 112, overlap: 22 } as const;

/**
 * The stone a project's card stands on: a plinth whose top catches the card's light, its emblem
 * glowing on the front, and its status at its foot.
 */
export function ProjectPedestal({ project, active }: { project: Project; active: boolean }) {
  const Icon = project.icon;
  const c = project.glowColor;
  return (
    <div aria-hidden="true" className="relative pointer-events-none" style={{ height: PEDESTAL.height, marginTop: -PEDESTAL.overlap }}>
      {/* Light pooled on the ground under it */}
      <span
        className="absolute left-1/2 -translate-x-1/2 rounded-[50%]"
        style={{ bottom: 6, width: 360, height: 50, background: `radial-gradient(closest-side, ${c}${active ? '66' : '3d'}, transparent)`, filter: 'blur(4px)' }}
      />
      {/* The plinth: wider at its foot, its faces lit from above */}
      <span
        className="absolute left-1/2 -translate-x-1/2"
        style={{
          top: 18,
          width: 318,
          height: 74,
          clipPath: 'polygon(5% 0, 95% 0, 100% 72%, 93% 100%, 7% 100%, 0 72%)',
          background: 'linear-gradient(180deg, #3a4254 0%, #1d2230 34%, #10131c 70%, #090b12 100%)',
        }}
      />
      {/* A seam across its face */}
      <span
        className="absolute left-1/2 -translate-x-1/2"
        style={{ top: 70, width: 300, height: 1, background: 'linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.08), transparent)' }}
      />
      {/* Its top, where the card stands */}
      <span
        className="absolute left-1/2 -translate-x-1/2 rounded-[50%]"
        style={{
          top: 0,
          width: 296,
          height: 38,
          background: 'radial-gradient(ellipse at 50% 30%, #4b5468 0%, #282e3d 52%, #151922 100%)',
          boxShadow: `0 0 0 1.5px ${c}${active ? 'cc' : '88'}, 0 0 ${active ? 22 : 12}px ${c}${active ? '88' : '44'}, inset 0 -8px 14px rgba(0, 0, 0, 0.55)`,
        }}
      />
      {/* The emblem on its front */}
      <span
        className="absolute left-1/2 -translate-x-1/2 flex items-center justify-center rounded-full"
        style={{
          top: 34,
          width: 48,
          height: 48,
          background: 'radial-gradient(circle, #121a30 0%, #070a14 100%)',
          boxShadow: `0 0 0 1.5px ${c}cc, 0 0 ${active ? 20 : 12}px ${c}${active ? 'aa' : '66'}, inset 0 0 12px ${c}55`,
        }}
      >
        <Icon size={23} color={c} strokeWidth={2} style={{ filter: `drop-shadow(0 0 5px ${c})` }} />
      </span>
      {/* Its status */}
      <span
        className="absolute left-1/2 -translate-x-1/2 flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[11px] font-bold uppercase tracking-[0.12em]"
        style={{
          bottom: 4,
          height: 25,
          color: '#4ADE80',
          borderColor: 'rgba(74, 222, 128, 0.55)',
          background: 'rgba(4, 18, 12, 0.88)',
          boxShadow: '0 0 14px rgba(74, 222, 128, 0.25), inset 0 0 8px rgba(74, 222, 128, 0.12)',
        }}
      >
        <Check size={13} strokeWidth={3} />
        Complete
      </span>
    </div>
  );
}
