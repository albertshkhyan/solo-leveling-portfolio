/**
 * Every hand-tweakable value for the hero's 3D scene: the landed dragon's pose, idle motion, look,
 * where it stands at each screen size, the camera and the lights. Save and the page reloads with
 * the new values: the pose is built from these at load, the placement on every layout change.
 */
export const HERO = {
  /**
   * The landed "guardian" pose. It is the `clip` posed in Blender by scripts/blender/guard_pose.py
   * (reared up on the hind legs): change that pose with the SETTINGS in the script, then re-export.
   * The four values below `clip` are only used if the model has no such clip: they build a
   * four-legged pose in code from the model's standing pose instead.
   */
  pose: {
    clip: 'guard',
    /** How far the landed wings are open: 0 = folded as posed in Blender, 1 = spread like sails (the
     *  landing flare), up to 2 = stretched flat to their full span, as in flight. */
    wingSpread: 1.5,
    /** Neck raised toward vertical, spread over the 5 neck bones. */
    neckRaiseDeg: 50,
    /** Head tilt below level, so it looks slightly down at the visitor (degrees). */
    headDownDeg: 12,
    /** Upper wing bone angle above horizontal: higher = wings raised more, taller and narrower. */
    wingElevationDeg: 72,
    /** Wing reach as a fraction of fully spread (0.5 = "half folded"). */
    wingOpen: 0.42,
    /** Which wing is posed; the other is its exact mirror image. */
    mirrorFrom: 'L' as 'L' | 'R',
  },

  /** Seamless idle loop (one breath per period; every value returns to the start each period). */
  idle: {
    /** One breath, in seconds. */
    period: 4,
    /** Chest scale at the top of a breath (1.0 → 1.02). */
    breathScale: 1.02,
    /** Both wings lift by this much at the top of a breath (mirrored), and the head by this much. */
    wingLiftDeg: 4,
    headLiftDeg: 2.5,
    /** Tail sway once landed (1 = normal, 0 = still). */
    tailSway: 1,
    /** Every 10–15 s or so, at random, the head either turns this far toward the character... */
    glanceDeg: 20,
    /** ...or tilts this far to one side. `moveEvery` is the shortest and longest wait (seconds). */
    tiltDeg: 7,
    moveEvery: [10, 15] as [number, number],
    /** The head follows the pointer, at most this far left/right and up/down (degrees). */
    followDeg: 15,
    followPitchDeg: 7,
    /** Seconds between blinks of the eye glow. */
    blinkEvery: 4.7,
    /** A lightning strike makes it look up toward the bolt: this far to that side and up (degrees),
     *  held this long after the flash (seconds) before it looks back. */
    strikeDeg: 10,
    strikeLiftDeg: 6,
    strikeHoldS: 1.2,
    /** Now and then (every 14–22 s or so) it settles its wings: they ease this far toward the
     *  landing spread (0..1) and fold again. */
    wingSettle: 0.35,
    wingSettleEvery: [14, 22] as [number, number],
    /** Standing quiet, its bones are posed every other frame (it is far back: the half rate does not show). */
    halfRate: true,
  },

  /**
   * The flight in. Each `path` point is [how far across the screen from the landing spot (fraction
   * of half the screen width, toward the open side), height on screen (-1 bottom .. 1 top), how far
   * back]. `distance` is how far away it starts, in wingspans. Timings are in choreography.ts (INTRO).
   */
  flight: {
    distance: 20,
    path: [
      [0.26, 0.5, 1],
      [0.22, 0.56, 0.55],
      [0.15, 0.52, 0.27],
      [0.07, 0.4, 0.11],
    ] as [number, number, number][],
  },

  /**
   * The storm behind everything: heavy indigo-black clouds and violet lightning (red is kept for the
   * dragon's veins and edges, so it stands out against a cold sky). Lightning is the only
   * strong light, so between strikes the dragon is close to a silhouette. Visitors who ask for
   * reduced motion get the clouds without the lightning.
   */
  storm: {
    /** 0..1: how much of the sky the clouds cover, and how fast they drift (1 = slow roll, 0 = still). */
    cloudDensity: 0.8,
    cloudSpeed: 1,
    /** Thick cloud, thin cloud edges, and the glow low on the horizon. */
    cloudDark: '#05070f',
    cloudEdge: '#121a3a',
    cloudGlow: '#263a80',
    lightning: {
      /** Shortest and longest wait between strikes (seconds), and how often a second one follows at once. */
      every: [1, 3] as [number, number],
      doubleChance: 0.25,
      /** Overall brightness of bolts and of the flash in the clouds (0 = no lightning). */
      brightness: 1,
      /** The strike that lands with the dragon: this many times brighter. */
      landingStrike: 1.6,
      /** Hot centre of a bolt, and the glow round it. */
      core: '#e4e8ff',
      glow: '#6a4cff',
      /** How many different bolt shapes are drawn (one in three runs sideways inside the clouds). */
      bolts: 6,
      /** Bolts stay out of this fraction of the frame on the left, where the text is. */
      keepClearLeft: 0.4,
      /** How strongly a strike lights the dragon's edges, and how much brighter the embers get. */
      rim: 1.1,
      emberBoost: 1.5,
    },
    /** The dragon's steady edge glow between strikes (0 = pure silhouette). */
    restRim: 0.18,
    /** How much the wing membranes glow between strikes, so the spread wings read against the sky. */
    wingGlow: 0.5,
  },

  /** Scrolling down the page: the dragon opens its wings and flies up out of the frame; scrolling
   *  back brings it down again. */
  scroll: {
    enabled: true,
    /** It is gone once the page has scrolled this fraction of the screen height. */
    goneAt: 0.45,
    /** How high it climbs, in wingspans, and how quickly it follows the scroll (higher = snappier). */
    height: 1.2,
    speed: 1.6,
  },

  /** The roar on the "Summon" button: how far the wings swing open (0 = stay folded, 1 = landing spread). */
  summonWings: 0.85,

  /** How brightly the roar lights the dragon (its lava, edges, glow and the light in its mouth;
   *  1 = full). Low: it stands behind the heading, which a bright roar there competes with. The
   *  summon video's roar is toned down to match (MOUTH_LIGHT, CHEST_LIGHT, MOUTH_GLOW in summon.py). */
  roarGlow: 0.4,

  /** Extra cinematic effects. */
  fx: {
    /** A low sun behind the dragon with light shafts (not on phones). Off: the sky is a storm now. */
    sun: {
      enabled: false,
      /** Where it sits relative to the dragon: degrees to the right (+) or left (-), and above the horizon. */
      azimuthDeg: -7,
      elevationDeg: 3,
      sizeDeg: 1.6,
      color: '#ff5a1e',
      intensity: 2.2,
      /** Light shafts fanning out of it: brightness (0 = none) and how far they reach (degrees). */
      rays: 0.55,
      raysDeg: 26,
    },
    /** Extra rim glow on edges that face the light behind (0 = the plain rim). */
    backRim: 1.5,
    /** Glowing ground fractures at the landing: size relative to the dragon's footprint, peak
     *  brightness, and seconds until they have cooled away. */
    cracks: { size: 2.4, glow: 2.5, coolSeconds: 8 },
    /** Hot vapour and embers from the nostrils on each breath out (strength 0 = off). */
    breath: { particles: 40, strength: 1 },
    /** Fire breath on the way in (when: `fireStart` / `fireEnd` in choreography.ts). */
    fire: {
      enabled: true,
      /** How many flame particles, how big each puff is, and how far the jet carries (1 = normal). */
      particles: 420,
      size: 1,
      reach: 1.7,
      brightness: 1.5,
      /** Hottest at the mouth, then cooling. */
      core: '#fff3c4',
      mid: '#ff8a1e',
      edge: '#d2200c',
      /** The jet is tipped this far below level, and never points left of this (0 = straight at the
       *  camera, higher = more to the right), which keeps it off the text side. */
      aimDownDeg: 42,
      keepRight: 0.45,
      /** How much the far end of the flame is left behind as the dragon flies on (0 = rigid jet). */
      trail: 0.35,
      /** Head raised and jaw opened for the breath (jaw: fraction of the full roar). */
      headRaiseDeg: 10,
      jawOpen: 0.9,
      /** Chest swell on the breath in, the glow of the mouth light, and the smoke after (0 = none). */
      chestSwell: 1.05,
      light: 60,
      smoke: 1,
    },
    /** Mist banked round its feet, so it rises out of the haze: opacity at the ground (0 = none;
     *  it thins out upward) and how high it reaches, as a fraction of its chest's height (0.4 = about
     *  its knees). Thick and high, it washes out the legs. */
    feetMist: { opacity: 0.15, height: 0.4 },
  },

  /** Anime look, to match the drawn character: flat shading tones and an ink outline. */
  toon: {
    /** 0 = the realistic shading, 1 = fully cel shaded. */
    amount: 1,
    /** Light level that counts as fully lit: lower = more of the body in the brightest tone. */
    range: 0.7,
    /** Brightness of the three tones: shadow, mid, lit. */
    tones: [0.07, 0.26, 0.62] as [number, number, number],
    /** Ink line: thickness as a fraction of the body's size (0 = no outline), and its colour. */
    outline: 0.0007,
    outlineColor: '#120202',
  },

  /**
   * The character: the 3D model public/models/jinwoo-rig.glb (the standing model of
   * scripts/blender/wanderer.py and stand_pose.py, rigged with its clips by rig_character.py), drawn
   * where his image sits in the page. He is cel shaded in his own colours with a light fixed to the
   * camera, so the scene's red lights do not stain him. His clips and their timing: RIG in
   * choreography.ts.
   */
  character: {
    /** The poster image's window in the model's own plane (metres from the point between his feet).
     *  Printed by the script as FRAME: copy it here when the model or the poster changes. */
    frame: { left: -0.7064, right: 0.6314, bottom: -0.1133, top: 2.1638 },
    /** He turns toward the pointer by up to this much, and sways this much on his own (degrees). */
    followDeg: 9,
    swayDeg: 3,
    /** Direction toward the light, as the camera sees it: [right, up, toward the viewer]. */
    light: [-0.45, 0.5, 0.75] as [number, number, number],
    /** Where light turns to shadow (-1..1: lower = more of him lit), and the tint of the shadow side. */
    shadeAt: 0.12,
    shade: '#6f6aa6',
    /** Cool highlight on dark cloth and hair that faces the light, and its strength (0 = none). */
    sheen: '#4f7fd6',
    sheenAmount: 0.10,
    /** Edge light from the storm behind him: at rest, and how much a lightning strike adds. */
    rim: 0.55,
    rimFlash: 1.4,
    /** Ink line: thickness as a fraction of his height (0 = no outline), and its colour. */
    outline: 0.0016,
    outlineColor: '#04050b',
    /**
     * The System (the status window of the story), called up by a click on him after ARISE
     * (SYSTEM_OPEN in choreography.ts): he turns his hand over, palm up, the shadow's energy gathers
     * at his palm (PalmEnergy.tsx), and the page materialises the System's profile window beside it
     * (SystemProfileWindow.tsx, from src/data/systemStatus.ts).
     */
    system: {
      /**
       * His palm (metres from between his feet: x to his left, y up, z toward the viewer) and the way
       * it faces, in his rest pose, on his left hand's bone, which carries them into every pose:
       * printed by rig_character.py as PALM (copy it here when the model changes). In the System's
       * pose the palm faces up, in front of his chest.
       */
      palm: [0.0774, 0.9111, 0.2433] as [number, number, number],
      facing: [-0.6653, -0.5417, 0.5138] as [number, number, number],
      /** How far around the point between his eyes (`eyes`, on his head's bone) the window keeps clear: his face (metres). */
      face: 0.16,
      /**
       * The energy (PalmEnergy.tsx): how far out its motes start (metres) and the swirl they gather
       * into, how many and how big, its two rings (radii, metres), its core (across, metres, once
       * gathered), its colours, and how brightly it glows (over the bloom's threshold). About as big
       * as his hand.
       */
      energy: {
        reach: 0.36,
        swirl: 0.055,
        motes: 170,
        size: 0.02,
        rings: [0.06, 0.088] as [number, number],
        core: 0.075,
        cyan: '#00E0FF',
        blue: '#3BA4FF',
        violet: '#9d7bff',
        glow: 1.8,
      },
      /**
       * The window on the screen (systemDom.ts, placeSystemWindow): beside the palm (toward the middle
       * of the screen) or above it, this far from it (CSS px) and this far off his face, kept this far
       * inside the screen's edges and below the navigation bar.
       */
      window: { prefer: 'beside' as 'beside' | 'above', gap: 36, faceGap: 16, margin: 12, top: 76 },
    },
    /**
     * The burst from his open hand at ARISE (AriseBurst.tsx; its timing and sizes, ARISE_BURST in
     * choreography.ts): the summon's shock rings, flash and sparks (scripts/blender/summon.py), live.
     * Drawn additively, brightest over the bloom's threshold.
     */
    burst: {
      /** The two rings' colours (the first orange, the second red), each ring's half-thickness as a
       *  share of its radius (the summon's tori: 0.004 and 0.009 round 0.12), and their brightness. */
      ringColors: ['#ff8a3d', '#ff3b1f'] as [string, string],
      ringWidths: [0.035, 0.075] as [number, number],
      ringGlow: 2.2,
      /** Degrees the rings are turned off square to the camera, so they read as rings, not discs. */
      ringTiltDeg: 28,
      /** The flash in the palm: its radius (metres), colour and brightness. */
      flashRadius: 0.14,
      flashColor: '#ffb06a',
      flashGlow: 2.4,
      /** The sparks: how many (fewer on narrow screens), how big across (metres), their colour and brightness. */
      sparks: 300,
      sparksNarrow: 160,
      sparkSize: [0.012, 0.026] as [number, number],
      sparkColor: '#ff9a4a',
      sparkGlow: 2.6,
    },
    /**
     * The wind in his coat and hair (the model's COLOR_0 alpha says how far each vertex goes): a
     * steady breeze, and the gusts of the dragon's wings and of the power he gathers (metres).
     */
    wind: {
      breeze: 0.02,
      gust: 0.05,
    },
    /**
     * His eyes' light, electric blue, and the energy that streams from his right one (EyeFlame.tsx),
     * drawn as lights over the face so they show through the fringe.
     */
    eyes: {
      /** Where they are: metres from between his feet, x to his left, y up, z toward the viewer (just inside the eyes). */
      left: [-0.123, 1.719, 0.205] as [number, number, number],
      right: [-0.184, 1.705, 0.196] as [number, number, number],
      color: '#55c6ff',
      /** Diameter of each eye's halo (metres), the slit's tilt (radians, outer corner up), and brightness. */
      size: 0.05,
      tilt: 0.2,
      intensity: 0.6,
      /** The trail: its length (metres) and brightness. */
      trail: 0.36,
      trailIntensity: 1.2,
      /** How much brighter everything gets at the apex of ARISE (1 = twice as bright). */
      flare: 1.2,
    },
  },

  /**
   * Igris, the shadow knight who rises out of a pool of shadow at ARISE, kneeling (the model
   * public/models/igris-kneel.glb, scripts/blender/igris_kneel.py), and stands (public/models/igris.glb,
   * scripts/blender/igris.py) when his master calls up the System: a sweep of shadow changes one
   * model into the other (IGRIS_STAND in choreography.ts). He rises at the summon, where the summon
   * scene (scripts/blender/summon.py) puts him, on the beats it was authored to (IGRIS_RISE).
   * Cel shaded like the character, in a shadow's colours, in an aura of shadow flame.
   */
  igris: {
    /**
     * Where he stands, as `summon.py build` prints it (IGRIS): his feet seen in the character's
     * plane (metres from the point between the character's feet, like `character.frame`), how big a
     * metre of him looks there, how far behind the character he really stands (metres: it only
     * decides what hides what), and his turn (degrees, + toward his left).
     */
    place: { x: -0.7968, y: 0.0893, scale: 0.8214, behind: 1.0, yawDeg: -10 },
    /** Where that would put him over the text column (or, on phones, off the screen), he moves in
     *  behind the character, keeping this gap from it (fraction of the viewport width). */
    textGap: 0.02,
    /**
     * His master's shadow, which reaches along the ground from the character's feet to the pool
     * before he rises (IGRIS_RISE.reach): how far toward the pool's centre it goes (1 = all the way),
     * its width there and at the feet (metres, and a share of that), and the glow at its creeping edge.
     */
    reach: { to: 0.95, width: 1.1, narrow: 0.4, glow: 2 },
    light: [-0.45, 0.5, 0.75] as [number, number, number],
    shadeAt: 0.12,
    shade: '#4b4d8c',
    sheen: '#4f7fd6',
    sheenAmount: 0.12,
    /** His edge light is the summoned shadow's blue: at rest, and how much a lightning strike adds. */
    rim: 0.9,
    rimFlash: 1.4,
    outline: 0.0014,
    outlineColor: '#04050b',
    /** While he rises: how far above the pool's surface he is swallowed in shadow (metres), and the
     *  line of light where he comes out of it (brightness, 0 = none). */
    band: 0.45,
    edgeGlow: 2.5,
    /** The pool he rises out of: radius (metres), rim colour and brightness. */
    pool: { radius: 0.9, color: '#7b5cff', glow: 2.2 },
    /** Dark puffs and blue sparks rising out of the pool while he rises. */
    smoke: 48,
    motes: 160,
    /** His eyes' light, which comes on as he finishes rising. Metres from between his feet (x to his
     *  left, y up, z toward the viewer), printed by igris.py as EYES; halo diameter (metres). */
    eyes: {
      left: [0.082, 1.759, 0.07] as [number, number, number],
      right: [0.032, 1.759, 0.106] as [number, number, number],
      color: '#55c6ff',
      size: 0.06,
      intensity: 1.5,
      /** How much brighter they flash as they come on (1 = twice as bright), when the System is
       *  called (he stirs), and with a lightning strike (times the flash). */
      flare: 2,
      stir: 1.6,
      lightning: 0.9,
    },
    /**
     * The kneeling model: he rises in it and keeps it until the System is called. Where its eyes
     * are (igris_kneel.py's EYES line, as `eyes` above), and the sweep of shadow that changes it into
     * the standing model (SWEEP_GLSL): its band (metres), the margin the next model keeps ahead of it,
     * how ragged its edge is, and the glow of its line of light.
     */
    kneel: {
      /** Whether his eyes glow while he kneels (off: they light as the sweep stands him up). */
      eyesLit: false,
      eyes: {
        left: [0.05, 1.03, 0.164] as [number, number, number],
        right: [-0.008, 1.016, 0.16] as [number, number, number],
      },
      band: 0.5,
      margin: 0.08,
      ragged: 0.12,
      edgeGlow: 2.5,
    },
    /**
     * The aura of shadow flame on him (ShadowAura.tsx): a hull of flame around his armour, seen only
     * past his edges (never over the armour), climbing. How far out it reaches (metres) at rest and
     * in a surge; its brightness at rest (the bloom starts at 1) and in a surge (the rise, the
     * stand), the colours of the flames' body and their tips, how fast they climb (m/s) and how
     * fine they are (per metre).
     */
    aura: {
      shell: 0.04,
      shellSurge: 0.1,
      intensity: 0.3,
      surge: 1.6,
      core: '#7b5cff',
      tip: '#3BA4FF',
      climb: 1.2,
      scale: 4.5,
      /** Under the pointer (he is one of the army's summons): this much brighter (1 = twice). */
      focus: 1.4,
    },
    /** Under the pointer: his edge light rises by this much. */
    focusRim: 1.3,
    /**
     * His idle, once he stands: a guardian, alive but disciplined. The slow sway (degrees), the
     * breath (how much taller he gets at the top of one, as a share; seconds per breath) and the
     * nod that goes with it (degrees), and how far he turns toward the pointer (degrees).
     */
    idle: {
      swayDeg: 1.1,
      breath: 0.0055,
      breathS: 4.8,
      nodDeg: 0.5,
      followDeg: 3,
    },
    /**
     * His reaction to the System being called: how far he turns toward the phone (degrees, toward
     * his left), and the burst of shadow at his feet (how many wisps).
     */
    react: {
      attendDeg: 7,
      burst: 56,
    },
    /** The wisps of shadow that leave him now and then (how many a second, idle), their life (s),
     *  size (metres), colours, and how they rise (m/s) and drift. */
    wisps: {
      rate: 3.5,
      life: 1.9,
      size: 0.034,
      bright: '#8d6dff',
      dark: '#0c0820',
      rise: [0.12, 0.4] as [number, number],
      drift: 0.1,
    },
    /** The soft shadow he casts on the ground once the pool has closed (never floating): its size
     *  (metres across and deep) standing and kneeling, its darkness, and the violet at its edge. */
    contact: {
      stand: [1.25, 0.8] as [number, number],
      kneel: [2.0, 1.15] as [number, number],
      opacity: 0.72,
      glow: 0.05,
    },
    /** The wind in his plume and cape (the models' COLOR_0 alpha): his own breeze and gust, as the character's. */
    wind: {
      breeze: 0.025,
      gust: 0.06,
    },
  },

  /** Lava glow between the chest scales; it swells with each breath (low on the breath in, high at the top). */
  lava: { color: '#ff5a14', low: 0.6, high: 2.0 },

  /** Keeps the character the focus: the landed dragon is duller, darker and hazier than him. */
  look: {
    /** 0..1: how much colour the landed dragon loses. */
    desaturate: 0.1,
    /** Brightness multiplier (1 = untouched). */
    dim: 0.35,
    /** 0..1: blend toward the haze colour (`lights.fog`): lower contrast, reads as further away. */
    haze: 0.25,
    /** 0..1 how much dimmer its edge glow and the light through its wings get, standing far back
     *  between strikes (a strike brings them back in full). Without it the body fades but its edges
     *  stay bright, and it reads as a see-through outline instead of a solid creature. */
    rimHaze: 0.6,
    /** Height above the ground (in wingspans) over which its feet sink into the haze. */
    groundFade: 0.06,
    /** Contact shadow under the dragon: opacity, and size relative to its landed width. */
    shadowOpacity: 0.7,
    shadowSize: 0.9,
  },

  /**
   * The world round the dragon (scripts/models/prepare-env.mjs makes the files). Pieces are placed
   * from where the dragon lands, in units of its model's size (`Stage.dragonScale`): x to the
   * right, `back` away from the camera, `up` above the ground. Each model's largest dimension is 1,
   * so `scale` is its width in those units ([x, y, z] to squash one). Everything sits behind the
   * dragon.
   * Only where the dragon is shown, and only once the character is drawn.
   */
  env: {
    /** Brightness multiplier (each piece's `dim` scales it), and per piece, how much of the haze
     *  colour it is blended toward (0..1). */
    dim: 0.32,
    /** Seconds to fade in once loaded (they arrive after the storm is already up). */
    fadeInS: 1.2,
    ruins: {
      url: 'models/env/ruins.glb',
      x: 0.1, back: 1.6, up: 0, yawDeg: -8,
      scale: [1.9, 1.9, 1.9] as [number, number, number],
      dim: 1,
      haze: 0.42,
    },
    ridge: {
      url: 'models/env/ridge.glb',
      x: 2, back: 26, up: -0.3, yawDeg: 0,
      /** Flattened: a long low ridge, not peaks that compete with the dragon's wings. */
      scale: [46, 26, 46] as [number, number, number],
      dim: 0.3,
      haze: 0.45,
    },
    isles: {
      /** Off: the floating rocks crowded the sky and the nav bar; the reference sky is open. */
      enabled: false,
      url: 'models/env/isles.glb',
      /**
       * The download's six rocks, split apart and placed one by one (largest first), so they are
       * scattered over the sky at different depths rather than standing in its rows. `size` is
       * each rock's scale (1 = as in the file), `tiltDeg` its lean, `phase` (0..1) where its bob starts.
       * The only open sky is above the wings: the right wing reaches the top corner behind the
       * character, so they spread from above the left wing (clear of the heading) to over the head.
       * At 1485 × 812 they land at about x 935/705/575/830/1025/330, y 110/60/140/180/40/65 (px).
       */
      rocks: [
        { x: 2.82, up: 9.0, back: 16, size: 5.8, yawDeg: 20, tiltDeg: 5, phase: 0 },
        { x: -1.31, up: 15.2, back: 26, size: 5.7, yawDeg: -40, tiltDeg: -7, phase: 0.35 },
        { x: -1.77, up: 5.59, back: 9, size: 4.1, yawDeg: 75, tiltDeg: 9, phase: 0.7 },
        { x: 2.05, up: 13.7, back: 30, size: 4.6, yawDeg: 130, tiltDeg: -4, phase: 0.2 },
        { x: 5.81, up: 13.6, back: 22, size: 4.5, yawDeg: 200, tiltDeg: 11, phase: 0.55 },
        { x: -7.78, up: 11.92, back: 20, size: 4.5, yawDeg: 260, tiltDeg: -9, phase: 0.85 },
      ],
      /** High up they stand against the dark upper sky, not the bright horizon: little haze, dark. */
      dim: 0.45,
      haze: 0.22,
      /** A slow bob (units, seconds per cycle) and turn (degrees per second, alternating direction). */
      bob: 0.06, bobS: 14, turnDegS: 0.6,
    },
    /** Lightning: how much a strike lights each piece's faces toward it, and its edges. */
    flash: 0.9,
    rim: 0.35,
    /**
     * The ground: the floor tile as it is, grey stone pavers and rocks lit by the scene, with the
     * ember cracks painted in it glowing their own orange, cooling to the shadows' blue as the army
     * rises. `tile` is one tile's size (world units): the camera is barely above the ground, and
     * smaller tiles shrink the pavers past reading and line the cracks up in rows of dots.
     */
    floor: {
      url: 'textures/env/floor.webp',
      tile: 12,
      /** The tile's stone is dark (about 17% grey): lifted this much so it reads under the night's lights. */
      lift: 3,
      /** Until the tile has loaded the ground is plain stone of its average colour. */
      plain: '#2d2b2a',
      /** How strongly the cracks glow: short of the bloom, which only the touchdown's extra glow reaches. */
      glow: 3,
      /** Extra glow at the touchdown, fading with its shock. */
      impactGlow: 2.5,
    },
    /**
     * Dark rocks framing the bottom corners in front of everything, with glowing crystals among them.
     * Placed on the screen, not in the world: x, y are where a piece's centre sits (-1..1 across and
     * up the canvas, past ±1 is off the edge), at `distance` world units from the camera. Rocks are
     * the floating rocks' model (`isles`) turned upside down, so they stand as jagged spires: `rock`
     * picks one of its six (0 = largest), `size` its height in world units. Kept below the text's
     * badges on the left and clear of his boots on the right.
     */
    foreground: {
      url: 'models/env/isles.glb',
      distance: 4.2,
      rocks: [
        { rock: 0, x: -1.0, y: -1.12, size: 1.5, yawDeg: 30, tiltDeg: 6 },
        { rock: 2, x: -0.72, y: -1.18, size: 1.0, yawDeg: 140, tiltDeg: -10 },
        { rock: 5, x: -0.45, y: -1.2, size: 0.7, yawDeg: 220, tiltDeg: 8 },
        { rock: 1, x: 1.04, y: -1.05, size: 1.7, yawDeg: 200, tiltDeg: -6 },
        { rock: 3, x: 0.8, y: -1.18, size: 0.85, yawDeg: 80, tiltDeg: 12 },
      ],
      /** Brightness of their dark stone, the cyan edge light (from the sky behind), and the moon on top. */
      ambient: 0.06,
      rim: 2.2,
      top: 0.45,
      rimColor: '#3fa8ff',
      crystals: [
        /** `height` in world units; `glow` above ~1 blooms. */
        { x: -0.83, y: -0.98, height: 0.42, glow: 2.2, phase: 0 },
        { x: 0.88, y: -1.02, height: 0.34, glow: 2.0, phase: 0.5 },
      ],
      /** Seconds per slow pulse of the crystals' light. */
      pulseS: 5,
    },
    /**
     * After the summon (the sky gone indigo): a full moon in the open sky at the upper left, above
     * the dragon's left wing and below the menu, and a far keep on the horizon (below).
     * The moon is drawn in the sky itself (Sky.tsx), behind its clouds: they drift across it, catch
     * its light at their thin edges, and thin out round it as it comes out.
     */
    moon: {
      url: 'textures/env/moon.webp',
      /** Its centre on the screen, as the foreground's (-1..1 across and up the canvas), and its
       *  diameter in degrees (of the camera's 38° height: 7 is about a fifth of the screen's height). */
      x: -0.56,
      y: 0.5,
      sizeDeg: 7,
      /** Its face, from the darkest seas to the brightest highlands, and their brightness (linear:
       *  past ~1 blooms, so only the brightest rays glow). */
      dark: '#3a4778',
      light: '#eef2ff',
      brightness: 1.15,
      /** Its light, in this colour: in the sky round it, a tight glow at its edge and a wide one
       *  ([strength, reach in moon radii from its edge] each); and on the clouds near it and over
       *  it ([strength, reach]): their thin edges catch it, and show sharp against it. */
      halo: '#7d99ff',
      glow: [0.3, 0.22, 0.08, 2.4] as [number, number, number, number],
      lining: [0.6, 1.3] as [number, number],
      /** The clouds thin out round it as it comes out (0 = not at all, leaving it veiled; 0.3 clears
       *  it), within about this many moon radii of its edge. */
      clear: 0.15,
      clearReach: 1.6,
    },
    /** Under the left wing, where the horizon shows between its edge and the ridge. */
    keep: { url: 'textures/env/keep.webp', x: -8, back: 22, up: -0.15, size: 3, color: '#0b1026' },
  },

  /**
   * Where the dragon stands. Desktop and medium are `anchored`: far back, in the middle, where the
   * summon video leaves it (`place`). Unanchored, a tier uses the guardian placement instead: on the
   * ground in the gap between the text column and the character, a little behind him. Below
   * `mobileBelow` it is hidden and the model is not downloaded.
   */
  layout: {
    /** Width breakpoints (px). */
    mediumBelow: 1280,
    mobileBelow: 768,
    /**
     * Where the summon video leaves the dragon: `summon.py build` prints it as DRAGON (copy it here
     * after moving DRAGON_LOC, DRAGON_SCALE or DRAGON_YAW_DEG in summon_scene.py). The ground under
     * its chest seen on the character's plane (metres from between his feet, x to the screen's
     * right) and the height of its head bone seen there (the page sizes it to reach it); plane metres
     * per model unit there and metres behind him (for reference: the cameras differ, so the page
     * fits it on screen instead); how many times further from the camera than his plane (its depth
     * on the page, for the fog); and its turn (degrees).
     */
    place: { x: -1.5652, y: 0.1885, headY: 1.1208, scale: 2.3962, behind: 14.597, depth: 4.1732, yawDeg: -35 },
    /** Anchored only: the dragon's head stays this far (metres, on his plane) from his eyes, which
     *  keeps it off his head and the trail from his eye, and right of the text by `textGap`
     *  (fraction of the viewport width; its wings may still pass behind the text). */
    keepClear: { head: 0.55, textGap: 0.015 },
    /** The horn tips never go above this height on screen (1 = the very top edge, 0 = the middle). */
    headTop: 0.97,
    /** Height of the horn tips relative to the head bone (used to keep them in frame). */
    hornRoom: 1.14,
    desktop: {
      /** Placed from the summon video (`place` above); the values below are for the guardian placement. */
      anchored: true,
      /** Dragon height (feet to horn tips) as a fraction of the character's height on screen. The
       *  spread wings are not counted: they may run off the top and sides of the screen. */
      heightRatio: 1.15,
      /** true = the wings may spread behind the text column; false = the dragon shrinks to stay clear of it. */
      wingsOverText: true,
      /** World units behind the character's plane (more = feet a bit higher on screen). */
      behind: 6,
      /** How far it may tuck behind him, as a fraction of the character image's width. */
      overlap: 1.0,
      /** Sideways nudge of its centre within the free space (fraction of that space, + = right). */
      nudge: 0,
      /** Gap kept from the text column (fraction of the viewport width). */
      gap: 0.025,
      /** Three-quarter turn (degrees, 0 = facing the visitor): - turns its head toward the screen
       *  centre with the tail behind him; + turns it toward him, but the tail then needs room on the
       *  text side, so it comes out smaller. */
      yawDeg: -25,
    },
    medium: {
      anchored: true,
      heightRatio: 1.0,
      wingsOverText: true,
      behind: 4,
      overlap: 1.0,
      nudge: -0.2,
      gap: 0.02,
      yawDeg: -20,
    },
  },

  /**
   * The charge before the summon: while Summon is pointed at, held down on a touch screen, or
   * focused, the scene gathers itself. His eyes flare, faint lightning flickers, and the pool Igris
   * will rise from starts to glow where he will stand. Let go, and it dies away.
   */
  charge: {
    /** Seconds to build to full, and to die away. */
    riseS: 1.4,
    fallS: 0.6,
    /** After the click it holds this long (s), until the summon's own light is up (his eyes flare at
     *  the word, Igris's pool opens), then dies away: no dip between the two. */
    holdS: 1.0,
    /** How far his eyes and their trail go toward the flare of ARISE at full charge (1 = all the way). */
    eyes: 0.8,
    /** Faint strikes, one every `every` seconds (a range), at most this bright (a summon strike is 1). */
    every: [0.3, 0.8] as [number, number],
    flash: 0.4,
    /** Igris's pool: its glow as a share of its glow while he rises, and its size as a share of its radius. */
    pool: 0.45,
    poolSize: 0.7,
    /** The camera leans in this far (world units along the view axis). */
    pushIn: 0.1,
    /** His ink line turns electric blue at full charge (linear RGB, a touch over the bloom's threshold), and thickens by this share. */
    outline: [0.14, 0.46, 1.3] as [number, number, number],
    outlineGrow: 0.7,
  },

  /** The camera every layout is computed from (the character billboard uses it too). */
  camera: {
    z: 10,
    fovDeg: 38,
    /** Looks slightly up, so the horizon sits low and the sky dominates. */
    pitchDeg: 12,
    /** Distance from the camera to the character's billboard. */
    characterDistance: 9,
    /**
     * Camera moves (world units along the view axis; 0 turns one off). They all return to rest,
     * so the layout above is unaffected once the dragon has landed.
     */
    /** Eases back this far while the dragon flies in, then pushes in to meet the landing. */
    introPullBack: 0.7,
    /** Knocked back this far by the touchdown, recovering over about a second. */
    impactKick: 0.3,
    /** Leans in this far at the peak of a roar. */
    roarPushIn: 0.18,
    /** Slow idle drift, sideways and up/down. */
    drift: 0.03,
  },

  /** The light rig: a cold indigo night, cyan edge light on the characters, a red rim on the dragon. */
  lights: {
    /** Fog / haze colour: the sky's horizon band, so distance dissolves into it. Like `hemiSky`,
     *  read as a linear (not sRGB) colour, which keeps the original look. */
    fog: '#0a1228',
    fogDensity: 0.011,
    /** Sky and ground bounce. */
    hemiSky: '#2a3c8c',
    hemiGround: '#04060f',
    hemiIntensity: 0.9,
    /** Cool moonlight key from above the camera. */
    key: '#cfdcff',
    keyIntensity: 1.5,
    keyPosition: [4, 9, 12] as [number, number, number],
    /** Steady rim lights from behind (lightning adds the rest): A cyan, from the left, the main edge
     *  light on the characters; B red, from the right, keeps a hot edge on the dragon. */
    rimA: '#3fa8ff',
    rimAIntensity: 1.6,
    rimAPosition: [-6, 4, -10] as [number, number, number],
    rimB: '#ff3b1f',
    rimBIntensity: 1.1,
    rimBPosition: [7, 1, -8] as [number, number, number],
  },
} as const;

// Short names used around the scene code.
export const HERO_POSE = HERO.pose;
export const HERO_IDLE = HERO.idle;
export const HERO_LOOK = HERO.look;
export const HERO_LAYOUT = HERO.layout;
