import { ExternalLink } from 'lucide-react';
import { motion } from 'motion/react';
import { Suspense, lazy, useEffect, useState, type ReactNode } from 'react';
import { isVideo, mediaUrl } from '@/data/projectPreviews';
import { DISPLAY_INSET, SCREEN_SIZE } from './devices';
import { GLASS_RADIUS, LaptopScreen, PhoneScreen } from './DeviceScreen';
import type { FocusSession } from './focus';

/** The demos: loaded when a device is first pointed at or chosen. */
const loadDemos = () => import('./demos');
const WebDemo = lazy(() => loadDemos().then((m) => ({ default: m.WebDemo })));
const PhoneDemo = lazy(() => loadDemos().then((m) => ({ default: m.PhoneDemo })));
export const preloadDemos = () => void loadDemos();

/**
 * What a device's screen shows before the viewer, laid out at its design size and warped onto its
 * glass (by FocusStage, or flat without 3D): the card's own screen as the device flies (the same as
 * its picture showed, scaled up: `--s`), then, once it has arrived, its preview (its demo, a loop,
 * the live site in a frame, or a video playing on the glass beneath, seen through it).
 */

interface FrameProps {
  width: number;
  children: ReactNode;
  /** Its display left clear: a video plays on the glass beneath. */
  clear?: boolean;
}

/** The laptop's display inside its bezel, and its camera's notch, as LaptopScreen draws them (its 490 px wide). */
function LaptopFrame({ width, children, clear = false }: FrameProps) {
  const s = width / SCREEN_SIZE.laptop.width;
  const inset = DISPLAY_INSET.laptop;
  const display = { left: inset.left * s, right: inset.right * s, top: inset.top * s, bottom: inset.bottom * s, borderRadius: 3 * s };
  return (
    <div className="absolute inset-0">
      {/* The bezel about the display (a ring, so a video beneath shows through the display) */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{ borderStyle: 'solid', borderColor: '#000', borderWidth: `${display.top}px ${display.right}px ${display.bottom}px ${display.left}px` }}
      />
      <div className={`absolute overflow-hidden ${clear ? '' : 'bg-[#070b18]'}`} style={display}>
        {children}
      </div>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 -translate-x-1/2 bg-black"
        style={{ top: 0, width: 62 * s, height: 18 * s, borderRadius: `0 0 ${7 * s}px ${7 * s}px` }}
      />
    </div>
  );
}

/** The phone's glass (its rounded corners), its camera's island and its home bar, as PhoneScreen draws them (its 220 px wide). */
function PhoneFrame({ width, children, clear = false }: FrameProps) {
  const s = width / SCREEN_SIZE.phone.width;
  return (
    <div className={`absolute inset-0 overflow-hidden ${clear ? '' : 'bg-black'}`} style={{ borderRadius: GLASS_RADIUS * s }}>
      {children}
      <span aria-hidden="true" className="pointer-events-none absolute left-1/2 -translate-x-1/2 rounded-full bg-black" style={{ top: 11 * s, width: 66 * s, height: 19 * s }} />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 -translate-x-1/2 rounded-full"
        style={{ bottom: 8 * s, width: 74 * s, height: 4 * s, background: 'rgba(255, 255, 255, 0.75)' }}
      />
    </div>
  );
}

/** The live site in a frame, if it allows that; if it has not loaded in a while, `fallback` instead. A link opens it either way (the caption's). */
function FramedSite({ src, title, fallback }: { src: string; title: string; fallback: ReactNode }) {
  const [state, setState] = useState<'loading' | 'loaded' | 'failed'>('loading');
  useEffect(() => {
    const id = window.setTimeout(() => setState((s) => (s === 'loading' ? 'failed' : s)), 8000);
    return () => window.clearTimeout(id);
  }, []);
  if (state === 'failed') return <>{fallback}</>;
  return (
    <iframe
      src={src}
      title={title}
      className="absolute inset-0 h-full w-full border-0 bg-white"
      loading="lazy"
      referrerPolicy="no-referrer"
      sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
      onLoad={() => setState('loaded')}
      onError={() => setState('failed')}
    />
  );
}

