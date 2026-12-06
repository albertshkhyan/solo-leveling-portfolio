import { animate, useMotionValue, type MotionValue } from 'motion/react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { isVideo, mediaUrl, previewFor, type PreviewMedia } from '@/data/projectPreviews';
import type { Project } from '@/types';
import { DEVICE_SETS, deviceKey, deviceSetFor } from './devices';
import { IDLE, focusReducer, isAway, sameTarget, type FocusAction, type FocusSession, type FocusState, type FocusTarget } from './focus';
import type { HoverTilt, ViewRect } from './focusPose';
import { preloadDemos } from './FocusScreen';
import type { StageApi, StagePlan } from './FocusStage';
import { floatClock } from './platform';
import { lockScroll } from './scrollLock';

/**
 * A device on the middle card, brought before the viewer. Pointed at, it tilts toward the pointer
 * and its rim lights up (DeviceMockup); chosen, its live model (FocusStage) takes the picture's place
 * and flies to the middle of the screen, turning its screen to face the viewer, while the page dims
 * behind it; there, its screen comes alive (FocusScreen: a demo to scroll, tap and click, or a
 * recording on its glass). Escape, a click beside it or the close button send it back the same way,
 * onto its card, where its picture takes over again.
 *
 * Only the chosen device moves: the cards stop floating and their platforms turning (the float
 * clock), the carousel holds still, and the page under the dimmed backdrop neither scrolls nor takes
 * the pointer or the keyboard (`inert`) until the device is back on its card.
 *
 * Where the page cannot draw in 3D (or the stage fails), and for reduced motion, the device does not
 * fly: its screen fades in before the viewer instead (flat, in a bezel of its own, without 3D).
 */


/** The flight to the viewer and back: critically damped (no overshoot), interruptible either way. */
const APPROACH = { type: 'spring', visualDuration: 0.8, bounce: 0, restDelta: 0.0005, restSpeed: 0.002 } as const;
const RETURN = { type: 'spring', visualDuration: 0.5, bounce: 0, restDelta: 0.0005, restSpeed: 0.002 } as const;
/**
 * Where a flight counts as done, for a spring takes about as long again to settle its last few
 * pixels: before the viewer within a few pixels of its place (about a second in; the screen wakes as
 * the rest settles), back on its card within half a pixel of its picture (where that takes over).
 */
const ARRIVED = 0.99;
const LANDED = 0.002;
/** The live model fading out over its picture once it is back on its card (s). */
const HANDOVER = 0.16;
/** The screen fading in before the viewer, where nothing flies (s). */
export const FADE = 0.26;
/** The hover tilt (DeviceMockup): the most it turns (degrees), how far it comes nearer (px), in what perspective (px). */
export const TILT = { most: 7, lift: 14, perspective: 900 } as const;

/** A device's elements on its card, by its key: its picture's box (where it is), and its button (where focus goes back to). */
class FocusRegistry {
  private boxes = new Map<string, HTMLElement>();
  private buttons = new Map<string, HTMLButtonElement>();
  setBox(key: string, el: HTMLElement | null) {
    if (el) this.boxes.set(key, el);
    else this.boxes.delete(key);
  }
  setButton(key: string, el: HTMLButtonElement | null) {
    if (el) this.buttons.set(key, el);
    else this.buttons.delete(key);
  }
  box(key: string): HTMLElement | null {
    return this.boxes.get(key) ?? null;
  }
  button(key: string): HTMLButtonElement | null {
    return this.buttons.get(key) ?? null;
  }
}

const rectOf = (el: Element): ViewRect => {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
};

const sameRect = (a: ViewRect, b: ViewRect) =>
  Math.abs(a.left - b.left) < 0.5 && Math.abs(a.top - b.top) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5;

