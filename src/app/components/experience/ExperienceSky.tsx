import { motion } from 'motion/react';
import type { CSSProperties } from 'react';
import { seeded } from './path';

/** The far castle silhouette the hero uses (public/textures/env/keep.webp), as a mask: only its outline is drawn. */
const KEEP = `${import.meta.env.BASE_URL}textures/env/keep.webp`;

const STARS = (() => {
  const rand = seeded(41);
  return Array.from({ length: 90 }, () => ({ x: rand() * 1000, y: rand() * 1000, r: 0.5 + rand() * rand() * 1.3, o: 0.2 + rand() * 0.55 }));
})();

/** Sparks rising slowly through the haze: where each starts (shares of the section), its size, colour and pace. */
const EMBERS = (() => {
  const rand = seeded(97);
  return Array.from({ length: 16 }, (_, i) => ({
    x: 4 + rand() * 92,
    y: 12 + rand() * 84,
    size: 2 + rand() * 2.5,
    hot: i % 3 === 0,
    rise: 90 + rand() * 120,
    drift: (rand() - 0.5) * 50,
    duration: 9 + rand() * 9,
    delay: rand() * 12,
  }));
})();

interface RuinProps {
  /** Its box (CSS, any units). */
  style: CSSProperties;
  /** Mirrored left to right. */
  flip?: boolean;
  /** How strongly it shows through the mist. */
  strength: number;
}

/** A castle far off in the mist: the keep's outline filled with the night's violet, fading to nothing at its foot. */
function Ruin({ style, flip, strength }: RuinProps) {
  return (
    <div
      className="absolute aspect-[598/768]"
      style={{
        ...style,
        opacity: strength,
        transform: flip ? 'scaleX(-1)' : undefined,
        background: 'linear-gradient(180deg, #3A2F78 0%, #2A215C 45%, #1C1744 80%, transparent 100%)',
        maskImage: `url(${KEEP}), linear-gradient(180deg, black 55%, transparent 96%)`,
        WebkitMaskImage: `url(${KEEP}), linear-gradient(180deg, black 55%, transparent 96%)`,
        maskSize: '100% 100%',
        WebkitMaskSize: '100% 100%',
        maskComposite: 'intersect',
        WebkitMaskComposite: 'source-in',
      }}
    />
  );
}

/**
 * The world behind the Experience path, all of it painted with CSS (the 3D stage draws the islands,
 * the gate, the rock and the figure over it): the night sky from the Projects section's navy through
 * violet and back to the contact section's, its stars, the light of the gate above the path, castles
 * far off in the mist to either side, bands of haze, and sparks rising.
 */
export function ExperienceSky({ moving }: { moving: boolean }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden select-none">
      <div className="absolute inset-0 bg-[linear-gradient(180deg,#0A0F1F_0%,#0F0D29_5%,#161239_20%,#1B1546_46%,#171140_70%,#100D2C_90%,#0A0F1F_100%)]" />

      {/* Stars, thinning toward the foot */}
      <svg className="absolute inset-x-0 top-0 h-[70%] w-full" viewBox="0 0 1000 1000" preserveAspectRatio="none">
        {STARS.map((s, i) => (
          <circle key={i} cx={s.x} cy={s.y} r={s.r} fill="#E0E7FF" opacity={s.o * (1 - s.y / 1300)} vectorEffect="non-scaling-stroke" />
        ))}
      </svg>

      {/* The gate's light, above the path's top, and the glow of the path down the middle */}
      <div className="absolute right-[-18%] top-[-6%] h-[1100px] w-[80%] bg-[radial-gradient(closest-side,rgba(167,139,250,0.34),rgba(109,40,217,0.14)_50%,transparent)]" />
      <div className="absolute left-[18%] top-[18%] h-[62%] w-[70%] bg-[radial-gradient(closest-side,rgba(124,58,237,0.16),rgba(76,29,149,0.06)_60%,transparent)]" />
      <div className="absolute -left-[20%] bottom-[-8%] h-[900px] w-[70%] bg-[radial-gradient(closest-side,rgba(139,92,246,0.2),rgba(76,29,149,0.08)_55%,transparent)]" />

      {/* Castles far off in the mist, either side of the path */}
      <Ruin style={{ left: '-5%', top: '16%', width: 'clamp(220px, 26vw, 440px)' }} strength={0.55} />
      <Ruin style={{ right: '-4%', top: '41%', width: 'clamp(200px, 22vw, 380px)' }} flip strength={0.42} />
      <Ruin style={{ left: '-3%', top: '62%', width: 'clamp(180px, 19vw, 320px)' }} flip strength={0.34} />
      <Ruin style={{ right: '-6%', bottom: '-2%', width: 'clamp(240px, 28vw, 480px)' }} strength={0.6} />

      {/* Haze lying across the path */}
      {[26, 48, 70, 90].map((top, i) => (
        <div
          key={top}
          className="absolute inset-x-0 h-[260px] -translate-y-1/2"
          style={{
            top: `${top}%`,
            background: `radial-gradient(60% 50% at ${i % 2 ? 30 : 70}% 50%, rgba(167, 139, 250, 0.1), rgba(124, 58, 237, 0.04) 55%, transparent)`,
          }}
        />
      ))}

      {/* The Projects section's navy, carried a little way down so the sky does not start at a line */}
      <div className="absolute inset-x-0 top-0 h-[240px] bg-[linear-gradient(180deg,#0A0F1F_0%,rgba(10,15,31,0.82)_30%,rgba(10,15,31,0.35)_65%,transparent_100%)]" />

      {/* Sparks rising */}
      {EMBERS.map((e, i) => (
        <motion.span
          key={i}
          className="absolute rounded-full"
          style={{
            left: `${e.x}%`,
            top: `${e.y}%`,
            width: e.size,
            height: e.size,
            background: e.hot ? '#FDBA74' : '#C4B5FD',
            boxShadow: `0 0 ${e.size * 3}px ${e.hot ? 'rgba(251, 146, 60, 0.8)' : 'rgba(167, 139, 250, 0.9)'}`,
          }}
          initial={false}
          animate={moving ? { y: [0, -e.rise], x: [0, e.drift], opacity: [0, 0.9, 0] } : { opacity: 0.5 }}
          transition={moving ? { duration: e.duration, delay: e.delay, repeat: Infinity, ease: 'linear' } : { duration: 0 }}
        />
      ))}
    </div>
  );
}
