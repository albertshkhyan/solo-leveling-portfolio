import { motion, AnimatePresence } from 'motion/react';
import { MousePointerClick } from 'lucide-react';
import { Suspense, lazy, useCallback, useLayoutEffect, useMemo, useState, useEffect, useRef } from 'react';
import characterImage from '@/assets/jinwoo-poster.webp';
import ariseWordImage from '@/assets/arise-word-summon-shadow-army.webp';
import ariseAudioUrl from '@/assets/audio/arise-solo-leveling.mp3';
import { ErrorBoundary } from './ErrorBoundary';
import { hasSeenIntro } from './dragon/introMemory';
import { ARISE_POSE } from './dragon/choreography';
import { HERO } from './dragon/hero';
import type { ArmyCall, IgrisCall, SceneApi } from './dragon/DragonScene';
import { SystemPanel } from './SystemPanel';
import { createArmyDom } from './army/armyDom';
import { activeSummons } from './army/summons';
import type { SystemProfileId } from '@/data/systemProfiles';
import type { ShadowSoldier } from '@/types';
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
// The army's page side and a card's full window: fetched once the army is called, not with the page.
const ArmyOverlay = lazy(() => import('./army/ArmyOverlay').then((m) => ({ default: m.ArmyOverlay })));
const SkillModal = lazy(() => import('./SkillModal').then((m) => ({ default: m.SkillModal })));

