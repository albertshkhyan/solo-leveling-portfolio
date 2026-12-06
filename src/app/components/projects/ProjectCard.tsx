import { cancelFrame, frame, motion, useMotionValue } from 'motion/react';
import { Check, Monitor, Smartphone, type LucideIcon } from 'lucide-react';
import { forwardRef, useEffect } from 'react';
import type { Project, ProjectPlatform } from '@/types';
import { DeviceMockup } from './DeviceMockup';
import { ProjectPedestal } from './ProjectPedestal';
import { VIEW, bobAt, floatClock, platformIn } from './platform';

type ViewMode = 'business' | 'engineering';

const FRAME_HEIGHT = 402;
/** Where the platform under the card is, in the card's box. */
export const PLATFORM_BOX = platformIn(FRAME_HEIGHT);

/**
 * A card's design size (CSS px): its frame, floating above its platform. The carousel draws every
 * card at this size and scales it about `stand` (where its platform meets the ground): the one in
 * the middle to fit the screen, its neighbours smaller, all standing on one ground.
 */
export const CARD = {
  width: 320,
  frameHeight: FRAME_HEIGHT,
  device: { width: 288, height: 196 },
  stand: PLATFORM_BOX.stand,
} as const;
export const CARD_HEIGHT = Math.ceil(PLATFORM_BOX.bottom + 6);

/** The frame: its top corners cut deeper than its bottom ones. */
const FRAME = 'polygon(24px 0, calc(100% - 24px) 0, 100% 24px, 100% calc(100% - 14px), calc(100% - 14px) 100%, 14px 100%, 0 calc(100% - 14px), 0 24px)';

const PLATFORMS: { platform: ProjectPlatform; label: string; Icon: LucideIcon }[] = [
  { platform: 'mobile', label: 'Mobile App', Icon: Smartphone },
  { platform: 'web', label: 'Web App', Icon: Monitor },
];

/** The status on the platform's front: halfway down its face. */
const BADGE_Y = (PLATFORM_BOX.top + PLATFORM_BOX.radius * VIEW.sin + PLATFORM_BOX.bottom) / 2;

function businessTeaser(project: Project): string {
  const { revenueImpact, userGrowth } = project.businessMetrics;
  return revenueImpact || userGrowth || '';
}

interface ProjectCardProps {
  project: Project;
  viewMode: ViewMode;
  /** In the middle of the carousel: lit, and it opens the project (its devices can be chosen). */
  active: boolean;
  /** Its place in the carousel. */
  place: number;
  /** The middle card opens the project; a neighbour comes to the middle. */
  onSelect: () => void;
  /** Its button is in the tab order (the middle card's only). */
  focusable: boolean;
  /** Rising and falling above its platform (not when out of sight, nor for reduced motion). */
  floating: boolean;
  /** Its own phase in the rise and fall, shared with its platform's glow. */
  phase: number;
  /**
   * Its platform: drawn by the carousel's canvas (`live`, or `loading` until it is), or, where the
   * page cannot draw in 3D, a stone pedestal of its own (`css`).
   */
  platform: 'loading' | 'live' | 'css';
}