function Loading() {
  return (
    <div className="absolute inset-0 flex items-center justify-center">
      <span className="h-6 w-6 animate-spin rounded-full border-2 border-white/15 border-t-white/70" />
    </div>
  );
}

interface LiveProps {
  session: FocusSession;
  width: number;
  height: number;
}

/** The preview, once the device has arrived. */
function Live({ session, width, height }: LiveProps) {
  const { project, kind, media } = session;
  const Frame = kind === 'laptop' ? LaptopFrame : PhoneFrame;
  const demo = (
    <Suspense fallback={<Loading />}>{kind === 'laptop' ? <WebDemo project={project} /> : <PhoneDemo project={project} />}</Suspense>
  );
  switch (media.kind) {
    case 'interactive':
      return (
        <Frame width={width}>
          <div className="absolute inset-0" style={{ containerType: 'inline-size' }}>
            {demo}
          </div>
        </Frame>
      );
    case 'video':
      // Played on the glass itself (FocusStage); the frame is drawn over it, the display left clear.
      return <Frame width={width} clear>{null}</Frame>;
    case 'animated':
      if (!isVideo(media.src)) {
        return (
          <Frame width={width}>
            <img src={mediaUrl(media.src)} alt={media.alt} className="absolute inset-0 h-full w-full object-cover" draggable={false} />
          </Frame>
        );
      }
      // A loop on the glass; or, as a framed site's fallback (which has no video on the glass), here.
      return session.video ? (
        <Frame width={width} clear>
          {null}
        </Frame>
      ) : (
        <Frame width={width}>
          <video src={mediaUrl(media.src)} aria-label={media.alt} className="absolute inset-0 h-full w-full object-cover" autoPlay muted loop playsInline />
        </Frame>
      );
    case 'iframe':
      return (
        <Frame width={width}>
          <FramedSite src={media.src} title={media.title} fallback={<Live session={{ ...session, media: media.fallback }} width={width} height={height} />} />
        </Frame>
      );
  }
}

interface FocusScreenProps {
  session: FocusSession;
  /** Its design size, once known. */
  design: { width: number; height: number } | null;
  /** The device has arrived: its preview shows. */
  live: boolean;
  /** Its preview stays (fading out) as the device goes back; it is made only once the device has arrived. */
  kept: boolean;
}

export function FocusScreen({ session, design, live, kept }: FocusScreenProps) {
  const size = SCREEN_SIZE[session.kind];
  return (
    <>
      {/* The card's screen, scaled up (FocusStage sets --s) */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 transition-opacity duration-[260ms] ease-out" style={{ opacity: live ? 0 : 1 }}>
        <div className="absolute left-0 top-0 origin-top-left" style={{ width: size.width, height: size.height, transform: 'scale(var(--s, 1))' }}>
          {session.kind === 'laptop' ? <LaptopScreen project={session.project} /> : <PhoneScreen project={session.project} view={session.view} />}
        </div>
      </div>
      {design && (live || kept) && (
        <motion.div
          className="absolute inset-0"
          initial={{ opacity: 0 }}
          animate={{ opacity: live ? 1 : 0 }}
          transition={{ duration: live ? 0.26 : 0.16, ease: 'easeOut' }}
        >
          <Live session={session} width={design.width} height={design.height} />
        </motion.div>
      )}
    </>
  );
}

/** The site, opened in a tab (for a project with one): the caption's link. */
export function SiteLink({ href, label = 'Open live site' }: { href: string; label?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-[12px] font-semibold text-[#E2E8F0] transition-colors hover:border-white/35 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3BA4FF]"
    >
      {label}
      <ExternalLink size={13} strokeWidth={2.2} aria-hidden="true" />
    </a>
  );
}
