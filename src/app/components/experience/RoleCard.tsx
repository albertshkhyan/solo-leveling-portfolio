import { forwardRef, useId } from 'react';
import type { CareerRole } from '@/types';
import { TechLogo } from '../TechLogo';
import { cardStack } from './career';

/** A level's hexagon (point up), its number in it. `size`: its width (CSS px). */
export function LevelHex({ level, size }: { level: number; size: number }) {
  const id = useId();
  return (
    <span aria-hidden="true" className="relative block shrink-0" style={{ width: size, height: size * (104 / 92) }}>
      <svg viewBox="0 0 92 104" className="absolute inset-0 h-full w-full overflow-visible" style={{ filter: 'drop-shadow(0 0 7px rgba(139, 92, 246, 0.85)) drop-shadow(0 0 2px rgba(196, 181, 253, 0.8))' }}>
        <defs>
          <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0.3" y2="1">
            <stop offset="0" stopColor="#2A1F63" />
            <stop offset="1" stopColor="#0E0A26" />
          </linearGradient>
          <linearGradient id={`${id}-edge`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#EDE9FE" />
            <stop offset="0.45" stopColor="#A78BFA" />
            <stop offset="1" stopColor="#7C3AED" />
          </linearGradient>
        </defs>
        <polygon points="46,3 87,26.5 87,77.5 46,101 5,77.5 5,26.5" fill={`url(#${id}-fill)`} stroke={`url(#${id}-edge)`} strokeWidth="3" strokeLinejoin="round" />
        <polygon points="46,11 80,30.5 80,73.5 46,93 12,73.5 12,30.5" fill="none" stroke="rgba(196, 181, 253, 0.32)" strokeWidth="1.2" />
      </svg>
      <span className="absolute inset-0 flex items-baseline justify-center gap-[0.12em] pt-[30%] text-white" style={{ fontSize: size * 0.34 }}>
        <span className="text-[0.5em] font-medium italic text-[#E9E4FF]">Lv.</span>
        <span className="font-bold leading-none tracking-[-0.02em]" style={{ textShadow: '0 0 12px rgba(167, 139, 250, 0.9)' }}>
          {level}
        </span>
      </span>
    </span>
  );
}

/** A technology on a card: its logo and name. */
export function TechChip({ name, small }: { name: string; small?: boolean }) {
  return (
    <li
      className={`flex items-center gap-1.5 rounded-full border border-white/[0.09] bg-[#1A1640]/80 font-medium text-[#E2E8F0] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] ${small ? 'h-8 px-2.5 text-[12.5px]' : 'h-8 px-2.5 text-[12.5px] md:h-9 md:px-3 md:text-[13.5px]'}`}
    >
      <TechLogo name={name} size={small ? 15 : 17} />
      {name}
    </li>
  );
}

export interface RoleCardProps {
  role: CareerRole;
  level: number;
  /** In view: shown (it rises into place as it first comes into view). */
  shown: boolean;
  /** On a phone, set in from the left (every other card, so the path zigzags). */
  indent: boolean;
  /** Chosen: its details open. */
  onOpen: () => void;
}

/**
 * A role on the path: a panel of violet glass standing on its island (the stage draws the island
 * under it), its level in a hexagon on its corner with a line of light down to the island, its title,
 * company and period, and its first technologies. The whole card opens the role's details.
 */
export const RoleCard = forwardRef<HTMLDivElement, RoleCardProps>(function RoleCard({ role, level, shown, indent, onOpen }, ref) {
  const { shown: chips, more } = cardStack(role.techStack);
  return (
    <div
      ref={ref}
      className={`group relative w-[calc(100%-36px)] transition-[opacity,translate] duration-700 ease-out motion-reduce:transition-none ${indent ? 'ml-[30px]' : 'ml-[16px]'} md:w-[var(--w)] md:ml-[calc(var(--x)*100%_-_var(--w)/2)] md:[--w:min(600px,56%)] ${shown ? 'translate-y-0 opacity-100' : 'translate-y-6 opacity-0'}`}
    >
      {/* The light it casts on its island's top */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-[-6%] -bottom-[22px] h-[44px] rounded-[50%] opacity-75 mix-blend-screen transition-opacity duration-300 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100"
        style={{ background: 'radial-gradient(closest-side, rgba(196, 181, 253, 0.55), rgba(139, 92, 246, 0.22) 55%, transparent)' }}
      />

      <article className="relative rounded-[14px] border border-[#8B5CF6]/60 bg-[linear-gradient(165deg,rgba(30,23,70,0.95)_0%,rgba(16,12,40,0.96)_55%,rgba(12,10,32,0.97)_100%)] py-4 pl-[46px] pr-4 shadow-[0_0_0_1px_rgba(139,92,246,0.16),0_0_26px_rgba(139,92,246,0.32),inset_0_0_26px_rgba(139,92,246,0.1)] transition-[border-color,box-shadow,translate] duration-300 group-hover:-translate-y-[3px] group-hover:border-[#C4B5FD]/80 group-hover:shadow-[0_0_0_1px_rgba(167,139,250,0.3),0_0_40px_rgba(139,92,246,0.55),inset_0_0_30px_rgba(139,92,246,0.16)] has-[:focus-visible]:border-[#C4B5FD] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#3BA4FF] has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-[#0A0F1F] motion-reduce:group-hover:translate-y-0 md:py-5 md:pl-[70px] md:pr-6">
        {/* Light along its top and its foot */}
        <span aria-hidden="true" className="pointer-events-none absolute inset-x-6 -top-px h-px bg-[linear-gradient(90deg,transparent,rgba(221,214,254,0.85),transparent)]" />
        <span aria-hidden="true" className="pointer-events-none absolute inset-x-3 -bottom-px h-[2px] bg-[linear-gradient(90deg,rgba(167,139,250,0.2),rgba(233,213,255,0.95)_30%,rgba(196,181,253,0.9)_70%,rgba(167,139,250,0.2))] blur-[0.5px]" />

        {/* Its level, on its corner, and the line of light down to its island */}
        <span aria-hidden="true" className="pointer-events-none absolute -left-[30px] -top-[18px] md:-left-[46px] md:-top-[24px]">
          <span className="md:hidden">
            <LevelHex level={level} size={60} />
          </span>
          <span className="hidden md:block">
            <LevelHex level={level} size={92} />
          </span>
        </span>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-[16px] left-0 top-[50px] w-[2px] -translate-x-1/2 bg-[linear-gradient(180deg,#EDE9FE,#A78BFA_40%,#8B5CF6)] shadow-[0_0_8px_rgba(167,139,250,0.9)] md:top-[80px]"
        />
        <span aria-hidden="true" className="pointer-events-none absolute -bottom-[21px] left-0 h-[10px] w-[10px] -translate-x-1/2 rotate-45 border border-[#EDE9FE] bg-[#A78BFA] shadow-[0_0_10px_rgba(196,181,253,1)]" />

        <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="min-w-0">
            <h3 className="text-[19px] font-semibold leading-tight tracking-[-0.01em] text-white md:text-[24px]">
              <span className="sr-only">Level {level}: </span>
              <button
                type="button"
                onClick={onOpen}
                className="text-left after:absolute after:inset-0 after:rounded-[14px] after:content-[''] focus:outline-none"
              >
                {role.title}
                <span className="sr-only"> (details)</span>
              </button>
            </h3>
            {role.company && <p className="mt-1 text-[15px] font-medium text-[#4DA3FF] md:text-[17px]">{role.company}</p>}
          </div>
          <p className="shrink-0 text-[13px] text-[#CBD2E3] sm:pt-1 md:text-[14.5px]">{role.period}</p>
        </div>

        {chips.length > 0 && (
          <ul aria-label="Tech stack" className="mt-3 flex flex-wrap gap-1.5 md:mt-4 md:gap-2">
            {chips.map((name) => (
              <TechChip key={name} name={name} />
            ))}
            {more > 0 && (
              <li className="flex h-8 items-center rounded-full border border-[#A78BFA]/30 bg-[#1A1640]/80 px-3 text-[12.5px] font-semibold text-[#C4B5FD] md:h-9 md:text-[13.5px]">
                <span aria-hidden="true">+{more}</span>
                <span className="sr-only">and {more} more</span>
              </li>
            )}
          </ul>
        )}
      </article>
    </div>
  );
});
