import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { projects } from '@/data/projects';
import { PROJECT_PREVIEWS, isVideo, mediaUrl, previewFor } from '@/data/projectPreviews';
import { DEVICE_MODELS, DEVICE_SETS, SCREEN_SIZE, deviceSetFor, glassDepth, type DeviceSetName } from './devices';
import { IDLE, focusReducer, isAway, type FocusState } from './focus';
import { flatScreen, focusArea, screenDesign } from './focusLayout';
import { cardPose, focusPose, glassQuad, pathFor, poseAt, toScreen, type ViewRect } from './focusPose';
import { createFloatClock } from './platform';
import { canScroll } from './scrollLock';

const a = { project: 2, layer: 0 };
const b = { project: 2, layer: 1 };

describe('focusReducer', () => {
  const hovered: FocusState = { phase: 'hovered', target: a };

  it('points at a device and lets it go', () => {
    expect(focusReducer(IDLE, { type: 'hover', target: a })).toEqual(hovered);
    expect(focusReducer(hovered, { type: 'hover', target: a })).toBe(hovered);
    expect(focusReducer(hovered, { type: 'hover', target: b })).toEqual({ phase: 'hovered', target: b });
    expect(focusReducer(hovered, { type: 'unhover', target: b })).toBe(hovered);
    expect(focusReducer(hovered, { type: 'unhover', target: a })).toBe(IDLE);
  });

  it('flies a chosen device to the viewer and back, ignoring the pointer meanwhile', () => {
    const approaching = focusReducer(hovered, { type: 'select', target: a });
    expect(approaching).toEqual({ phase: 'approaching', target: a });
    expect(focusReducer(IDLE, { type: 'select', target: b })).toEqual({ phase: 'approaching', target: b });
    expect(focusReducer(approaching, { type: 'hover', target: b })).toBe(approaching);
    expect(focusReducer(approaching, { type: 'select', target: b })).toBe(approaching);
    const focused = focusReducer(approaching, { type: 'arrived' });
    expect(focused).toEqual({ phase: 'focused', target: a });
    expect(focusReducer(focused, { type: 'unhover', target: a })).toBe(focused);
    const returning = focusReducer(focused, { type: 'dismiss' });
    expect(returning).toEqual({ phase: 'returning', target: a });
    expect(focusReducer(returning, { type: 'arrived' })).toBe(returning);
    expect(focusReducer(returning, { type: 'returned' })).toBe(IDLE);
  });

  it('can be closed while it flies, and had again while it goes back', () => {
    const approaching: FocusState = { phase: 'approaching', target: a };
    const returning = focusReducer(approaching, { type: 'dismiss' });
    expect(returning.phase).toBe('returning');
    expect(focusReducer(returning, { type: 'select', target: a })).toEqual(approaching);
    // Another device waits until this one is back.
    expect(focusReducer(returning, { type: 'select', target: b })).toBe(returning);
    expect(focusReducer(IDLE, { type: 'dismiss' })).toBe(IDLE);
    expect(focusReducer(IDLE, { type: 'returned' })).toBe(IDLE);
  });

  it('holds the carousel still while a device is off its card', () => {
    expect(['idle', 'hovered', 'approaching', 'focused', 'returning'].map((p) => isAway(p as FocusState['phase']))).toEqual([false, false, true, true, true]);
  });
});

/** A picture of `set` drawn at (120, 80), 480 px wide. */
function pictureRect(name: DeviceSetName): ViewRect {
  const set = DEVICE_SETS[name];
  return { left: 120, top: 80, width: 480, height: (480 * set.height) / set.width };
}

