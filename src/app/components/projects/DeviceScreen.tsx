import { Lock } from 'lucide-react';
import type { CSSProperties } from 'react';
import type { Project } from '@/types';
import { SCREEN_SIZE } from './devices';

/**
 * What a project's device shows: its own screen, drawn from its data (its emblem as the app icon, its
 * name, its colour; for a site with a demo, its address) and the outline of a page or an app
 * around them. It is not a screenshot of the product. Laid out at SCREEN_SIZE and warped onto the
 * device's glass by DeviceMockup.
 */

/** Its colour mixed into the screens' near-black, `share` of it (0..100). */
export const tint = (color: string, share: number) => `color-mix(in srgb, ${color} ${share}%, #070b18)`;

/** A bar of placeholder text. */
function Bar({ width, height = 6, opacity = 0.18, style }: { width: number | string; height?: number; opacity?: number; style?: CSSProperties }) {
  return <span className="block rounded-full" style={{ width, height, background: `rgba(226, 232, 240, ${opacity})`, ...style }} />;
}

/** The project's emblem as an app icon. */
export function AppIcon({ project, size }: { project: Project; size: number }) {
  const Icon = project.icon;
  const c = project.glowColor;
  return (
    <span
      className="relative flex items-center justify-center flex-shrink-0"
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.26,
        background: `linear-gradient(145deg, ${c} 0%, ${tint(c, 55)} 100%)`,
        boxShadow: `0 0 ${size * 0.5}px ${c}66, inset 0 1px 0 rgba(255, 255, 255, 0.35)`,
      }}
    >
      <Icon size={size * 0.54} color="#ffffff" strokeWidth={2.2} />
    </span>
  );
}

/** The site's address, for a project with a live demo. */
export function hostOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

/** Light across the glass. */
const GLARE = 'linear-gradient(118deg, rgba(255, 255, 255, 0.13) 0%, rgba(255, 255, 255, 0.04) 28%, transparent 46%)';

/** A web app in a browser: the address bar, its emblem, name and line, and the outline of a page. */
export function LaptopScreen({ project }: { project: Project }) {
  const c = project.glowColor;
  const host = hostOf(project.demo);
  const { width, height } = SCREEN_SIZE.laptop;
  return (
    <div className="absolute inset-0 overflow-hidden bg-black text-left select-none" style={{ width, height }}>
      {/* The display, inside its bezel */}
      <div
        className="absolute overflow-hidden"
        style={{
          left: 9,
          right: 9,
          top: 12,
          bottom: 8,
          borderRadius: 3,
          background: `radial-gradient(110% 85% at 25% 0%, ${c}45 0%, transparent 60%), linear-gradient(180deg, ${tint(c, 14)} 0%, #070b18 100%)`,
        }}
      >
        <div
          className="flex items-center gap-[5px] px-3"
          style={{ height: 26, background: 'rgba(255, 255, 255, 0.05)', borderBottom: '1px solid rgba(255, 255, 255, 0.07)' }}
        >
          {[0, 1, 2].map((i) => (
            <span key={i} className="rounded-full" style={{ width: 7, height: 7, background: 'rgba(255, 255, 255, 0.22)' }} />
          ))}
          <span
            className="mx-auto flex items-center justify-center gap-1.5 rounded-full"
            style={{ height: 15, width: 190, background: 'rgba(255, 255, 255, 0.08)', color: '#CBD5E1', fontSize: 9, letterSpacing: '0.02em' }}
          >
            <Lock size={8} strokeWidth={2.5} />
            {host ?? project.name}
          </span>
          <span style={{ width: 27 }} />
        </div>
        <div className="flex" style={{ padding: '22px 22px 0', gap: 18 }}>
          <div className="min-w-0" style={{ flex: '1 1 0' }}>
            <AppIcon project={project} size={42} />
            <div className="font-carved" style={{ marginTop: 12, fontSize: 31, lineHeight: 1.05, color: '#FFFFFF' }}>
              {project.name}
            </div>
            <div style={{ marginTop: 7, fontSize: 12, lineHeight: 1.35, color: '#CBD5E1' }}>{project.subtitle}</div>
            <div className="flex flex-col gap-[6px]" style={{ marginTop: 14 }}>
              <Bar width="92%" opacity={0.13} />
              <Bar width="70%" opacity={0.13} />
            </div>
            <div className="flex gap-2" style={{ marginTop: 16 }}>
              <span className="rounded-full" style={{ width: 78, height: 20, background: `linear-gradient(90deg, ${c}, ${tint(c, 70)})`, boxShadow: `0 0 14px ${c}66` }} />
              <span className="rounded-full" style={{ width: 60, height: 20, border: '1px solid rgba(255, 255, 255, 0.2)' }} />
            </div>
          </div>
          <div className="grid grid-cols-2 flex-shrink-0" style={{ width: 196, gap: 9 }}>
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="flex flex-col justify-end gap-[5px]"
                style={{
                  height: 92,
                  padding: 9,
                  borderRadius: 9,
                  border: '1px solid rgba(255, 255, 255, 0.07)',
                  background: `linear-gradient(150deg, ${c}${i === 0 ? '55' : '26'} 0%, rgba(255, 255, 255, 0.03) 75%)`,
                }}
              >
                <Bar width="75%" opacity={0.3} />
                <Bar width="45%" opacity={0.16} />
              </div>
            ))}
          </div>
        </div>
      </div>
      {/* The camera's notch */}
      <span className="absolute left-1/2 -translate-x-1/2 bg-black" style={{ top: 0, width: 62, height: 18, borderRadius: '0 0 7px 7px' }} />
      <span className="absolute inset-0 pointer-events-none" style={{ background: GLARE }} />
    </div>
  );
}

