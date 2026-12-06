import * as THREE from 'three';

/**
 * Mutable per-frame state shared between the dragon, the character and the scene effects.
 * Written in useFrame and read by other useFrame callbacks; kept outside React state so it
 * never triggers re-renders.
 */
export interface Director {
  /** Seconds of scene time (paused while off-screen). */
  time: number;
  /** Added to `time` for the entrance beats; jumps forward when the intro is skipped. */
  introOffset: number;
  /** The entrance was skipped (or already seen): no touchdown burst, no intro roar. */
  introSkipped: boolean;
  /** 0..1 roar intensity. */
  roar: number;
  /** Increments each time a roar starts, so the shockwave can retrigger. */
  roarId: number;
  /** 0..1 lightning flash, and the sky direction it comes from. */
  flash: number;
  flashDir: THREE.Vector3;
  /** Changes with every strike (picks the bolt), and whether it is the big one at the landing. */
  flashSeed: number;
  flashBig: boolean;
  /** 0..1 red Kamish → blue shadow soldier. */
  shadow: number;
  /** Scene time Igris's rise started (the summon), or null while he has not been summoned. */
  igrisAt: number | null;
  /** Scene time the summon started (the shout, the gesture), or null before it. */
  summonAt: number | null;
  /** 0..1: the flare of ARISE on the character (his eyes and their trail), with his gesture. */
  arise: number;
  /** The burst from his open hand at ARISE (AriseBurst.tsx, ARISE_BURST): the scene time it went off
   *  (null before), where (world), and the world's units per metre there. */
  ariseBurstAt: number | null;
  ariseBurstPoint: THREE.Vector3;
  ariseBurstScale: number;
  /** Scene time the System was first called up (he was clicked after ARISE), or null before: Igris stands then. */
  systemAt: number | null;
  /** Scene time the System's window was last opened (SYSTEM_OPEN), or null while it is closed. */
  systemOpenAt: number | null;
  /** World position of the point between Igris's feet: where he stands, or will rise. */
  igrisFeet: THREE.Vector3;
  /** Summon is being charged (pointed at, held or focused), and how far the charge has built
   *  (0..1, eased; it builds and dies away over HERO.charge.riseS and fallS). */
  charging: boolean;
  charge: number;
  /** Camera shake amplitude in world units. */
  shake: number;
  /** 0..1 wind from the wings at the character (hair, coat, mist, embers). */
  gust: number;
  /** Scene time of the touchdown, or -1 before it. */
  impactTime: number;
  /** 0..1 global fade-in of the storm. */
  fadeIn: number;
  /** World position of the dragon's chest and its wingspan in world units. */
  dragonPosition: THREE.Vector3;
  dragonSpan: number;
  /** Height of the dragon's lowest point above the ground (for the contact shadow). */
  dragonAltitude: number;
  /** Width of the dragon's contact shadow on the ground (world units). */
  footprint: number;
  /** World position of the snout and the direction it points, for the breath. */
  mouth: THREE.Vector3;
  mouthDir: THREE.Vector3;
  /** 0..1: landed, wings folded, idling. */
  idle: number;
  /** 0..1 fire breath, and the smoke that trails after it. */
  fire: number;
  fireSmoke: number;
  /** 0..1 target for the scroll fly-away (set from the page scroll), and where it is now. */
  flyTarget: number;
  fly: number;
  /** Pointer in normalised device coordinates (-1..1), tracked on window. */
  pointer: THREE.Vector2;
  /**
   * The shadow army (army/ShadowArmy.tsx): called (clicked: its circles hold from then on), and the
   * scene time its summon started (the shout, the word ARISE 1 s later), or null before that.
   */
  armyCalled: boolean;
  armyAt: number | null;
  /** The summon under the pointer or focused (its slot, 0 = none), and the one whose window is open. */
  armyFocus: number;
  armySelected: number;
  /**
   * Phones: the army is a carousel behind him (army/carousel.ts). The summon in front (its index in
   * the army), how far a finger has dragged the row from it (CSS px, + to the right), and where the
   * row is now (an index, between summons while it moves; NaN until it is first placed).
   */
  carouselIndex: number;
  carouselDrag: number;
  carouselPos: number;
  /** Igris's place in that row (ShadowArmy sets it, Igris.tsx stands him there), while there is one. */
  igrisCarousel: { on: boolean; matrix: THREE.Matrix4 };
  /**
   * Igris as Igris.tsx last placed him: his ground frame (metres from between his feet to the world),
   * his feet across the character's plane (metres), how far he has stood up (0 kneeling, 1 standing),
   * and whether he is drawn.
   */
  igrisFrame: THREE.Matrix4;
  igrisPlaneX: number;
  igrisStand: number;
  igrisShown: boolean;
}

export function createDirector(): Director {
  return {
    time: 0,
    introOffset: 0,
    introSkipped: false,
    roar: 0,
    roarId: 0,
    flash: 0,
    flashDir: new THREE.Vector3(-0.3, 0.5, -1).normalize(),
    flashSeed: 0,
    flashBig: false,
    shadow: 0,
    igrisAt: null,
    summonAt: null,
    arise: 0,
    ariseBurstAt: null,
    ariseBurstPoint: new THREE.Vector3(),
    ariseBurstScale: 1,
    systemAt: null,
    systemOpenAt: null,
    igrisFeet: new THREE.Vector3(),
    charging: false,
    charge: 0,
    shake: 0,
    gust: 0,
    impactTime: -1,
    fadeIn: 0,
    dragonPosition: new THREE.Vector3(),
    dragonSpan: 10,
    dragonAltitude: 100,
    footprint: 1,
    mouth: new THREE.Vector3(),
    mouthDir: new THREE.Vector3(0, 0, 1),
    idle: 0,
    fire: 0,
    fireSmoke: 0,
    flyTarget: 0,
    fly: 0,
    pointer: new THREE.Vector2(),
    armyCalled: false,
    armyAt: null,
    armyFocus: 0,
    armySelected: 0,
    carouselIndex: 0,
    carouselDrag: 0,
    carouselPos: NaN,
    igrisCarousel: { on: false, matrix: new THREE.Matrix4() },
    igrisFrame: new THREE.Matrix4(),
    igrisPlaneX: NaN,
    igrisStand: 0,
    igrisShown: false,
  };
}

export const KAMISH_RED = new THREE.Color('#ff3b1f');
export const EMBER_RED = new THREE.Color('#ff5a26');
export const SHADOW_BLUE = new THREE.Color('#3BA4FF');
/** The characters' edge light before the summon: the cold sky behind them. */
export const SKY_CYAN = new THREE.Color('#3fa8ff');
export const SHADOW_VIOLET = new THREE.Color('#7b5cff');