describe('the flight (focusPose)', () => {
  const layers = (Object.keys(DEVICE_SETS) as DeviceSetName[]).flatMap((name) => DEVICE_SETS[name].layers.map((layer, i) => ({ name, layer, i })));

  it.each(layers)('starts with the live $name model ($i) where its picture shows its glass', ({ name, layer }) => {
    const set = DEVICE_SETS[name];
    const model = DEVICE_MODELS[layer.kind];
    const rect = pictureRect(name);
    const card = cardPose(set, layer, model, rect);
    const quad = glassQuad(model, poseAt(pathFor(card, card.pose, model), 0));
    layer.corners.forEach(([x, y], k) => {
      // Within a pixel or so, on a picture 480 px wide.
      expect(Math.abs(quad[k][0] - (rect.left + x * rect.width))).toBeLessThan(1.5);
      expect(Math.abs(quad[k][1] - (rect.top + y * rect.height))).toBeLessThan(1.5);
    });
  });

  it.each(['laptop', 'phone'] as const)('brings the %s to its place before the viewer, whole, as large as fits', (kind) => {
    const set = DEVICE_SETS[kind === 'laptop' ? 'laptop' : 'phones'];
    const layer = set.layers[set.layers.length - 1];
    const model = DEVICE_MODELS[kind];
    const card = cardPose(set, layer, model, pictureRect(kind === 'laptop' ? 'laptop' : 'phones'));
    const area = focusArea(kind, 1440, 900);
    const to = focusPose(model, kind, card.scale, area);
    const path = pathFor(card, to, model);
    const end = poseAt(path, 1);
    expect(end.focal).toBeCloseTo(to.focal, 6);
    // Its box, on the screen: inside the area, filling it one way.
    const xs: number[] = [];
    const ys: number[] = [];
    for (const x of [model.box.min[0], model.box.max[0]])
      for (const y of [model.box.min[1], model.box.max[1]])
        for (const z of [model.box.min[2], model.box.max[2]]) {
          const [sx, sy] = toScreen(new THREE.Vector3(x, y, z).applyMatrix4(end.matrix), end.focal, end.centre);
          xs.push(sx);
          ys.push(sy);
        }
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    expect(x0).toBeGreaterThan(area.left - 1);
    expect(x1).toBeLessThan(area.left + area.width + 1);
    expect(y0).toBeGreaterThan(area.top - 1);
    expect(y1).toBeLessThan(area.top + area.height + 1);
    expect(Math.max((x1 - x0) / area.width, (y1 - y0) / area.height)).toBeCloseTo(1, 2);
    // Its glass faces the viewer: its corners make a rectangle, square to the screen (within a twentieth of a pixel).
    const quad = glassQuad(model, end);
    expect(quad[0][1]).toBeCloseTo(quad[1][1], 1);
    expect(quad[0][0]).toBeCloseTo(quad[3][0], 1);
  });

  it('comes nearer all the way, its distance shrinking by the same share each step', () => {
    const set = DEVICE_SETS.laptop;
    const model = DEVICE_MODELS.laptop;
    const card = cardPose(set, set.layers[0], model, pictureRect('laptop'));
    const path = pathFor(card, focusPose(model, 'laptop', card.scale, focusArea('laptop', 1440, 900)), model);
    const depth = (e: number) => -new THREE.Vector3().copy(path.pivot).applyMatrix4(poseAt(path, e).matrix).z;
    expect(depth(0)).toBeCloseTo(-card.pose.at.z, 6);
    expect(depth(1)).toBeCloseTo(-path.to.at.z, 6);
    expect(depth(0.25) / depth(0)).toBeCloseTo(depth(0.75) / depth(0.5), 6);
    expect(depth(0.5)).toBeLessThan(depth(0.25));
  });

  it('starts nearer by the lift a card gave the device it tilted', () => {
    const set = DEVICE_SETS.laptop;
    const model = DEVICE_MODELS.laptop;
    const flat = cardPose(set, set.layers[0], model, pictureRect('laptop'));
    const lifted = cardPose(set, set.layers[0], model, pictureRect('laptop'), { x: 0.05, y: -0.08, lift: 0.02 });
    expect(lifted.pose.at.z).toBeCloseTo(flat.pose.at.z * 0.98, 6);
    expect(lifted.pose.turn.angleTo(flat.pose.turn)).toBeGreaterThan(0.05);
  });
});

describe('glassDepth', () => {
  it("is the depth the flight starts from, and puts a set's front device nearer than the one behind", () => {
    for (const name of Object.keys(DEVICE_SETS) as DeviceSetName[]) {
      const set = DEVICE_SETS[name];
      set.layers.forEach((layer) => {
        const card = cardPose(set, layer, DEVICE_MODELS[layer.kind], pictureRect(name));
        expect(glassDepth(layer)).toBeCloseTo(-card.pose.at.z, 6);
      });
      for (let i = 1; i < set.layers.length; i++) expect(glassDepth(set.layers[i])).toBeLessThan(glassDepth(set.layers[i - 1]));
    }
  });
});