const ARISE_AUDIO_TIMESTAMP_S = 1; // When "arise" is spoken - adjust after listening
// If the audio is slow to start or does not play, the ARISE word still comes, this much later.
const ARISE_WORD_LATEST_MS = 400;
// A touch has no hover to charge the summon with: it charges this long first (the army's circles
// show), then the summon follows on its own.
const TOUCH_PREVIEW_MS = 900;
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
  const [summoned, setSummoned] = useState(false);
  const [showArise, setShowArise] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const characterRef = useRef<HTMLImageElement>(null);
  const textColumnRef = useRef<HTMLDivElement>(null);
  // Once the 3D scene draws the character itself (so the dragon can land behind him and the
  // dust roll in front), the DOM image stays only for layout and accessibility.
  const [characterInScene, setCharacterInScene] = useState(false);
  // The dragon's entrance: skippable while it plays, and not replayed on return visits.
  const [introPlaying, setIntroPlaying] = useState(() => !hasSeenIntro());
  const [skipIntro, setSkipIntro] = useState(false);
  // The summon video: played over the live storm on wide screens, with the live character and Igris
  // hidden under it (the live dragon stays: the video has none); the live scene's own summon
  // follows once it has played.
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
  // Summon (a click on him, until the System UI takes it over) is charged while he is pointed at
  // (on a touch screen, while a finger holds him) or the target is focused: the scene gathers itself for the summon (HERO.charge).
  const [pointing, setPointing] = useState(false);
  const [focused, setFocused] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const charging = ((pointing || focused) && !summoned) || previewing;
  const lastPointer = useRef('mouse');
  // The shadow army (army/ShadowArmy.tsx): its circles show with the charge, hold from the click on,
  // and its summons rise with the shout. Once risen it is the way to the skills: a summon pointed at
  // is labelled, clicked opens its window (ArmyOverlay). On phones it is a carousel behind him,
  // which a swipe moves along; once it has been moved, his hint (the System) takes its hint's place.
  const [army, setArmy] = useState<ArmyCall>('none');
  const [armyReady, setArmyReady] = useState(false);
  const [mobileLayout] = useState(() => typeof window !== 'undefined' && window.innerWidth < HERO.layout.mobileBelow);
  const [armyExplored, setArmyExplored] = useState(false);
  const armyDom = useRef(createArmyDom());
  const summons = useMemo(() => activeSummons(import.meta.env.DEV), []);
  // A card's full window (the Skills section's), opened from a summon's.
  const [dossier, setDossier] = useState<ShadowSoldier | null>(null);
  // After ARISE he is a click target (over his image's box, measured below) that calls up the
  // System: once, since the target goes with the first click.
  const [systemTarget, setSystemTarget] = useState(false);
  const [system, setSystem] = useState<SystemPhase>('closed');
  const [characterBox, setCharacterBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  // The System's status window on the page (Igris's profile), opened from his summon's window.
  const [panel, setPanel] = useState<SystemProfileId | null>(null);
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
    setArmy('summoned');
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
  // video has just shown him rising). The page stays: the army that rises is the way on.
  const summonLive = (igrisRisen = false) => {
    setSceneSummoned(true);
    setIgris(igrisRisen ? 'up' : 'rise');
    later(() => setSystemTarget(true), SYSTEM_TARGET_AFTER_MS);
  };

  // Clicked after ARISE: the scene changes him into the System pose. Once only.
  const callSystem = () => {
    setSystem((phase) => (phase === 'closed' ? 'opening' : phase));
  };

  // His target lies over his picture's box, which a summon of the army (Igris) may reach into: a
  // click there that the scene finds on a summon is the army's (ArmyOverlay picks it up).
  const onSystemClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (e.detail !== 0 && sceneApi.current?.pickSummon(e.clientX, e.clientY)) return;
    callSystem();
  };

  // Where his picture shows in its column (its element's box is taller, the picture at its
  // bottom), for the click targets over him: the summon, then the System.
  useLayoutEffect(() => {
    const img = characterRef.current;
    if (!img) return;
    const measure = () => {
      const column = img.parentElement?.getBoundingClientRect();
      if (!column || !img.naturalWidth) return;
      const r = containedImageRect(img);
      setCharacterBox({ left: r.left - column.left, top: r.top - column.top, width: r.width, height: r.height });
    };
    measure();
    img.addEventListener('load', measure);
    const ro = new ResizeObserver(measure);
    ro.observe(img);
    if (img.parentElement) ro.observe(img.parentElement);
    return () => {
      img.removeEventListener('load', measure);
      ro.disconnect();
    };
  }, []);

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
    if (summoned || previewing) return;
    setArmy('called');
    if (lastPointer.current === 'touch') {
      // Within the touch, so that the shout may play once the preview is over.
      unlockShout();
      setPreviewing(true);
      later(() => {
        setPreviewing(false);
        summon();
      }, TOUCH_PREVIEW_MS);
      return;
    }
    summon();
  };

  const summon = () => {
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
              sceneApi={sceneApi}
              army={army}
              armyDom={armyDom}
              onArmyReady={() => setArmyReady(true)}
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

      {/* The army, once called: its label, its targets, a summon's window (the scene keeps them placed). */}
      {army !== 'none' && (
        <ErrorBoundary fallback={null}>
          <Suspense fallback={null}>
            <ArmyOverlay
              section={sectionRef}
              sceneApi={sceneApi}
              dom={armyDom}
              summons={summons}
              ready={armyReady}
              paused={panel !== null || dossier !== null}
              mobile={mobileLayout}
              onExplore={() => setArmyExplored(true)}
              onStatus={setPanel}
              onDossier={setDossier}
            />
          </Suspense>
        </ErrorBoundary>
      )}
      <SystemPanel profile={panel} onClose={() => setPanel(null)} />
      {dossier && (
        <Suspense fallback={null}>
          <SkillModal soldier={dossier} isOpen onClose={() => setDossier(null)} />
        </Suspense>
      )}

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

      {/* The text column's place, empty for now (its content goes to the System UI): the scene
          keeps the dragon and Igris to its right, as it did the text's. */}
      <div className="relative md:absolute left-0 top-0 md:top-0 md:bottom-0 flex items-center px-4 sm:px-6 md:px-8 lg:pl-16 md:pl-12 z-10 w-full md:max-w-[55%] flex-shrink-0 md:flex-initial order-1 pointer-events-none">
        <div ref={textColumnRef} className="relative max-w-[600px] w-full mx-auto md:mx-0" aria-hidden="true" />
      </div>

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

              {/* Before the summon, he is the way to it: a click target over his image's box */}
              {!summoned && characterBox && (
                <>
                  <button
                    type="button"
                    onClick={handleSummonClick}
                    onPointerDown={(e) => {
                      lastPointer.current = e.pointerType;
                    }}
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
                    aria-label="Summon the shadow army"
                    className="absolute z-[3] cursor-pointer rounded-3xl touch-manipulation select-none [-webkit-touch-callout:none] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3BA4FF]/70"
                    style={characterBox}
                  />
                  <motion.div
                    className={`absolute z-[3] left-1/2 -translate-x-1/2 flex items-center gap-2 px-3 py-1.5 rounded-full text-xs sm:text-sm bg-[#0B0F14]/70 border backdrop-blur pointer-events-none whitespace-nowrap transition-[color,border-color,filter] duration-300 ${
                      charging ? 'text-[#9fe8ff] border-[#00E0FF]/80 brightness-125' : 'text-[#3BA4FF] border-[#3BA4FF]/40'
                    }`}
                    style={{ top: characterBox.top + characterBox.height - 44 }}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: [0, 1, 1], y: 0, boxShadow: ['0 0 0 rgba(59,164,255,0)', '0 0 18px rgba(59,164,255,0.35)', '0 0 0 rgba(59,164,255,0)'] }}
                    transition={{ opacity: { duration: 0.6, delay: 1.2 }, y: { duration: 0.5, delay: 1.2 }, boxShadow: { duration: 2.4, repeat: Infinity, ease: 'easeInOut' } }}
                    aria-hidden
                  >
                    <MousePointerClick className="w-4 h-4" />
                    <span className="[@media(hover:none)]:hidden">Click</span>
                    <span className="hidden [@media(hover:none)]:inline">Tap</span>
                    him to summon
                  </motion.div>
                </>
              )}

              {/* After ARISE, he is the way to the System: a click target over his image's box (on phones,
                  its hint waits until the army's row has been moved: the row's own hint has that place first) */}
              {systemTarget && system === 'closed' && characterInScene && characterBox && (
                <>
                  <button
                    type="button"
                    onClick={onSystemClick}
                    aria-label="Open the System: his status window"
                    className="absolute z-[3] cursor-pointer rounded-3xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E0FF]/70"
                    style={characterBox}
                  />
                  {(!mobileLayout || armyExplored) && (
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
                  )}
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