/**
 * The pre-rendered summon (scripts/blender/summon.py): 4 s of transparent video played over the
 * live storm when "Summon" is clicked, laid so that the video's character sits exactly where the
 * live one is drawn (both are fitted to the poster image's window, HERO.character.frame).
 */
export const SUMMON_VIDEO = {
  /** VP9 with alpha (Chrome, Firefox, Edge) and HEVC with alpha (Safari). Bump `?v=` after a new render. */
  webm: `${import.meta.env.BASE_URL}video/summon.webm?v=11`,
  hevc: `${import.meta.env.BASE_URL}video/summon.mov?v=11`,
  aspect: 16 / 9,
  /**
   * Where the poster's window falls in the video frame, as fractions of the frame (0..1 from its
   * top left). Printed by `summon.py render` as POSTER WINDOW: copy it here when the camera changes.
   */
  window: { centerX: 0.734, top: 0.1484, bottom: 1.0175 },
  /** Cross-fade between the live dragon and character and the video's, at each end (ms). */
  fadeMs: 300,
  /** If the video has not started by then (slow network), the live summon plays instead (ms). */
  startWithinMs: 1500,
  /** Its length, until the element knows it (s). */
  durationS: 4,
  /** Once playing, if it has not ended this long after its length (stalled), it is cut (ms). */
  stallGraceMs: 1500,
  /**
   * Once the live scene is drawn, the video is downloaded ahead of the click when the browser is
   * next idle, or after this at the latest (ms).
   */
  preloadWithinMs: 3000,
  /** Only where the text sits beside the character. */
  minWidth: 768,
  /** The frame's left share that the render keeps empty for the text (LEFT_FREE in summon.py). */
  clearLeft: 0.46,
  /**
   * How far that empty part must reach past the text's right edge (px). Only the first strike's
   * glow crosses the line: under a third opaque, up to 5 % of the frame further left, for a sixth
   * of a second. Raise this to keep the text clear of that too.
   */
  textMarginPx: 0,
};

/**
 * The video's files in the order the element tries them, with the type each is tested for: Safari
 * takes the HEVC (it plays QuickTime), the others report no support for it and take the VP9.
 */
export const SUMMON_VIDEO_SOURCES = [
  { src: SUMMON_VIDEO.hevc, type: 'video/quicktime; codecs="hvc1"' },
  { src: SUMMON_VIDEO.webm, type: 'video/webm; codecs="vp9"' },
] as const;

/** The file `video` plays of those: the first whose type it can play, the element's own choice. */
export function summonVideoSource(video: HTMLVideoElement) {
  return SUMMON_VIDEO_SOURCES.find((source) => video.canPlayType(source.type) !== '');
}

/**
 * Whether the browser asks to spare the visitor's data: Save-Data is on, or the connection is
 * slower than 4G, where the 3 to 7 MB download would rarely finish in time to be used anyway.
 * Only Chromium tells; elsewhere this is false.
 */
export function sparesData(): boolean {
  const { connection } = navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  };
  if (!connection) return false;
  return !!connection.saveData || (connection.effectiveType !== undefined && connection.effectiveType !== '4g');
}

export interface VideoBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The video's box, in pixels relative to `container`, that puts its poster window on `poster`. */
export function placeSummonVideo(poster: DOMRect, container: DOMRect, video = SUMMON_VIDEO): VideoBox {
  const { centerX, top, bottom } = video.window;
  const height = poster.height / (bottom - top);
  const width = height * video.aspect;
  return {
    left: poster.left - container.left + poster.width / 2 - centerX * width,
    top: poster.top - container.top - top * height,
    width,
    height,
  };
}

/**
 * Whether the video's empty left part, laid at `box`, clears text that reaches `textRight` (both in
 * the container's pixels). Where it doesn't, its lightning and wings would run behind the text.
 */
export function videoClearsText(box: VideoBox, textRight: number, video = SUMMON_VIDEO): boolean {
  return box.left + video.clearLeft * box.width >= textRight + video.textMarginPx;
}

/** The rightmost edge, in viewport pixels, of the text and buttons inside `el`. */
export function textRightEdge(el: HTMLElement): number {
  let right = -Infinity;
  const range = document.createRange();
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim()) continue;
    range.selectNodeContents(node);
    right = Math.max(right, range.getBoundingClientRect().right);
  }
  el.querySelectorAll('button').forEach((button) => {
    right = Math.max(right, button.getBoundingClientRect().right);
  });
  return right;
}

/** Whether to play the video at all: wide screens only, and never for reduced motion (it flashes). */
export function summonVideoAllowed(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.innerWidth >= SUMMON_VIDEO.minWidth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}