export type PhoneScreenView = 'launch' | 'home';

/** The phone's glass's corners (scripts/blender/devices.py: radius 0.13 of the model's 0.83 × 1.82 glass), in its screen's px. */
export const GLASS_RADIUS = 34;

/** A mobile app: its launch screen (emblem and name), or the outline of its home screen. */
export function PhoneScreen({ project, view }: { project: Project; view: PhoneScreenView }) {
  const c = project.glowColor;
  const { width, height } = SCREEN_SIZE.phone;
  return (
    // Rounded as its glass is, so no corner of it shows past the phone's frame
    <div className="absolute inset-0 overflow-hidden bg-black text-left select-none" style={{ width, height, borderRadius: GLASS_RADIUS }}>
      <div
        className="absolute inset-0 overflow-hidden"
        style={{
          borderRadius: GLASS_RADIUS,
          background:
            view === 'launch'
              ? `radial-gradient(85% 45% at 50% 42%, ${c}5c 0%, transparent 70%), linear-gradient(180deg, ${tint(c, 16)} 0%, #060914 100%)`
              : `linear-gradient(180deg, ${tint(c, 12)} 0%, #070b18 60%)`,
        }}
      >
        {view === 'launch' ? <Launch project={project} /> : <Home project={project} />}
        <span className="absolute left-1/2 -translate-x-1/2 rounded-full" style={{ bottom: 8, width: 74, height: 4, background: 'rgba(255, 255, 255, 0.75)' }} />
      </div>
      {/* The camera's island */}
      <span className="absolute left-1/2 -translate-x-1/2 rounded-full bg-black" style={{ top: 11, width: 66, height: 19 }} />
      <span className="absolute inset-0 pointer-events-none" style={{ background: GLARE, borderRadius: GLASS_RADIUS }} />
    </div>
  );
}

function Launch({ project }: { project: Project }) {
  const c = project.glowColor;
  return (
    <div className="absolute inset-x-0 flex flex-col items-center text-center" style={{ top: 150, padding: '0 18px' }}>
      <AppIcon project={project} size={80} />
      <div className="font-carved" style={{ marginTop: 18, fontSize: 25, lineHeight: 1.1, color: '#FFFFFF' }}>
        {project.name}
      </div>
      <div style={{ marginTop: 7, fontSize: 11, lineHeight: 1.35, color: '#CBD5E1' }}>{project.subtitle}</div>
      <span className="relative mt-[120px] block overflow-hidden rounded-full" style={{ width: 70, height: 3, background: 'rgba(255, 255, 255, 0.15)' }}>
        <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: '45%', background: c, boxShadow: `0 0 8px ${c}` }} />
      </span>
    </div>
  );
}

function Home({ project }: { project: Project }) {
  const c = project.glowColor;
  return (
    <div className="absolute inset-0" style={{ padding: '46px 15px 0' }}>
      <div className="flex items-center justify-between">
        <div className="min-w-0">
          <div className="font-carved truncate" style={{ fontSize: 19, lineHeight: 1.1, color: '#FFFFFF' }}>
            {project.name}
          </div>
          <Bar width={64} height={5} opacity={0.2} style={{ marginTop: 6 }} />
        </div>
        <span className="rounded-full flex-shrink-0" style={{ width: 28, height: 28, background: `linear-gradient(145deg, ${c}, ${tint(c, 50)})` }} />
      </div>
      <div
        className="flex flex-col justify-between"
        style={{
          marginTop: 16,
          height: 120,
          padding: 13,
          borderRadius: 18,
          background: `linear-gradient(145deg, ${c} 0%, ${tint(c, 45)} 100%)`,
          boxShadow: `0 8px 24px ${c}44`,
        }}
      >
        <AppIcon project={project} size={34} />
        <div className="flex flex-col gap-[6px]">
          <Bar width="70%" height={7} opacity={0.8} />
          <Bar width="45%" height={6} opacity={0.5} />
        </div>
      </div>
      <Bar width={76} height={7} opacity={0.3} style={{ marginTop: 20 }} />
      <div className="flex flex-col" style={{ marginTop: 12, gap: 12 }}>
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-3" style={{ padding: 9, borderRadius: 13, background: 'rgba(255, 255, 255, 0.05)' }}>
            <span className="rounded-full flex-shrink-0" style={{ width: 30, height: 30, background: `${c}${i === 0 ? '88' : '44'}` }} />
            <div className="flex flex-1 flex-col gap-[6px]">
              <Bar width="80%" opacity={0.28} />
              <Bar width="50%" opacity={0.14} />
            </div>
          </div>
        ))}
      </div>
      <div className="absolute inset-x-0 flex justify-around" style={{ bottom: 26, padding: '0 22px' }}>
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="rounded-full" style={{ width: 18, height: 18, background: i === 0 ? c : 'rgba(255, 255, 255, 0.16)' }} />
        ))}
      </div>
    </div>
  );
}