export const ProjectCard = forwardRef<HTMLButtonElement, ProjectCardProps>(function ProjectCard(
  { project, viewMode, active, place, onSelect, focusable, floating, phase, platform },
  ref
) {
  const c = project.glowColor;
  const Icon = project.icon;
  const lift = useMotionValue(0);
  useEffect(() => {
    if (!floating) return;
    // By the float clock: it holds still while a device is off its card, and goes on from there.
    const float = () => lift.set(-bobAt(floatClock.now(), phase));
    frame.update(float, true);
    return () => cancelFrame(float);
  }, [floating, phase, lift]);

  return (
    <div className="relative" data-platform={platform} style={{ width: CARD.width, height: CARD_HEIGHT }}>
      {platform === 'css' && (
        <div className="absolute inset-x-0" style={{ top: PLATFORM_BOX.top - 19 }}>
          <ProjectPedestal project={project} active={active} />
        </div>
      )}
      {platform !== 'css' && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute left-1/2 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[11px] font-bold uppercase tracking-[0.12em] transition-opacity duration-700 ${platform === 'live' ? 'opacity-100' : 'opacity-0'}`}
          style={{
            top: BADGE_Y - 12.5,
            height: 25,
            color: '#4ADE80',
            borderColor: 'rgba(74, 222, 128, 0.55)',
            background: 'rgba(4, 18, 12, 0.9)',
            boxShadow: '0 0 14px rgba(74, 222, 128, 0.25), inset 0 0 8px rgba(74, 222, 128, 0.12)',
          }}
        >
          <Check aria-hidden="true" size={13} strokeWidth={3} />
          Complete
        </span>
      )}

      {/* The frame, floating above its platform */}
      <motion.div className="absolute inset-x-0 top-0" style={{ height: CARD.frameHeight, y: lift }}>
        {/* The card's button, under the frame (which lets the pointer through, but for its devices) */}
        <button
          ref={ref}
          type="button"
          data-carousel="card"
          tabIndex={focusable ? 0 : -1}
          onClick={onSelect}
          aria-label={active ? `View details for ${project.name}, ${project.subtitle}` : `Show ${project.name}`}
          className="absolute inset-0 cursor-pointer rounded-[18px] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3BA4FF] focus-visible:ring-offset-4 focus-visible:ring-offset-[#0A0F1F]"
        />
        <div
          className="pointer-events-none relative h-full transition-[filter] duration-500"
          style={{ filter: `drop-shadow(0 0 ${active ? 16 : 7}px ${c}${active ? '99' : '55'})` }}
        >
          <span className="absolute inset-0" style={{ clipPath: FRAME, background: `linear-gradient(180deg, ${c} 0%, ${c}70 42%, ${c}d0 100%)` }} />
          <span
            className="absolute inset-[1.5px]"
            style={{
              clipPath: FRAME,
              background: `radial-gradient(100% 48% at 50% 0%, ${c}2e 0%, transparent 72%), radial-gradient(80% 30% at 50% 100%, ${c}24 0%, transparent 70%), linear-gradient(180deg, rgba(17, 23, 46, 0.97) 0%, rgba(8, 11, 24, 0.98) 100%)`,
            }}
          />
          <div className="relative flex h-full flex-col items-center px-4 pt-4 text-center">
            <div className="flex h-[26px] items-center gap-2">
              {PLATFORMS.filter(({ platform: p }) => project.platforms.includes(p)).map(({ platform: p, label, Icon: PlatformIcon }) => (
                <span
                  key={p}
                  className="flex h-[26px] items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-semibold text-[#E2E8F0]"
                  style={{ borderColor: `${c}99`, background: 'rgba(8, 12, 28, 0.85)', boxShadow: `0 0 10px ${c}33, inset 0 0 8px ${c}1f` }}
                >
                  <PlatformIcon size={13} color={c} strokeWidth={2.2} />
                  {label}
                </span>
              ))}
            </div>
            <div className="mt-2.5">
              <DeviceMockup project={project} width={CARD.device.width} height={CARD.device.height} interactive={active} place={place} />
            </div>
            <span className="mt-3 flex items-center gap-1.5 text-[9.5px] font-semibold uppercase tracking-[0.22em]" style={{ color: c }}>
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: c, boxShadow: `0 0 6px ${c}` }} />
              {project.tier}
            </span>
            <h3
              className="mt-1 font-carved text-[27px] font-normal leading-[1.15] text-white"
              style={{ textShadow: `0 2px 6px rgba(0, 0, 0, 0.7), 0 0 22px ${c}55` }}
            >
              {project.name}
            </h3>
            <p className="mt-1 line-clamp-1 text-[12.5px] font-medium text-[#CBD5E1]">{project.subtitle}</p>
            {viewMode === 'business' ? (
              <p className="mt-1 line-clamp-2 text-[11.5px] leading-[15px] text-[#94A3B8]">{businessTeaser(project)}</p>
            ) : (
              <div className="mt-1.5 flex flex-wrap justify-center gap-1">
                {project.stack.map((tech) => (
                  <span
                    key={tech}
                    className="rounded-[3px] border px-1.5 py-px text-[9px] font-semibold uppercase tracking-wide text-[#CBD5E1]"
                    style={{ borderColor: `${c}55`, background: `${c}14` }}
                  >
                    {tech}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
        {/* Its emblem, a seal on the frame's foot */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 flex -translate-x-1/2 items-center justify-center rounded-full"
          style={{
            top: CARD.frameHeight - 22,
            width: 44,
            height: 44,
            background: 'radial-gradient(circle, #121a30 0%, #070a14 100%)',
            boxShadow: `0 0 0 1.5px ${c}cc, 0 0 ${active ? 20 : 12}px ${c}${active ? 'aa' : '66'}, inset 0 0 12px ${c}55`,
          }}
        >
          <Icon size={21} color={c} strokeWidth={2} style={{ filter: `drop-shadow(0 0 5px ${c})` }} />
        </span>
      </motion.div>
    </div>
  );
});