/** The video a device's media plays on its glass, if it is one: muted (so it may play by itself), loaded from the start. */
function videoFor(media: PreviewMedia): HTMLVideoElement | null {
  const src = media.kind === 'video' ? media.src : media.kind === 'animated' && isVideo(media.src) ? media.src : null;
  if (!src || typeof document === 'undefined') return null;
  const video = document.createElement('video');
  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.loop = media.kind === 'animated';
  video.preload = 'auto';
  video.crossOrigin = 'anonymous';
  if (media.kind === 'video' && media.poster) video.poster = mediaUrl(media.poster);
  video.src = mediaUrl(src);
  return video;
}

/** Lets a video go: stops it loading and frees its decoder. */
function releaseVideo(video: HTMLVideoElement) {
  video.pause();
  video.removeAttribute('src');
  video.load();
}

/** Plays a video from its start. */
function restart(video: HTMLVideoElement) {
  video.currentTime = 0;
  return video.play();
}

export type HoverHow = 'pointer' | 'keyboard';
export type VideoState = 'loading' | 'playing' | 'paused' | 'ended';

export interface FocusController {
  state: FocusState;
  session: FocusSession | null;
  /** The middle card's place in the carousel. */
  index: number;
  /** A device is off its card: the carousel holds still. */
  away: boolean;
  /** The device whose picture is hidden (its live model, or its screen, stands in for it). */
  lifted: string | null;
  /** Nothing flies: the device's screen fades in before the viewer (reduced motion, or no 3D). */
  fades: boolean;
  /** No 3D: the screen is shown flat. */
  noStage: boolean;
  reducedMotion: boolean;
  /** The 3D stage is mounted (its models loading, or loaded). */
  warmed: boolean;
  ready: boolean;
  /** The session the stage has drawn (by id): the device is on screen as a model. */
  shown: number | null;
  /** The session whose device has arrived before the viewer at least once: its preview is made. */
  arrived: number | null;
  /** The screen's size before the viewer (from the stage). */
  design: { width: number; height: number } | null;
  /** How the pointed-at device was reached: the hint says click, or Enter. */
  how: HoverHow;
  video: VideoState;
  /** The session whose video has shown a frame: its preview is live. */
  videoShown: number | null;
  /** 0 on its card, 1 before the viewer. */
  progress: MotionValue<number>;
  /** The whole view before the viewer, where it fades in rather than flies (else 1). */
  veil: MotionValue<number>;
  /** The live model, over its picture (1), fading out once back on its card. */
  stage: MotionValue<number>;
  /** How much of a video on the glass shows. */
  videoMix: MotionValue<number>;
  registry: FocusRegistry;
  /** Whether a point on the screen (CSS px) is on the device as it now stands (false without 3D). */
  hits(x: number, y: number): boolean;
  /** The stage's hit-testing, as it mounts and unmounts. */
  onApi(api: StageApi | null): void;
  /** The screen laid on the glass (a callback ref), and the element itself (for the stage, each frame). */
  setScreen(el: HTMLDivElement | null): void;
  screen(): HTMLDivElement | null;
  /**
   * What stands in front of the device on its card, drawn over it until it has come nearer than
   * that (a callback ref; its children hold their depths); and the element itself (for the stage).
   */
  setCover(el: HTMLDivElement | null): void;
  cover(): HTMLDivElement | null;
  /** The hint (a callback ref). */
  setHint(el: HTMLDivElement | null): void;
  hover(target: FocusTarget, how: HoverHow): void;
  unhover(target: FocusTarget): void;
  select(target: FocusTarget, tilt?: HoverTilt): void;
  dismiss(): void;
  /** Moves the hint to a point on the screen (CSS px). */
  moveHint(x: number, y: number): void;
  /** Mounts the stage (its models load), ahead of a device being chosen. */
  warm(): void;
  onReady(): void;
  onPlan(plan: StagePlan): void;
  onShown(id: number): void;
  /** The stage cannot draw: show the screen flat instead. */
  fail(): void;
  play(): void;
  pause(): void;
  replay(): void;
}

interface FocusOptions {
  projects: Project[];
  index: number;
  reducedMotion: boolean;
  /** The page cannot draw in 3D (the carousel's platforms could not). */
  flat: boolean;
}