describe('focusLayout', () => {
  it('leaves room above for the close button and below for the caption, on any screen', () => {
    for (const [w, h] of [
      [1440, 900],
      [1920, 1080],
      [390, 844],
      [768, 1024],
    ]) {
      for (const kind of ['laptop', 'phone'] as const) {
        const area = focusArea(kind, w, h);
        expect(area.left).toBeGreaterThanOrEqual(0);
        expect(area.left + area.width).toBeLessThanOrEqual(w);
        expect(area.top).toBeGreaterThanOrEqual(64);
        expect(h - area.top - area.height).toBeGreaterThanOrEqual(112);
      }
    }
  });

  it("lays a screen out at its glass's proportions, at a size that reads", () => {
    const laptop = screenDesign('laptop', { width: 900, height: 551 });
    expect(laptop.width / laptop.height).toBeCloseTo(SCREEN_SIZE.laptop.width / SCREEN_SIZE.laptop.height, 1);
    expect(laptop.width).toBeGreaterThanOrEqual(900);
    expect(screenDesign('laptop', { width: 4000, height: 2449 }).width).toBe(1200);
    expect(screenDesign('laptop', { width: 200, height: 122 }).width).toBeGreaterThanOrEqual(200);
    const phone = screenDesign('phone', { width: 260, height: 570 });
    expect(phone.height).toBeGreaterThanOrEqual(600);
    expect(phone.height).toBeLessThanOrEqual(900);
    expect(phone.width / phone.height).toBeCloseTo(SCREEN_SIZE.phone.width / SCREEN_SIZE.phone.height, 2);
  });

  it('fits a flat screen inside the area, centred, at its glass proportions', () => {
    const area = focusArea('phone', 390, 844);
    const flat = flatScreen('phone', 390, 844);
    expect(flat.width / flat.height).toBeCloseTo(SCREEN_SIZE.phone.width / SCREEN_SIZE.phone.height, 6);
    expect(flat.left).toBeGreaterThanOrEqual(area.left - 1e-9);
    expect(flat.top).toBeGreaterThanOrEqual(area.top - 1e-9);
    expect(flat.left + flat.width).toBeLessThanOrEqual(area.left + area.width + 1e-9);
    expect(flat.top + flat.height).toBeLessThanOrEqual(area.top + area.height + 1e-9);
    expect(flat.left - area.left).toBeCloseTo(area.left + area.width - (flat.left + flat.width), 6);
  });
});

describe('PROJECT_PREVIEWS', () => {
  it('has a preview for each platform each project was built for, and none for any other', () => {
    expect(Object.keys(PROJECT_PREVIEWS).sort()).toEqual(projects.map((p) => p.name).sort());
    for (const project of projects) {
      expect(Object.keys(PROJECT_PREVIEWS[project.name]).sort()).toEqual([...project.platforms].sort());
      // A set shows the devices its platforms call for.
      expect(['laptop', 'phones', 'both']).toContain(deviceSetFor(project.platforms));
    }
  });

  it('falls back to the demo, and finds media under the base unless given a full address', () => {
    expect(previewFor({ ...projects[0], name: 'Nothing' }, 'web')).toEqual({ kind: 'interactive' });
    expect(mediaUrl('previews/a.mp4')).toBe(`${import.meta.env.BASE_URL}previews/a.mp4`);
    expect(mediaUrl('https://example.com/a.mp4')).toBe('https://example.com/a.mp4');
    expect(mediaUrl('/a.webp')).toBe('/a.webp');
    expect(isVideo('previews/a.MP4?v=2')).toBe(true);
    expect(isVideo('previews/a.webm')).toBe(true);
    expect(isVideo('previews/a.webp')).toBe(false);
  });
});

describe('createFloatClock', () => {
  it('stands still while held and goes on from there when let go', () => {
    const clock = createFloatClock();
    expect(clock.now(1000)).toBe(1000);
    clock.hold(1000);
    clock.hold(1200);
    expect(clock.now(1500)).toBe(1000);
    clock.release(1600);
    expect(clock.now(1700)).toBe(1100);
    clock.release(1800);
    expect(clock.now(1900)).toBe(1300);
  });
});

describe('canScroll', () => {
  /** A box that scrolls down (by 200 px), at `top`. */
  function scroller(top: number) {
    const root = document.createElement('div');
    const box = document.createElement('div');
    const inner = document.createElement('p');
    box.style.overflowY = 'auto';
    Object.defineProperty(box, 'scrollHeight', { value: 600 });
    Object.defineProperty(box, 'clientHeight', { value: 400 });
    box.scrollTop = top;
    box.append(inner);
    root.append(box);
    document.body.append(root);
    return { root, inner };
  }

  it('lets the screen scroll where it still can, and nothing else', () => {
    const atTop = scroller(0);
    expect(canScroll(atTop.inner, atTop.root, 0, 1)).toBe(true);
    expect(canScroll(atTop.inner, atTop.root, 0, -1)).toBe(false);
    expect(canScroll(atTop.inner, atTop.root, 1, 0)).toBe(false);
    const atEnd = scroller(200);
    expect(canScroll(atEnd.inner, atEnd.root, 0, 1)).toBe(false);
    expect(canScroll(atEnd.inner, atEnd.root, 0, -1)).toBe(true);
    // Outside the screen, nothing scrolls.
    expect(canScroll(document.body, atTop.root, 0, 1)).toBe(false);
    expect(canScroll(atTop.inner, null, 0, 1)).toBe(false);
  });
});
