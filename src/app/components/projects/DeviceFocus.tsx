import { MousePointerClick, Pause, Play, RotateCcw, X } from 'lucide-react';
import { AnimatePresence, motion, useTransform } from 'motion/react';
import {
  Suspense,
  lazy,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import type { PreviewMedia } from '@/data/projectPreviews';
import { ErrorBoundary } from '../ErrorBoundary';
import { SCREEN_SIZE, glassDepth, type DeviceKind } from './devices';
import { DevicePicture } from './DeviceMockup';
import { AppIcon } from './DeviceScreen';
import type { FocusSession } from './focus';
import { flatScreen, screenDesign } from './focusLayout';
import type { ViewRect } from './focusPose';
import { FocusScreen, SiteLink } from './FocusScreen';
import type { FocusController, VideoState } from './useFocusController';

/**
 * The view of a device brought before the viewer (useFocusController runs it), over the whole page:
 * the page dimmed and blurred behind it, the device itself (FocusStage's canvas), its screen laid on
 * its glass, the close button and its caption; and the hint by a device that can be chosen.
 */

const FocusStage = lazy(() => import('./FocusStage'));

/** Where the stage cannot draw: says so (the screen is then shown flat). */
function StageFailed({ onFail }: { onFail: () => void }) {
  useEffect(() => onFail(), [onFail]);
  return null;
}

/** The page's size (CSS px), for the flat screen. */
function useViewportSize() {
  const measure = () => ({ width: document.documentElement.clientWidth, height: document.documentElement.clientHeight });
  const [size, setSize] = useState(measure);
  useEffect(() => {
    const onResize = () => setSize(measure());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return size;
}

const MEDIA_LABEL: Record<PreviewMedia['kind'], string> = {
  interactive: 'Interactive preview (illustrative)',
  video: 'Recorded demo',
  animated: 'Preview loop',
  iframe: 'Live site',
};

const KIND_LABEL: Record<DeviceKind, string> = { laptop: 'Web app', phone: 'Mobile app' };

function Spinner({ rect }: { rect: ViewRect }) {
  return (
    <span
      aria-hidden="true"
      className="absolute h-7 w-7 animate-spin rounded-full border-2 border-white/15 border-t-white/80"
      style={{ left: rect.left + rect.width / 2 - 14, top: rect.top + rect.height / 2 - 14 }}
    />
  );
}

interface VideoControlsProps {
  video: VideoState;
  play: () => void;
  pause: () => void;
  replay: () => void;
}

function VideoControls({ video, play, pause, replay }: VideoControlsProps) {
  const button =
    'flex h-9 items-center gap-1.5 rounded-full border border-white/15 px-3 text-[12px] font-semibold text-[#E2E8F0] transition-colors hover:border-white/35 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3BA4FF]';
  return (
    <div className="flex items-center gap-2">
      {video === 'playing' ? (
        <button type="button" className={button} onClick={pause} aria-label="Pause the recording">
          <Pause size={14} aria-hidden="true" /> Pause
        </button>
      ) : (
        <button type="button" className={button} onClick={play} aria-label="Play the recording" disabled={video === 'ended'}>
          <Play size={14} aria-hidden="true" /> Play
        </button>
      )}
      <button type="button" className={button} onClick={replay} aria-label="Play the recording from the start">
        <RotateCcw size={14} aria-hidden="true" /> Replay
      </button>
    </div>
  );
}

/**
 * What stood in front of the chosen device on its card (the phone before the laptop, or the other
 * phone), drawn where the card showed it, over the device: the stage shows each one only while the
 * device is still farther away than it, so the device leaves its card from behind it, and comes back.
 */
function FrontCover({ session, setCover }: { session: FocusSession; setCover: (el: HTMLDivElement | null) => void }) {
  const { layers } = session.set;
  const chosen = session.target.layer;
  const { left, top, width, height } = session.rect;
  if (chosen >= layers.length - 1) return null;
  return (
    <div ref={setCover} aria-hidden="true" className="pointer-events-none absolute" style={{ left, top, width, height }}>
      {layers.map((layer, i) =>
        i > chosen ? (
          <div key={i} data-depth={glassDepth(layer)} className="absolute inset-0" style={{ visibility: 'hidden' }}>
            <DevicePicture project={session.project} layer={layer} front={i === layers.length - 1} width={width} height={height} />
          </div>
        ) : null
      )}
    </div>
  );
}

/**
 * The view before the viewer, over the whole page (a portal): the page dimmed and blurred behind;
 * the device (FocusStage's canvas); its screen, laid on its glass; the close button and its caption.
 * The stage is mounted once warmed and stays (hidden) between devices, so the next one starts at once.
 */
export function DeviceFocusOverlay({ focus }: { focus: FocusController }) {
  const {
    session, state, noStage, warmed, fades, ready, design: stageDesign, shown, arrived, videoShown, progress, veil, stage, videoMix, hits, select, dismiss, fail,
    screen, setCover, cover, onApi, onReady, onPlan, onShown, setScreen, video, play, pause, replay,
  } = focus;
  const phase = state.phase;
  const titleId = useId();
  const close = useRef<HTMLButtonElement>(null);
  const viewport = useViewportSize();
  const dim = useTransform(() => progress.get() * veil.get());
  const shownOpacity = useTransform(() => stage.get() * veil.get());

  // Focus on the close button as the view opens (the page behind is inert).
  const open = session !== null;
  useEffect(() => {
    if (open) close.current?.focus({ preventScroll: true });
  }, [open]);

  // The pointer over the backdrop: on the device, or beside it (a click there closes the view).
  const pending = useRef(0);
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || pending.current) return;
    const el = e.currentTarget;
    const { clientX: x, clientY: y } = e;
    pending.current = requestAnimationFrame(() => {
      pending.current = 0;
      const on = hits(x, y);
      el.style.cursor = on ? (latestPhase.current === 'returning' ? 'pointer' : 'default') : 'zoom-out';
    });
  };
  const latestPhase = useRef(phase);
  useEffect(() => {
    latestPhase.current = phase;
  }, [phase]);
  useEffect(() => () => cancelAnimationFrame(pending.current), []);

  const onBackdropClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!session) return;
    if (hits(e.clientX, e.clientY)) {
      // On the device: have it again if it is going back; else nothing.
      if (phase === 'returning') select(session.target, session.tilt);
      return;
    }
    dismiss();
  };

  if (!session && !warmed) return null;

  const live = phase === 'focused' && session !== null && (!session.video || videoShown === session.id);
  const kept = session !== null && arrived === session.id;
  const drawn = session !== null && (noStage || shown === session.id);

  // The screen: on the glass (the stage places it each frame), or flat, in a bezel of its own.
  let screenStyle: CSSProperties | undefined;
  let bezel: { rect: ViewRect; radius: number } | null = null;
  let design = stageDesign;
  if (session && noStage) {
    const rect = flatScreen(session.kind, viewport.width, viewport.height);
    design = screenDesign(session.kind, rect);
    const k = rect.width / design.width;
    screenStyle = {
      width: design.width,
      height: design.height,
      transform: `translate(${rect.left}px, ${rect.top}px) scale(${k})`,
      ['--s' as string]: design.width / SCREEN_SIZE[session.kind].width,
    };
    const pad = session.kind === 'phone' ? rect.width * 0.045 : rect.width * 0.018;
    bezel = {
      rect: { left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 },
      radius: session.kind === 'phone' ? (34 * rect.width) / SCREEN_SIZE.phone.width + pad : 12,
    };
  }

  const stopKeys = (e: ReactKeyboardEvent) => e.stopPropagation();

  return createPortal(
    <div
      className="fixed inset-0 z-[200]"
      style={{ visibility: session ? 'visible' : 'hidden', pointerEvents: session ? 'auto' : 'none' }}
      role={session ? 'dialog' : undefined}
      aria-modal={session ? true : undefined}
      aria-labelledby={session ? titleId : undefined}
      aria-hidden={session ? undefined : true}
      data-focus-phase={phase}
      data-focus-ready={ready || undefined}
      // Keys pressed in the view are its own: they do not reach the carousel (a portal's events bubble to it).
      onKeyDown={stopKeys}
    >
      {session && (
        <motion.div
          className="absolute inset-0 touch-none bg-[rgba(3,5,14,0.6)] backdrop-blur-[6px]"
          style={{ opacity: dim }}
          onClick={onBackdropClick}
          onPointerMove={onPointerMove}
        />
      )}

      {!noStage && warmed && (
        <motion.div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ opacity: shownOpacity }}>
          <ErrorBoundary fallback={<StageFailed onFail={fail} />}>
            <Suspense fallback={null}>
              <FocusStage
                session={session}
                progress={progress}
                screen={screen}
                cover={cover}
                onApi={onApi}
                video={session?.video ?? null}
                videoMix={videoMix}
                onReady={onReady}
                onPlan={onPlan}
                onShown={onShown}
              />
            </Suspense>
          </ErrorBoundary>
        </motion.div>
      )}

      {session && bezel && (
        <motion.div
          aria-hidden="true"
          className="absolute bg-[#05070d] shadow-[0_30px_90px_rgba(0,0,0,0.65),0_0_0_1px_rgba(255,255,255,0.08)]"
          style={{ ...bezel.rect, borderRadius: bezel.radius, opacity: veil }}
        />
      )}

      {session && (
        <motion.div className="absolute left-0 top-0" style={{ opacity: noStage ? veil : shownOpacity, visibility: drawn ? 'visible' : 'hidden' }}>
          <div
            ref={setScreen}
            className="absolute left-0 top-0 origin-top-left"
            style={{ ...screenStyle, pointerEvents: live ? 'auto' : 'none' }}
          >
            <FocusScreen session={session} design={design} live={live} kept={kept} />
          </div>
        </motion.div>
      )}

      {session && !noStage && !fades && <FrontCover session={session} setCover={setCover} />}

      {session && !drawn && <Spinner rect={session.rect} />}

      {session && (
        <>
          <motion.button
            ref={close}
            type="button"
            onClick={dismiss}
            aria-label="Close the preview and go back to the projects"
            className="absolute right-3 top-3 flex h-11 items-center gap-2 rounded-full border border-white/15 bg-[rgba(8,11,24,0.78)] px-3 text-[13px] font-semibold text-[#E2E8F0] backdrop-blur transition-colors hover:border-white/35 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3BA4FF] sm:right-6 sm:top-5 sm:px-4"
            initial={{ opacity: 0 }}
            animate={{ opacity: phase === 'returning' ? 0 : 1 }}
            transition={{ duration: fades ? 0.2 : 0.3, delay: phase === 'approaching' && !fades ? 0.15 : 0 }}
          >
            <X size={18} strokeWidth={2.2} aria-hidden="true" />
            <span className="hidden sm:inline">Close</span>
          </motion.button>

          <motion.div
            className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center px-3 pb-4 sm:pb-7"
            initial={{ opacity: 0, y: 10 }}
            animate={phase === 'focused' ? { opacity: 1, y: 0 } : { opacity: 0, y: 10 }}
            transition={{ duration: phase === 'focused' ? 0.32 : 0.16, ease: 'easeOut' }}
          >
            <div className="pointer-events-auto flex max-w-[min(94vw,760px)] flex-wrap items-center justify-center gap-x-4 gap-y-2 rounded-2xl border border-white/10 bg-[rgba(8,11,24,0.8)] px-4 py-2.5 shadow-[0_12px_40px_rgba(0,0,0,0.45)] backdrop-blur">
              <div className="flex min-w-0 items-center gap-3">
                <AppIcon project={session.project} size={30} />
                <div className="min-w-0 text-left">
                  <p id={titleId} className="truncate text-[14px] font-semibold leading-tight text-white">
                    {session.project.name} · {KIND_LABEL[session.kind]}
                  </p>
                  <p className="truncate text-[11.5px] leading-tight text-[#94A3B8]">{MEDIA_LABEL[session.media.kind]}</p>
                </div>
              </div>
              {session.video && session.media.kind === 'video' && <VideoControls video={video} play={play} pause={pause} replay={replay} />}
              {session.kind === 'laptop' && session.project.demo && <SiteLink href={session.project.demo} />}
              <span className="hidden text-[11px] text-[#64748B] sm:inline">Esc to close</span>
            </div>
          </motion.div>
        </>
      )}
    </div>,
    document.body
  );
}

/** "Click to explore", by the pointer, over a device that can be chosen (or below it, reached by the keyboard). */
export function HoverHint({ focus }: { focus: FocusController }) {
  const { state, index, how, setHint } = focus;
  const visible = state.phase === 'hovered' && state.target?.project === index;
  return createPortal(
    <div ref={setHint} aria-hidden="true" className="pointer-events-none fixed left-0 top-0 z-[210]" style={{ willChange: 'transform' }}>
      <AnimatePresence>
        {visible && (
          <motion.span
            key="hint"
            className="flex items-center gap-1.5 whitespace-nowrap rounded-full border border-white/15 bg-[rgba(8,11,24,0.86)] px-3 py-1.5 text-[12px] font-semibold text-[#E2E8F0] shadow-[0_8px_24px_rgba(0,0,0,0.45)] backdrop-blur"
            initial={{ opacity: 0, y: 4, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 2, scale: 0.98 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
          >
            <MousePointerClick size={14} strokeWidth={2.2} aria-hidden="true" />
            {how === 'keyboard' ? 'Press Enter to explore' : 'Click to explore'}
          </motion.span>
        )}
      </AnimatePresence>
    </div>,
    document.body
  );
}
