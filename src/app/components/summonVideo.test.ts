import { afterEach, describe, expect, it } from 'vitest';
import {
  SUMMON_VIDEO,
  SUMMON_VIDEO_SOURCES,
  placeSummonVideo,
  sparesData,
  summonVideoSource,
  videoClearsText,
} from './summonVideo';

describe('placeSummonVideo', () => {
  const container = new DOMRect(0, 0, 1920, 1080);

  it('maps the poster window in the frame onto the poster on the page', () => {
    const poster = new DOMRect(1300, 80, 587, 1000);
    const box = placeSummonVideo(poster, container);
    const { centerX, top, bottom } = SUMMON_VIDEO.window;
    expect(box.width / box.height).toBeCloseTo(16 / 9);
    // the window's top and bottom land on the poster's
    expect(box.top + top * box.height).toBeCloseTo(poster.top);
    expect(box.top + bottom * box.height).toBeCloseTo(poster.bottom);
    // and its centre on the poster's centre
    expect(box.left + centerX * box.width).toBeCloseTo(poster.left + poster.width / 2);
  });

  it('is relative to the container', () => {
    const poster = new DOMRect(1300, 80, 587, 1000);
    const moved = new DOMRect(100, 50, 1920, 1080);
    const a = placeSummonVideo(poster, container);
    const b = placeSummonVideo(poster, moved);
    expect(b.left).toBeCloseTo(a.left - 100);
    expect(b.top).toBeCloseTo(a.top - 50);
    expect(b.width).toBeCloseTo(a.width);
  });
});

describe('videoClearsText', () => {
  const box = { left: -50, top: 0, width: 2000, height: 1125 };
  // where its empty left part ends, in the container
  const clearEnd = box.left + SUMMON_VIDEO.clearLeft * box.width;

  it('plays where the empty part reaches past the text with the margin to spare', () => {
    expect(videoClearsText(box, clearEnd - SUMMON_VIDEO.textMarginPx)).toBe(true);
    expect(videoClearsText(box, clearEnd - 200)).toBe(true);
  });

  it('does not where the text reaches into the effects', () => {
    expect(videoClearsText(box, clearEnd - SUMMON_VIDEO.textMarginPx + 1)).toBe(false);
    expect(videoClearsText(box, clearEnd + 200)).toBe(false);
  });

  it('does not for a box that could not be measured', () => {
    expect(videoClearsText({ left: NaN, top: NaN, width: NaN, height: NaN }, 100)).toBe(false);
  });
});

describe('summonVideoSource', () => {
  const playing = (types: string[]) =>
    ({ canPlayType: (type: string) => (types.includes(type) ? 'probably' : '') }) as HTMLVideoElement;

  it("takes the first file the element can play, as the element's own choice does", () => {
    const [hevc, webm] = SUMMON_VIDEO_SOURCES;
    expect(summonVideoSource(playing([hevc.type, webm.type]))).toBe(hevc);
    expect(summonVideoSource(playing([webm.type]))).toBe(webm);
    expect(summonVideoSource(playing([]))).toBeUndefined();
  });
});

describe('sparesData', () => {
  const setConnection = (connection: object | undefined) =>
    Object.defineProperty(navigator, 'connection', { value: connection, configurable: true });
  afterEach(() => setConnection(undefined));

  it('is false where the browser does not tell', () => {
    expect(sparesData()).toBe(false);
  });

  it('is true with Save-Data on, or below 4G', () => {
    setConnection({ saveData: false, effectiveType: '4g' });
    expect(sparesData()).toBe(false);
    setConnection({ saveData: true, effectiveType: '4g' });
    expect(sparesData()).toBe(true);
    setConnection({ saveData: false, effectiveType: '3g' });
    expect(sparesData()).toBe(true);
  });
});
