import crystalsImage from '@/assets/env/crystals-violet.webp';

/** A seeded random sequence (mulberry32): the same scenery on every visit. */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface RidgeSpec {
  seed: number;
  /** Its box, in viewBox units. */
  width: number;
  height: number;
  /** Below its lowest point, down to the box's foot: the range's flanks, filled. */
  foot: number;
  /** How high its middle reaches, a share of its sides' height: low, where the cards stand. */
  low: number;
  /** How fast it climbs from its middle to its sides: 1, steadily; more, late. */
  climb: number;
  /** How jagged: each halving of the scale keeps this share of the height's wander. */
  rough: number;
}

/**
 * A mountain range by midpoint displacement: tallest at its box's sides and low in its middle, so it
 * frames the cards. Returns the filled shape and the ridge line along its top (its moonlit edge).
 */
function ridge({ seed, width, height, foot, low, climb, rough }: RidgeSpec) {
  const rand = seeded(seed);
  const n = 256;
  const h = new Array<number>(n + 1).fill(0);
  h[0] = rand();
  h[n] = rand();
  for (let size = n, amp = 1; size > 1; size /= 2, amp *= rough) {
    for (let i = size / 2; i < n; i += size) h[i] = (h[i - size / 2] + h[i + size / 2]) / 2 + (rand() - 0.5) * amp;
  }
  const min = Math.min(...h);
  const span = Math.max(...h) - min || 1;
  const range = height - foot;
  const points = h.map((v, i) => {
    const t = i / n;
    const lift = low + (1 - low) * Math.abs(2 * t - 1) ** climb;
    return `${(t * width) | 0} ${(range * (1 - lift * (0.3 + (0.7 * (v - min)) / span))).toFixed(1)}`;
  });
  const line = `M${points.join(' L')}`;
  return { line, shape: `${line} L${width} ${height} L0 ${height} Z` };
}

/** Far mountains, rising above the side cards; near hills along the ground. */
const FAR = ridge({ seed: 10, width: 2400, height: 560, foot: 100, low: 0.42, climb: 1.1, rough: 0.55 });
const NEAR = ridge({ seed: 29, width: 2400, height: 200, foot: 0, low: 0.3, climb: 1.6, rough: 0.6 });

const STARS = (() => {
  const rand = seeded(5);
  return Array.from({ length: 70 }, () => ({ x: rand() * 1000, y: rand() * 520, r: 0.5 + rand() * rand() * 1.4, o: 0.25 + rand() * 0.6 }));
})();

/** A cluster of crystals standing on the ground at the screen's edge, with their violet light about them. */
function Crystals({ side, width, sink, dim = 1 }: { side: 'left' | 'right'; width: string; sink: number; dim?: number }) {
  return (
    <div
      className={`absolute hidden md:block ${side === 'left' ? 'left-[calc(50%-50vw-28px)]' : 'right-[calc(50%-50vw-18px)] -scale-x-100'}`}
      style={{ width, bottom: `calc(100% - var(--ground) - ${sink}px)` }}
    >
      <span className="absolute inset-x-[-14%] bottom-[8%] top-[4%] rounded-[50%] bg-[radial-gradient(closest-side,rgba(168,85,247,0.34),rgba(124,58,237,0.12)_58%,transparent)]" />
      <img
        src={crystalsImage}
        alt=""
        loading="lazy"
        decoding="async"
        className="relative block w-full"
        style={{ opacity: dim, maskImage: 'linear-gradient(to top, transparent 0%, black 22%)' }}
      />
    </div>
  );
}