export function useFocusController({ projects, index, reducedMotion, flat }: FocusOptions): FocusController {
  // The state machine, its latest state kept for the handlers too (each change goes through `send`).
  const [state, setState] = useState<FocusState>(IDLE);
  const latest = useRef<FocusState>(IDLE);
  const send = useCallback((action: FocusAction) => {
    const next = focusReducer(latest.current, action);
    if (next === latest.current) return next;
    latest.current = next;
    setState(next);
    return next;
  }, []);

  const [session, setSession] = useState<FocusSession | null>(null);
  const current = useRef<FocusSession | null>(null);
  const [lifted, setLifted] = useState<string | null>(null);
  const [warmed, setWarmed] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [shown, setShown] = useState<number | null>(null);
  const [arrived, setArrived] = useState<number | null>(null);
  const [design, setDesign] = useState<{ width: number; height: number } | null>(null);
  const [how, setHow] = useState<HoverHow>('pointer');
  const [video, setVideo] = useState<VideoState>('loading');
  const [videoShown, setVideoShown] = useState<number | null>(null);
  const [registry] = useState(() => new FocusRegistry());

  const progress = useMotionValue(0);
  const veil = useMotionValue(1);
  const stage = useMotionValue(1);
  const videoMix = useMotionValue(0);
  const api = useRef<StageApi | null>(null);
  const screenEl = useRef<HTMLDivElement | null>(null);
  const coverEl = useRef<HTMLDivElement | null>(null);
  const hintEl = useRef<HTMLDivElement | null>(null);
  const hits = useCallback((x: number, y: number) => api.current?.hits(x, y) ?? false, []);
  const onApi = useCallback((next: StageApi | null) => {
    api.current = next;
  }, []);
  const setScreen = useCallback((el: HTMLDivElement | null) => {
    screenEl.current = el;
  }, []);
  const screen = useCallback(() => screenEl.current, []);
  const setCover = useCallback((el: HTMLDivElement | null) => {
    coverEl.current = el;
  }, []);
  const cover = useCallback(() => coverEl.current, []);
  const setHint = useCallback((el: HTMLDivElement | null) => {
    hintEl.current = el;
  }, []);

  const noStage = flat || failed;
  const fades = reducedMotion || noStage;
  const away = isAway(state.phase);

  const begin = useCallback((next: FocusSession | null) => {
    current.current = next;
    setSession(next);
  }, []);

  const warm = useCallback(() => {
    if (!noStage) setWarmed(true);
  }, [noStage]);

  const hover = useCallback(
    (target: FocusTarget, by: HoverHow) => {
      setHow(by);
      send({ type: 'hover', target });
      preloadDemos();
      warm();
    },
    [send, warm]
  );
  const unhover = useCallback((target: FocusTarget) => void send({ type: 'unhover', target }), [send]);

  const select = useCallback(
    (target: FocusTarget, tilt?: HoverTilt) => {
      const now = latest.current;
      const key = deviceKey(target.project, target.layer);
      // Coming back: have it again, from where it is.
      if (now.phase === 'returning' && sameTarget(now.target, target)) {
        send({ type: 'select', target });
        stage.stop();
        stage.set(1);
        if (!fades) setLifted(key);
        return;
      }
      if (now.phase !== 'idle' && now.phase !== 'hovered') return;
      const box = registry.box(key);
      const project = projects[target.project];
      if (!box || !project) return;
      const set = DEVICE_SETS[deviceSetFor(project.platforms)];
      const layer = set.layers[target.layer];
      if (!layer) return;
      const media = previewFor(project, layer.kind === 'laptop' ? 'web' : 'mobile');
      floatClock.hold();
      preloadDemos();
      warm();
      begin({
        id: performance.now(),
        key,
        target,
        project,
        set,
        layer,
        kind: layer.kind,
        view: target.layer === set.layers.length - 1 ? 'launch' : 'home',
        media,
        video: videoFor(media),
        rect: rectOf(box),
        tilt,
      });
      setVideo('loading');
      stage.set(1);
      videoMix.set(0);
      if (fades) {
        progress.set(1);
        veil.set(0);
        setLifted(key);
      } else {
        progress.set(0);
        veil.set(1);
      }
      send({ type: 'select', target });
    },
    [send, registry, projects, fades, warm, begin, stage, videoMix, progress, veil]
  );

  const dismiss = useCallback(() => {
    const now = latest.current;
    if (now.phase !== 'approaching' && now.phase !== 'focused') return;
    const s = current.current;
    // Back to where its picture is now (the page may have changed size meanwhile).
    const box = s ? registry.box(s.key) : null;
    if (s && box) {
      const rect = rectOf(box);
      if (!sameRect(rect, s.rect)) begin({ ...s, rect });
    }
    if (fades) setLifted(null);
    send({ type: 'dismiss' });
  }, [registry, fades, begin, send]);

  /** The device is back on its card, its picture shown: the session ends. */
  const finish = useCallback(
    (id: number) => {
      if (current.current?.id !== id) return;
      begin(null);
      setLifted(null);
      send({ type: 'returned' });
      progress.set(0);
      veil.set(1);
      stage.set(1);
      videoMix.set(0);
    },
    [begin, send, progress, veil, stage, videoMix]
  );

  // Arriving: flown (once the stage has drawn the model where its picture is), or faded in.
  const sessionId = session?.id ?? null;
  const drawn = sessionId !== null && shown === sessionId;
  useEffect(() => {
    if (state.phase !== 'approaching' || sessionId === null) return;
    const id = sessionId;
    let done = false;
    const arrive = () => {
      if (done) return;
      done = true;
      setArrived(id);
      send({ type: 'arrived' });
    };
    if (fades) {
      if (!noStage && !drawn) return;
      const a = animate(veil, 1, { duration: FADE, ease: 'easeOut', onComplete: arrive });
      return () => a.stop();
    }
    if (!drawn) return;
    const a = animate(progress, 1, { ...APPROACH, onComplete: arrive });
    const off = progress.on('change', (v) => {
      if (v >= ARRIVED) arrive();
    });
    return () => {
      off();
      // Once it has arrived the spring settles on (the flight back, should it come, takes it over).
      if (!done) a.stop();
    };
  }, [state.phase, sessionId, drawn, fades, noStage, veil, progress, send]);

  // Going back: flown onto its card, then the picture shown and the model faded out over it; or faded out.
  useEffect(() => {
    if (state.phase !== 'returning' || sessionId === null) return;
    const id = sessionId;
    let running: { stop: () => void } | null = null;
    if (fades) {
      running = animate(veil, 0, { duration: FADE * 0.8, ease: 'easeIn', onComplete: () => finish(id) });
      return () => running?.stop();
    }
    let off = () => {};
    let landed = false;
    const land = () => {
      if (landed) return;
      landed = true;
      off();
      running?.stop();
      progress.set(0);
      flushSync(() => setLifted(null));
      running = animate(stage, 0, { duration: HANDOVER, ease: 'linear', onComplete: () => finish(id) });
    };
    running = animate(progress, 0, { ...RETURN, onComplete: land });
    off = progress.on('change', (v) => {
      if (v <= LANDED) land();
    });
    return () => {
      off();
      running?.stop();
    };
  }, [state.phase, sessionId, fades, veil, progress, stage, finish]);

  // While it is away: the cards still, the page held (no pointer, keys or scrolling), focus in the view.
  const sessionKey = session?.key ?? null;
  const dismissLatest = useRef(dismiss);
  useEffect(() => {
    dismissLatest.current = dismiss;
  }, [dismiss]);
  useEffect(() => {
    if (!away || sessionKey === null) return;
    const key = sessionKey;
    floatClock.hold();
    const root = document.getElementById('root');
    root?.setAttribute('inert', '');
    const release = lockScroll(() => screenEl.current);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // A panel open on the screen (the phone demo's sheet) closes first: it has Escape to itself.
      if (e.target instanceof Element && e.target.closest('[data-own-escape]')) return;
      e.preventDefault();
      e.stopPropagation();
      dismissLatest.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      release();
      root?.removeAttribute('inert');
      floatClock.release();
      // Back to the device's button; for a twin (a phone behind another), to the one in front's.
      const button = registry.button(key);
      const to = button && button.tabIndex < 0 ? button.closest('[data-devices]')?.querySelector<HTMLButtonElement>('button:not([tabindex="-1"])') : button;
      to?.focus({ preventScroll: true });
    };
  }, [away, sessionKey, registry]);

  // A video on the glass: played (muted) once the device has arrived, paused as it leaves.
  const clip = session?.video ?? null;
  const focused = state.phase === 'focused';
  useEffect(() => {
    if (!clip || sessionId === null) return;
    const id = sessionId;
    const onPlaying = () => {
      setVideo('playing');
      setVideoShown(id);
      animate(videoMix, 1, { duration: FADE, ease: 'easeOut' });
    };
    const onPause = () => setVideo(clip.ended ? 'ended' : 'paused');
    const onEnded = () => setVideo('ended');
    clip.addEventListener('playing', onPlaying);
    clip.addEventListener('pause', onPause);
    clip.addEventListener('ended', onEnded);
    return () => {
      clip.removeEventListener('playing', onPlaying);
      clip.removeEventListener('pause', onPause);
      clip.removeEventListener('ended', onEnded);
    };
  }, [clip, sessionId, videoMix]);
  useEffect(() => {
    if (!clip) return;
    if (focused) {
      clip.play().catch(() => setVideo('paused'));
      return;
    }
    clip.pause();
    const a = animate(videoMix, 0, { duration: 0.16, ease: 'easeIn' });
    return () => a.stop();
  }, [clip, focused, videoMix]);
  useEffect(() => (clip ? () => releaseVideo(clip) : undefined), [clip]);

  const moveHint = useCallback((x: number, y: number) => {
    const el = hintEl.current;
    if (el) el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
  }, []);

  const onReady = useCallback(() => setReady(true), []);
  const onPlan = useCallback((plan: StagePlan) => {
    setDesign((d) => (d && d.width === plan.design.width && d.height === plan.design.height ? d : plan.design));
  }, []);
  const onShown = useCallback(
    (id: number) => {
      const s = current.current;
      if (!s || s.id !== id) return;
      setShown(id);
      // The model is drawn where the picture is: the picture can go.
      if (!fades) setLifted(s.key);
    },
    [fades]
  );
  const fail = useCallback(() => setFailed(true), []);
  const play = useCallback(() => void current.current?.video?.play().catch(() => undefined), []);
  const pause = useCallback(() => current.current?.video?.pause(), []);
  const replay = useCallback(() => {
    const v = current.current?.video;
    if (v) void restart(v).catch(() => undefined);
  }, []);

  return useMemo(
    () => ({
      state, session, index, away, lifted, fades, noStage, reducedMotion, warmed, ready, shown, arrived, design, how, video,
      videoShown, progress, veil, stage, videoMix, registry, hits, onApi, setScreen, screen, setCover, cover, setHint, hover, unhover, select,
      dismiss, moveHint, warm, onReady, onPlan, onShown, fail, play, pause, replay,
    }),
    [
      state, session, index, away, lifted, fades, noStage, reducedMotion, warmed, ready, shown, arrived, design, how, video, videoShown,
      progress, veil, stage, videoMix, registry, hits, onApi, setScreen, screen, setCover, cover, setHint, hover, unhover, select, dismiss, moveHint, warm,
      onReady, onPlan, onShown, fail, play, pause, replay,
    ]
  );
}

const FocusContext = createContext<FocusController | null>(null);
export const FocusProvider = FocusContext.Provider;

/** The carousel's focus controller (null outside one: a card drawn alone has nothing to fly to). */
export function useDeviceFocus(): FocusController | null {
  return useContext(FocusContext);
}
