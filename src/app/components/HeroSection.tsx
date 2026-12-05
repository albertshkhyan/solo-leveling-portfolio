import { motion, AnimatePresence } from 'motion/react';
import { Sparkles, Zap, Check, MousePointerClick } from 'lucide-react';
import { Suspense, lazy, useCallback, useLayoutEffect, useMemo, useState, useEffect, useRef } from 'react';
import { useScrollToSection } from '@/hooks/useScrollToSection';
import characterImage from '@/assets/jinwoo-poster.webp';
import ariseWordImage from '@/assets/arise-word-summon-shadow-army.webp';
import ariseAudioUrl from '@/assets/audio/arise-solo-leveling.mp3';
import { ErrorBoundary } from './ErrorBoundary';
import { hasSeenIntro } from './dragon/introMemory';
import { HERO } from './dragon/hero';
import { ARISE_POSE } from './dragon/choreography';
import type { IgrisCall, SceneApi } from './dragon/DragonScene';
import { SystemPanel } from './SystemPanel';
import type { SystemProfileId } from '@/data/systemProfiles';
import { containedImageRect } from './dragon/imageRect';
import {
  SUMMON_VIDEO,
  SUMMON_VIDEO_SOURCES,
  placeSummonVideo,
  sparesData,
  summonVideoAllowed,
  summonVideoSource,
  textRightEdge,
  videoClearsText,
  type VideoBox,
} from './summonVideo';

// three.js stays out of the main bundle, but its download starts as soon as this module
// is evaluated (app boot) rather than when React first renders the hero.
const dragonSceneModule = import('./dragon/DragonScene');
// A failed download is surfaced by the ErrorBoundary when lazy() awaits it; don't also report it as unhandled.
dragonSceneModule.catch(() => {});
const DragonScene = lazy(() => dragonSceneModule);

const EYEBROW_LABELS = [
  'React Developer',
  'TypeScript Engineer',
  'Senior Frontend Engineer',
  'React Native Engineer',
  'Full-Stack Developer',
  'UI Engineer',
  'Frontend Architect',
  'Mobile Engineer',
] as const;
const ARISE_AUDIO_TIMESTAMP_S = 1; // When "arise" is spoken - adjust after listening
// If the audio is slow to start or does not play, the ARISE word still comes, this much later.
const ARISE_WORD_LATEST_MS = 400;
// The page moves on to the skills this long after the live scene's summon starts (at the click,
// or once the summon video has played), so the dragon is seen turning into a shadow first.
const SCROLL_AFTER_MS = 3000;
// The summon video's top edge fades in, so lightning entering from above has no hard line.
const VIDEO_TOP_FADE = 'linear-gradient(to bottom, transparent 0%, #000 6%)';
// Once the live summon has changed him into the ARISE pose (ARISE_POSE), he can be clicked, this
// much later: the sweep is done and the word has gone.
const SYSTEM_TARGET_AFTER_MS = ARISE_POSE.up[1] * 1000 + 600;

type VideoPhase = 'off' | 'starting' | 'on' | 'ending';
/** The System: closed until he is clicked after ARISE, opening while the scene changes him into
 *  the pose with his phone, open once its status window is drawn on it. */
type SystemPhase = 'closed' | 'opening' | 'open';