/** The night sky behind the whole section: stars, and the moon with its halo. */
export function ProjectsSky() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute inset-0 bg-[linear-gradient(180deg,#0A0F1F_0%,#0C0D25_28%,#120F31_58%,#0B0B1D_80%,#0A0F1F_100%)]" />
      <svg className="absolute inset-x-0 top-0 h-[70%] w-full" viewBox="0 0 1000 520" preserveAspectRatio="xMidYMid slice">
        {STARS.map((s, i) => (
          <circle key={i} cx={s.x} cy={s.y} r={s.r} fill="#E0E7FF" opacity={s.o} />
        ))}
      </svg>
      {/* The moon, below the nav bar, its halo twice its size about it */}
      <div className="absolute right-[3%] top-[76px] w-[clamp(52px,13vw,200px)] sm:right-[7%] sm:top-[104px]">
        <span className="absolute -inset-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(196,181,253,0.22),rgba(139,92,246,0.08)_55%,transparent)]" />
        <img
          src={`${import.meta.env.BASE_URL}textures/env/moon.webp`}
          alt=""
          loading="lazy"
          decoding="async"
          className="relative block w-full select-none opacity-[0.82]"
          style={{ filter: 'saturate(0.6) brightness(0.92) drop-shadow(0 0 26px rgba(196, 181, 253, 0.45))' }}
        />
      </div>
    </div>
  );
}

/**
 * The land the cards stand on: two mountain ranges, violet crystals at either side, mist along the
 * ground and the ground itself. Laid in the carousel's row: `--ground` is where the cards meet the
 * ground (px from the row's top) and `--s` their scale.
 */
export function ProjectsScenery() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute left-1/2 top-0 h-full w-[max(100vw,1100px)] -translate-x-1/2 select-none"
    >
      {/* The glow of the horizon behind the ranges */}
      <div
        className="absolute inset-x-0"
        style={{
          top: 'calc(var(--ground) - 560px * var(--s))',
          height: 'calc(560px * var(--s))',
          background: 'radial-gradient(48% 100% at 50% 100%, rgba(124, 58, 237, 0.26), rgba(76, 29, 149, 0.1) 55%, transparent)',
        }}
      />
      <svg
        className="absolute inset-x-0 w-full"
        style={{ top: 'calc(var(--ground) - 560px * var(--s))', height: 'calc(560px * var(--s))' }}
        viewBox="0 0 2400 560"
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id="projects-far-ridge" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#302A60" />
            <stop offset="0.75" stopColor="#17153A" />
            <stop offset="1" stopColor="#100F28" />
          </linearGradient>
        </defs>
        <path d={FAR.shape} fill="url(#projects-far-ridge)" />
        <path d={FAR.line} fill="none" stroke="#A78BFA" strokeOpacity="0.24" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      </svg>
      {/* Haze lying in the valley at the mountains' feet */}
      <div
        className="absolute inset-x-0"
        style={{
          top: 'calc(var(--ground) - 230px * var(--s))',
          height: 'calc(200px * var(--s))',
          background: 'linear-gradient(180deg, transparent, rgba(139, 92, 246, 0.07) 50%, transparent)',
        }}
      />
      <svg
        className="absolute inset-x-0 w-full"
        style={{ top: 'calc(var(--ground) - 190px * var(--s))', height: 'calc(190px * var(--s))' }}
        viewBox="0 0 2400 190"
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id="projects-near-ridge" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#161631" />
            <stop offset="1" stopColor="#0B0B1A" />
          </linearGradient>
        </defs>
        <path d={NEAR.shape} fill="url(#projects-near-ridge)" />
        <path d={NEAR.line} fill="none" stroke="#C4B5FD" strokeOpacity="0.16" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      </svg>

      {/* Violet crystals at either side, md and up */}
      <Crystals side="left" width="clamp(170px, 17vw, 300px)" sink={26} />
      <Crystals side="right" width="clamp(130px, 12vw, 220px)" sink={20} dim={0.85} />

      {/* The ground, and mist lying along it */}
      <div
        className="absolute inset-x-0"
        style={{ top: 'var(--ground)', height: 300, background: 'linear-gradient(180deg, #0B0B1C 0%, #090A17 45%, transparent 100%)' }}
      />
      <div
        className="absolute inset-x-0"
        style={{
          top: 'calc(var(--ground) - 60px * var(--s))',
          height: 'calc(120px * var(--s))',
          background: 'radial-gradient(50% 50% at 50% 50%, rgba(196, 181, 253, 0.12), rgba(139, 92, 246, 0.05) 60%, transparent)',
        }}
      />
      <div
        className="absolute inset-x-0 h-px"
        style={{ top: 'var(--ground)', background: 'linear-gradient(90deg, transparent, rgba(167, 139, 250, 0.35) 30%, rgba(167, 139, 250, 0.35) 70%, transparent)' }}
      />
    </div>
  );
}