export function HeroSection() {
  const scrollToSection = useScrollToSection();
  const techStack = ['JavaScript', 'TypeScript', 'React', 'React Native', 'Node.js'];
  const [summoned, setSummoned] = useState(false);
  const [showArise, setShowArise] = useState(false);
  const [rippleKey, setRippleKey] = useState(0);
  const [eyebrowIndex, setEyebrowIndex] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const characterRef = useRef<HTMLImageElement>(null);
  const textColumnRef = useRef<HTMLDivElement>(null);
  // Once the 3D scene draws the character itself (so the dragon can land behind him and the
  // dust roll in front), the DOM image stays only for layout and accessibility.
  const [characterInScene, setCharacterInScene] = useState(false);
  // The dragon's entrance: skippable while it plays, and not replayed on return visits.
  const [introPlaying, setIntroPlaying] = useState(() => !hasSeenIntro());
  const [skipIntro, setSkipIntro] = useState(false);
  // The summon video: played over the live storm on wide screens, with the live dragon and
  // character hidden under it; the live scene's own summon follows once it has played.
  const sectionRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [videoEnabled] = useState(summonVideoAllowed);
  const [videoBox, setVideoBox] = useState<VideoBox | null>(null);
  const [videoPhase, setVideoPhase] = useState<VideoPhase>('off');
  const videoPhaseRef = useRef<VideoPhase>('off');
  const [actorsHidden, setActorsHidden] = useState(false);
  const [sceneSummoned, setSceneSummoned] = useState(false);
  // Igris rises at ARISE: in the video when it plays, else in the live scene.
  const [igris, setIgris] = useState<IgrisCall>('down');
  // Summon is charged while it is pointed at (on a touch screen, that is while a finger holds it
  // down) or focused: the scene gathers itself for the summon (HERO.charge).
  const [pointing, setPointing] = useState(false);
  const [focused, setFocused] = useState(false);
  const charging = (pointing || focused) && !summoned;
  // After ARISE he is a click target (over his image's box, measured below) that calls up the
  // System: once, since the target goes with the first click.
  const [systemTarget, setSystemTarget] = useState(false);
  const [system, setSystem] = useState<SystemPhase>('closed');
  const [characterBox, setCharacterBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  // Igris, once he has stood up at the System's call, is a click target of his own (an element the
  // scene keeps over his body) that opens the System's status window on the page, with his profile.
  const [igrisStood, setIgrisStood] = useState(false);
  const [panel, setPanel] = useState<SystemProfileId | null>(null);
  const [igrisOpened, setIgrisOpened] = useState(false);
  const igrisTargetRef = useRef<HTMLButtonElement>(null);
  const sceneApi = useRef<SceneApi | null>(null);
  // The video downloaded ahead of the click (preloadVideo), and the address it is played from.
  const videoDownload = useRef<{ controller: AbortController; done: boolean } | null>(null);
  const videoBlobUrl = useRef<string | null>(null);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    if (!introPlaying) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSkipIntro(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [introPlaying]);

  const later = useCallback((fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  }, []);
  useEffect(() => () => timers.current.forEach((t) => clearTimeout(t)), []);

  const setPhase = useCallback((phase: VideoPhase) => {
    videoPhaseRef.current = phase;
    setVideoPhase(phase);
  }, []);

  // Where the video lies for the current layout: its character on the live one (both fit the
  // poster's window). Null before the poster has loaded.
  const currentVideoBox = useCallback((): VideoBox | null => {
    const img = characterRef.current;
    const section = sectionRef.current;
    if (!img?.naturalWidth || !section) return null;
    return placeSummonVideo(containedImageRect(img), section.getBoundingClientRect());
  }, []);

  // The video plays only where its empty left part clears the text; on narrower screens its
  // lightning and wings would run behind the headline, so the live summon plays there instead.
  const videoFits = useCallback((box: VideoBox | null): box is VideoBox => {
    const section = sectionRef.current;
    const text = textColumnRef.current;
    if (!box || !section || !text || !summonVideoAllowed()) return false;
    return videoClearsText(box, textRightEdge(text) - section.getBoundingClientRect().left);
  }, []);

  useEffect(() => {
    if (videoPhase === 'off') return;
    const onResize = () => {
      const box = currentVideoBox();
      if (box) setVideoBox(box);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [videoPhase, currentVideoBox]);

  // Download the video before the click, so that it starts at once: fetched from the click alone
  // it rarely starts within SUMMON_VIDEO.startWithinMs, and touch screens have no hover to start it
  // earlier. It is fetched whole into memory rather than left to the element's `preload`, which
  // Safari on iPad does not act on before play(). Only where it would play, and not where the
  // browser asks to spare data; if the fetch fails, the element downloads it itself.
  const preloadVideo = useCallback(() => {
    const video = videoRef.current;
    if (!video || videoDownload.current || sparesData() || !videoFits(currentVideoBox())) return;
    const source = summonVideoSource(video);
    if (!source) return;
    const download = { controller: new AbortController(), done: false };
    videoDownload.current = download;
    const { signal } = download.controller;
    void (async () => {
      let url: string | null = null;
      try {
        const response = await fetch(source.src, { signal });
        if (!response.ok) throw new Error(`${response.status} ${source.src}`);
        // Safari goes by the blob's type to open it.
        const blob = new Blob([await response.blob()], { type: source.type.split(';')[0] });
        url = URL.createObjectURL(blob);
      } catch {
        if (signal.aborted) return;
      }
      download.done = true;
      if (url) {
        videoBlobUrl.current = url;
        video.src = url;
      }
      video.preload = 'auto';
      video.load();
    })();
  }, [currentVideoBox, videoFits]);

  // That download starts once the live scene is drawn (its own files come first) and the browser
  // is idle. Where the layout keeps the video out, it is tried again after each resize (a tablet
  // turned to landscape).
  useEffect(() => {
    if (!videoEnabled || !characterInScene || summoned) return;
    let resizeTimer = 0;
    function attempt() {
      preloadVideo();
      if (videoDownload.current) window.removeEventListener('resize', onResize);
    }
    function onResize() {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(attempt, 250);
    }
    window.addEventListener('resize', onResize);
    // Safari has no requestIdleCallback.
    const hasIdle = typeof window.requestIdleCallback === 'function';
    const idle = hasIdle
      ? window.requestIdleCallback(attempt, { timeout: SUMMON_VIDEO.preloadWithinMs })
      : window.setTimeout(attempt, 1000);
    return () => {
      if (hasIdle) window.cancelIdleCallback(idle);
      else window.clearTimeout(idle);
      window.clearTimeout(resizeTimer);
      window.removeEventListener('resize', onResize);
    };
  }, [videoEnabled, characterInScene, summoned, preloadVideo]);

  useEffect(
    () => () => {
      videoDownload.current?.controller.abort();
      if (videoBlobUrl.current) URL.revokeObjectURL(videoBlobUrl.current);
    },
    []
  );

  // The shout, and the ARISE word when "arise" is spoken. It starts with whichever summon is
  // seen: at the click for the live one, or when the video actually starts playing.
  const startShout = () => {
    later(() => setShowArise(true), ARISE_AUDIO_TIMESTAMP_S * 1000 + ARISE_WORD_LATEST_MS);
    const audio = audioRef.current;
    if (!audio) return;
    const onTimeUpdate = () => {
      if (audio.currentTime >= ARISE_AUDIO_TIMESTAMP_S) {
        setShowArise(true);
        audio.removeEventListener('timeupdate', onTimeUpdate);
      }
    };
    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.currentTime = 0;
    audio.play().catch(() => {});
  };

  // Safari lets an element play sound only once it has been started from a click. The shout now
  // waits for the video, so start and stop it within the click to let it play later.
  const unlockShout = () => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.play().catch(() => {});
    audio.pause();
  };

  // The live scene's summon (the dragon roars and turns into a shadow, and Igris rises unless the
  // video has just shown him rising), then on to the skills.
  const summonLive = (igrisRisen = false) => {
    setSceneSummoned(true);
    setIgris(igrisRisen ? 'up' : 'rise');
    later(() => document.getElementById('skills')?.scrollIntoView({ behavior: 'smooth' }), SCROLL_AFTER_MS);
    later(() => setSystemTarget(true), SYSTEM_TARGET_AFTER_MS);
  };

  // Clicked after ARISE: the scene changes him into the System pose. Once only.
  const callSystem = () => {
    setSystem((phase) => (phase === 'closed' ? 'opening' : phase));
  };

  // Clicked on Igris: his status window, unless the click was really on his master, who stands in
  // front of him (the scene says who is under the pointer). A key press on the target is his.
  const onIgrisClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    const byKeyboard = e.detail === 0;
    if (!byKeyboard && sceneApi.current && sceneApi.current.hitTest(e.clientX, e.clientY) === 'jinwoo') return;
    setIgrisOpened(true);
    setPanel('igris');
  };

  // Where his picture shows in its column (its element's box is taller, the picture at its
  // bottom), for the click target over him.
  useLayoutEffect(() => {
    const img = characterRef.current;
    if (!img || !systemTarget) return;
    const measure = () => {
      const column = img.parentElement?.getBoundingClientRect();
      if (!column || !img.naturalWidth) return;
      const r = containedImageRect(img);
      setCharacterBox({ left: r.left - column.left, top: r.top - column.top, width: r.width, height: r.height });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(img);
    if (img.parentElement) ro.observe(img.parentElement);
    return () => ro.disconnect();
  }, [systemTarget]);

  const onVideoPlaying = () => {
    if (videoPhaseRef.current !== 'starting') return;
    setPhase('on');
    startShout();
    // The live actors go once the video covers them, unless it has already ended by then.
    later(() => {
      if (videoPhaseRef.current === 'on') setActorsHidden(true);
    }, SUMMON_VIDEO.fadeMs);
    // If it stalls and never ends, it is cut, so the live actors are never left hidden.
    const video = videoRef.current;
    const lengthS = video && Number.isFinite(video.duration) ? video.duration : SUMMON_VIDEO.durationS;
    later(() => {
      if (videoPhaseRef.current !== 'on') return;
      videoRef.current?.pause();
      endVideo();
    }, lengthS * 1000 + SUMMON_VIDEO.stallGraceMs);
  };

  // Played (or failed, or too slow to start, or stalled): the live actors come back as the video
  // fades away, and the live scene plays its own summon.
  const endVideo = () => {
    const phase = videoPhaseRef.current;
    if (phase === 'off' || phase === 'ending') return;
    // It never started: the shout goes with the live summon instead.
    if (phase === 'starting') startShout();
    setActorsHidden(false);
    summonLive(phase === 'on');
    setPhase('ending');
    later(() => setPhase('off'), SUMMON_VIDEO.fadeMs);
  };

  useEffect(() => {
    audioRef.current = new Audio(ariseAudioUrl);
    return () => {
      audioRef.current?.pause();
      audioRef.current = null;
    };
  }, []);

  useEffect(() => {
    const id = setInterval(() => {
      setEyebrowIndex((i) => (i + 1) % EYEBROW_LABELS.length);
    }, 4000);
    return () => clearInterval(id);
  }, []);

  const lightningParticles = useMemo(
    () =>
      Array.from({ length: 50 }, () => ({
        left: 10 + Math.random() * 80,
        top: 10 + Math.random() * 80,
        x: [(Math.random() - 0.5) * 150, (Math.random() - 0.5) * 300],
        y: [(Math.random() - 0.5) * 150, (Math.random() - 0.5) * 300],
        duration: 1.5 + Math.random(),
        delay: Math.random() * 2,
      })),
    []
  );

  const characterParticles = useMemo(
    () =>
      Array.from({ length: 8 }, () => ({
        top: 20 + Math.random() * 60,
        left: 10 + Math.random() * 80,
        duration: 2 + Math.random() * 2,
        delay: Math.random() * 2,
      })),
    []
  );

  const handleSummonClick = () => {
    setRippleKey((k) => k + 1);
    setSummoned(true);
    setShowArise(false);

    // A download still under way is dropped: the element streams the file instead, which starts
    // sooner than the rest of the download would arrive.
    const download = videoDownload.current;
    if (download && !download.done) download.controller.abort();

    const video = videoRef.current;
    const box = currentVideoBox();
    if (video && videoFits(box)) {
      setVideoBox(box);
      unlockShout();
      setPhase('starting');
      video.currentTime = 0;
      video.play().catch(endVideo);
      later(() => {
        if (videoPhaseRef.current !== 'starting') return;
        video.pause();
        endVideo();
      }, SUMMON_VIDEO.startWithinMs);
    } else {
      startShout();
      summonLive();
    }
  };

  return (
    <section ref={sectionRef} className="relative min-h-screen min-h-[100dvh] flex flex-col md:flex-row md:items-center overflow-hidden pt-16 sm:pt-20 pb-4 md:pb-0">
      {/* Background glow effects */}
      <div className="absolute top-1/4 right-1/4 w-96 h-96 bg-[#3BA4FF]/20 rounded-full blur-[120px]" />
      <div className="absolute bottom-1/4 left-1/4 w-96 h-96 bg-[#00E0FF]/20 rounded-full blur-[120px]" />

      {/* 3D dragon: storm entrance on load, hover, shadow extraction on summon (z-0, behind content) */}
      <div className="absolute inset-0 z-0" aria-hidden="true">
        <ErrorBoundary fallback={null}>
          <Suspense fallback={null}>
            <DragonScene
              summoned={sceneSummoned}
              actorsHidden={actorsHidden}
              igris={igris}
              charging={charging}
              system={system !== 'closed'}
              onSystemOpened={() => setSystem('open')}
              igrisTarget={igrisTargetRef}
              onIgrisStood={() => setIgrisStood(true)}
              sceneApi={sceneApi}
              characterImg={characterRef}
              textColumn={textColumnRef}
              onCharacterReady={() => setCharacterInScene(true)}
              skipIntro={skipIntro}
              onIntroEnd={() => setIntroPlaying(false)}
            />
          </Suspense>
        </ErrorBoundary>
      </div>

      {/* The summon, pre-rendered with alpha over the live storm (see summonVideo.ts) */}
      {videoEnabled && (
        <video
          ref={videoRef}
          className="absolute z-[1] max-w-none pointer-events-none"
          style={{
            ...(videoBox ?? { left: 0, top: 0, width: '100%', height: '100%' }),
            opacity: videoPhase === 'on' ? 1 : 0,
            visibility: videoPhase === 'off' ? 'hidden' : 'visible',
            transition: `opacity ${SUMMON_VIDEO.fadeMs}ms ease`,
            maskImage: VIDEO_TOP_FADE,
            WebkitMaskImage: VIDEO_TOP_FADE,
          }}
          muted
          playsInline
          preload="none"
          aria-hidden="true"
          onPlaying={onVideoPlaying}
          onEnded={endVideo}
          onError={endVideo}
        >
          {/* Streamed from these unless preloadVideo has fetched one already (it then sets src). */}
          {SUMMON_VIDEO_SOURCES.map(({ src, type }) => (
            <source key={src} src={src} type={type} />
          ))}
        </video>
      )}

      {/* Igris, standing: the click target the scene keeps over his body (hidden until it has placed it),
          above the character's column (z-10), which it may overlap: the click then asks the scene who was hit */}
      {igrisStood && (
        <button
          ref={igrisTargetRef}
          type="button"
          onClick={onIgrisClick}
          aria-label="Igris: open his status window"
          className="absolute z-20 cursor-pointer rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7b5cff]/80"
          style={{ left: 0, top: 0, width: 0, height: 0, visibility: 'hidden' }}
        >
          {!igrisOpened && (
            <motion.span
              className="absolute left-1/2 -translate-x-1/2 bottom-3 flex items-center gap-2 px-3 py-1.5 rounded-full text-xs sm:text-sm text-[#b9a6ff] bg-[#0B0F14]/70 border border-[#7b5cff]/50 backdrop-blur whitespace-nowrap pointer-events-none"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: [0, 1, 1], y: 0, boxShadow: ['0 0 0 rgba(123,92,255,0)', '0 0 18px rgba(123,92,255,0.4)', '0 0 0 rgba(123,92,255,0)'] }}
              transition={{ opacity: { duration: 0.6, delay: 1.2 }, y: { duration: 0.5, delay: 1.2 }, boxShadow: { duration: 2.4, repeat: Infinity, ease: 'easeInOut' } }}
              aria-hidden
            >
              <MousePointerClick className="w-4 h-4" />
              Igris
            </motion.span>
          )}
        </button>
      )}
      <SystemPanel profile={panel} onClose={() => setPanel(null)} />

      {characterInScene && introPlaying && !skipIntro && (
        <button
          type="button"
          onClick={() => setSkipIntro(true)}
          className="absolute bottom-4 right-4 sm:bottom-6 sm:right-6 z-20 px-3 py-1.5 rounded-full text-xs font-medium text-[#9BA6B2] hover:text-[#F5F7FA] bg-[#0B0F14]/60 border border-white/10 hover:border-white/30 backdrop-blur transition-colors"
        >
          Skip intro <span className="opacity-60">(Esc)</span>
        </button>
      )}

      {/* Lightning particles - Enhanced on summon */}
      <AnimatePresence>
        {summoned && (
          <motion.div className="absolute inset-0 z-[1] pointer-events-none">
            {lightningParticles.map((p, i) => (
              <motion.div
                key={i}
                className="absolute w-2 h-2 rounded-full"
                style={{
                  background: i % 2 === 0 ? '#00E0FF' : '#3BA4FF',
                  boxShadow: `0 0 10px ${i % 2 === 0 ? '#00E0FF' : '#3BA4FF'}`,
                  left: `${p.left}%`,
                  top: `${p.top}%`,
                }}
                animate={{
                  x: p.x,
                  y: p.y,
                  opacity: [0, 1, 0],
                  scale: [0, 1.5, 0],
                }}
                transition={{
                  duration: p.duration,
                  repeat: Infinity,
                  delay: p.delay,
                  ease: 'easeOut',
                }}
              />
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Left Content Panel - Full width on mobile, left-aligned on desktop */}
      <motion.div
        className="relative md:absolute left-0 top-0 md:top-0 md:bottom-0 flex items-center md:items-center px-4 sm:px-6 md:px-8 lg:pl-16 pt-4 md:pt-0 md:pl-12 z-10 w-full md:max-w-[55%] flex-shrink-0 md:flex-initial order-1"
        initial={{ opacity: 0, x: -50 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.8 }}
      >
        <div ref={textColumnRef} className="relative space-y-4 sm:space-y-6 md:space-y-8 max-w-[600px] w-full mx-auto md:mx-0">
            {/* Dark overlay for text readability */}
            <div className="absolute -inset-4 sm:-inset-8 bg-gradient-to-r from-[#0A1628]/80 to-transparent rounded-3xl -z-10" />
            
            {/* Eyebrow - Subtle pulse, rotating labels */}
            <motion.div
              className="inline-flex items-center gap-2 px-3 py-1.5 sm:px-4 sm:py-2 bg-[#0F1A33]/60 border border-[#3BA4FF]/30 rounded-full backdrop-blur-sm"
              initial={{ opacity: 0, y: 12 }}
              animate={{
                opacity: 1,
                y: 0,
                boxShadow: ['0 0 12px rgba(59, 164, 255, 0.15)', '0 0 20px rgba(59, 164, 255, 0.3)', '0 0 12px rgba(59, 164, 255, 0.15)'],
              }}
              transition={{
                opacity: { duration: 0.6, delay: 0.1 },
                y: { duration: 0.5, delay: 0.1 },
                boxShadow: { duration: 2.5, repeat: Infinity, ease: 'easeInOut' },
              }}
            >
              <Sparkles className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#3BA4FF]" />
              <AnimatePresence mode="wait">
                <motion.span
                  key={eyebrowIndex}
                  className="text-sm sm:text-base text-[#3BA4FF]"
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  transition={{ duration: 0.3 }}
                >
                  {EYEBROW_LABELS[eyebrowIndex]}
                </motion.span>
              </AnimatePresence>
            </motion.div>

            {/* Main Heading - Responsive scaling */}
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.2 }}
            >
              <h1 className="flex flex-col gap-2 sm:gap-4 text-3xl sm:text-4xl md:text-5xl lg:text-6xl xl:text-[64px] leading-tight font-bold">
                <span className="text-[#F5F7FA]">Leveling Up in</span>
                <span className="bg-gradient-to-r from-[#3BA4FF] via-[#00E0FF] to-[#3BA4FF] bg-clip-text text-transparent">
                  React Development
                </span>
              </h1>
            </motion.div>

            {/* Supporting Text */}
            <motion.p
              className="text-sm sm:text-base md:text-lg leading-relaxed text-[#9BA6B2] max-w-lg"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.35 }}
            >
              Crafting exceptional web and mobile experiences with cutting-edge technologies. 
              From concept to deployment, I build scalable solutions that make an impact.
            </motion.p>

            {/* CTAs */}
            <motion.div
              className="flex flex-col sm:flex-row gap-3 sm:gap-4"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.5 }}
            >
              <motion.div className="group relative w-full sm:w-auto">
                {/* Charge glow - behind button so it rings around edges, building with the scene's charge; hidden when summoned */}
                {!summoned && (
                  <div
                    className="absolute -inset-2 z-0 rounded-2xl shadow-[0_0_30px_rgba(59,164,255,0.6)] pointer-events-none"
                    style={{
                      opacity: charging ? 1 : 0,
                      transition: `opacity ${(charging ? HERO.charge.riseS : HERO.charge.fallS) * 1000}ms ease`,
                    }}
                    aria-hidden
                  />
                )}
                <motion.button
                  type="button"
                  onClick={handleSummonClick}
                  onPointerEnter={() => {
                    setPointing(true);
                    preloadVideo();
                  }}
                  onPointerLeave={() => setPointing(false)}
                  onFocus={() => {
                    setFocused(true);
                    preloadVideo();
                  }}
                  onBlur={() => setFocused(false)}
                  aria-label={summoned ? 'Skills summoned' : 'Summon skills and scroll to skills section'}
                  disabled={summoned}
                  whileTap={summoned ? undefined : { scale: 0.97 }}
                  className={`relative w-full sm:w-auto min-h-[44px] px-6 sm:px-8 py-3.5 sm:py-4 rounded-xl font-medium overflow-hidden touch-manipulation select-none [-webkit-touch-callout:none] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3BA4FF] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0A0F1F] transition-all duration-300 ${
                    summoned
                      ? 'bg-[#3BA4FF]/40 text-white/90 cursor-default'
                      : 'bg-gradient-to-r from-[#3BA4FF] to-[#00E0FF] text-white hover:shadow-[0_0_30px_rgba(59,164,255,0.5)] cursor-pointer'
                  }`}
                >
                  {/* Gradient sweep on hover - only when not summoned */}
                  {!summoned && (
                    <motion.div
                      className="absolute inset-0 bg-gradient-to-r from-[#00E0FF] to-[#A855F7]"
                      initial={{ x: '-100%' }}
                      whileHover={{ x: '100%' }}
                      transition={{ duration: 0.8 }}
                    />
                  )}
                  {/* Ripple on click */}
                  <AnimatePresence>
                    {rippleKey > 0 && (
                      <motion.div
                        key={rippleKey}
                        className="absolute inset-0 rounded-xl bg-white/40 pointer-events-none z-20 flex items-center justify-center"
                        initial={{ opacity: 0.8, scale: 0.5 }}
                        animate={{ opacity: 0, scale: 2 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.5, ease: 'easeOut' }}
                      />
                    )}
                  </AnimatePresence>
                  <span className="relative z-10 flex items-center justify-center gap-2">
                    {summoned ? (
                      <>
                        Skills Summoned
                        <Check className="w-4 h-4 shrink-0" />
                      </>
                    ) : (
                      <>
                        Click to Summon Skills
                        <motion.span
                          animate={{
                            scale: [1, 1.2, 1],
                            opacity: [0.7, 1, 0.7],
                          }}
                          transition={{
                            duration: 2,
                            repeat: Infinity,
                            ease: 'easeInOut',
                          }}
                        >
                          <Zap className="w-4 h-4 shrink-0" />
                        </motion.span>
                      </>
                    )}
                  </span>
                </motion.button>
              </motion.div>
              <button
                type="button"
                onClick={() => scrollToSection('projects')}
                className="w-full sm:w-auto min-h-[44px] px-6 sm:px-8 py-3.5 text-[#F5F7FA] border border-[#3BA4FF]/30 rounded-xl hover:border-[#3BA4FF] hover:bg-[#3BA4FF]/10 active:scale-[0.98] transition-all duration-300 font-medium touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3BA4FF] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0A0F1F]"
              >
                View Projects
              </button>
            </motion.div>

            {/* Tech Stack Badges - Click to scroll to skills */}
            <div className="flex flex-wrap gap-3">
              {techStack.map((tech, index) => (
                <motion.button
                  key={tech}
                  type="button"
                  onClick={() => scrollToSection('skills')}
                  aria-label={`View ${tech} skills`}
                  className="min-h-[44px] px-3 py-2 sm:px-4 sm:py-2 bg-[#0F1A33] border border-[#3BA4FF]/20 rounded-lg text-[#9BA6B2] text-xs sm:text-sm hover:border-[#3BA4FF]/50 hover:shadow-[0_0_12px_rgba(59,164,255,0.2)] hover:text-[#F5F7FA] active:scale-95 transition-all duration-300 cursor-pointer touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3BA4FF] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0A0F1F]"
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.5, delay: 0.6 + index * 0.08 }}
                >
                  {tech}
                </motion.button>
              ))}
            </div>
        </div>
      </motion.div>

      {/* Right Character Area - Below content on mobile, right side on desktop */}
      <motion.div
        className="relative md:absolute right-0 top-auto md:top-0 md:bottom-0 flex flex-col justify-end items-center md:items-end flex-1 min-h-[200px] md:min-h-0 w-full md:w-[45%] md:min-w-[280px] lg:min-w-[320px] max-w-[320px] sm:max-w-[400px] md:max-w-[700px] mx-auto md:mx-0 pr-0 pl-0 md:pr-4 lg:pr-8 z-10 order-2"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.8, delay: 0.2 }}
      >
        <div className="relative w-full h-full min-h-0 flex flex-col justify-end items-end">
              {/* Sung Jinwoo - a poster of the 3D model; the scene draws the model itself in its place once it is ready */}
              <img
                ref={characterRef}
                src={characterImage}
                alt="Sung Jinwoo"
                className="relative z-[2] w-auto max-h-full object-contain object-bottom drop-shadow-[0_0_40px_rgba(59,164,255,0.6)] block"
                style={{
                  imageRendering: 'crisp-edges',
                  display: 'block',
                  // Hidden once the video has faded in over it, not at the click (the video may
                  // take a moment to start), and back as the video fades out.
                  opacity: characterInScene || actorsHidden ? 0 : 1,
                }}
              />

              {/* After ARISE, he is the way to the System: a click target over his image's box */}
              {systemTarget && system === 'closed' && characterInScene && characterBox && (
                <>
                  <button
                    type="button"
                    onClick={callSystem}
                    aria-label="Open the System: his status window"
                    className="absolute z-[3] cursor-pointer rounded-3xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E0FF]/70"
                    style={characterBox}
                  />
                  <motion.div
                    className="absolute z-[3] left-1/2 -translate-x-1/2 flex items-center gap-2 px-3 py-1.5 rounded-full text-xs sm:text-sm text-[#00E0FF] bg-[#0B0F14]/70 border border-[#00E0FF]/40 backdrop-blur pointer-events-none whitespace-nowrap"
                    style={{ top: characterBox.top + characterBox.height - 44 }}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: [0, 1, 1], y: 0, boxShadow: ['0 0 0 rgba(0,224,255,0)', '0 0 18px rgba(0,224,255,0.35)', '0 0 0 rgba(0,224,255,0)'] }}
                    transition={{ opacity: { duration: 0.6, delay: 0.4 }, y: { duration: 0.5, delay: 0.4 }, boxShadow: { duration: 2.4, repeat: Infinity, ease: 'easeInOut' } }}
                    aria-hidden
                  >
                    <MousePointerClick className="w-4 h-4" />
                    <span className="[@media(hover:none)]:hidden">Click</span>
                    <span className="hidden [@media(hover:none)]:inline">Tap</span>
                    him to open the System
                  </motion.div>
                </>
              )}

              {/* Floating particles around character */}
              {!characterInScene &&
                characterParticles.map((p, i) => (
                <motion.div
                  key={i}
                  className="absolute w-2 h-2 bg-[#3BA4FF] rounded-full shadow-[0_0_10px_rgba(59,164,255,0.8)] z-10"
                  style={{
                    top: `${p.top}%`,
                    left: `${p.left}%`,
                  }}
                  animate={{
                    y: [-20, 20, -20],
                    opacity: [0.2, 1, 0.2],
                    scale: [0.5, 1, 0.5],
                  }}
                  transition={{
                    duration: p.duration,
                    repeat: Infinity,
                    delay: p.delay,
                    ease: 'easeInOut',
                  }}
                />
              ))}

              {/* ARISE image overlay - synced to audio timestamp */}
              <AnimatePresence>
                {showArise && (
                  <motion.div
                    className="absolute inset-0 flex items-center justify-center z-20 pointer-events-none"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: [0, 1, 1, 0] }}
                    transition={{ duration: 2, times: [0, 0.1, 0.7, 1] }}
                  >
                    <motion.img
                      src={ariseWordImage}
                      alt="ARISE"
                      className="max-w-[80%] md:max-w-[400px] h-auto object-contain"
                      initial={{ scale: 0.5, y: 30 }}
                      animate={{ scale: [0.5, 1.2, 1], y: [30, 0, 0] }}
                      transition={{ duration: 1 }}
                      style={{
                        filter: 'drop-shadow(0 0 80px rgba(59, 164, 255, 0.8)) drop-shadow(0 0 120px rgba(0, 224, 255, 0.6))',
                      }}
                    />
                  </motion.div>
                )}
              </AnimatePresence>
        </div>
      </motion.div>
    </section>
  );
}