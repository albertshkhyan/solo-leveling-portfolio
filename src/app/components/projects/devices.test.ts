import { describe, expect, it } from 'vitest';
import { projects } from '@/data/projects';
import { DEVICE_MODELS, DEVICE_SETS, SCREEN_SIZE, deviceKey, deviceSetFor, outlinePath, pictureIn, quadIn, quadTransform, type Point, type Quad } from './devices';

/** Where the CSS matrix3d puts a point of the box. */
function apply(matrix: string, x: number, y: number): [number, number] {
  const m = matrix.slice('matrix3d('.length, -1).split(',').map(Number);
  const w = m[3] * x + m[7] * y + m[15];
  return [(m[0] * x + m[4] * y + m[12]) / w, (m[1] * x + m[5] * y + m[13]) / w];
}

describe('quadTransform', () => {
  const box = { width: 490, height: 300 };
  const corners = (q: Quad) => {
    const m = quadTransform(box.width, box.height, q);
    return [apply(m, 0, 0), apply(m, box.width, 0), apply(m, box.width, box.height), apply(m, 0, box.height)];
  };

  it('puts the box corners on a perspective quad', () => {
    const quad: Quad = [[70.1, 6.2], [190.4, 10.9], [179.6, 121.2], [60.9, 100.8]];
    corners(quad).forEach((p, i) => {
      expect(p[0]).toBeCloseTo(quad[i][0], 6);
      expect(p[1]).toBeCloseTo(quad[i][1], 6);
    });
  });

  it('is a plain scale and move for a rectangle', () => {
    const quad: Quad = [[10, 20], [255, 20], [255, 170], [10, 170]];
    const m = quadTransform(box.width, box.height, quad);
    expect(apply(m, box.width / 2, box.height / 2)).toEqual([132.5, 95]);
    expect(m).toBe('matrix3d(0.5,0,0,0,0,0.5,0,0,0,0,1,0,10,20,0,1)');
  });

  it('lands every screen of every device picture inside its picture', () => {
    for (const set of Object.values(DEVICE_SETS)) {
      for (const screen of set.layers) {
        const quad = quadIn(screen.corners, 288, 190);
        const { width, height } = SCREEN_SIZE[screen.kind];
        const m = quadTransform(width, height, quad);
        // The middle of the screen falls inside the quad's bounds, and its corners on the quad's.
        const [cx, cy] = apply(m, width / 2, height / 2);
        const xs = quad.map((p) => p[0]);
        const ys = quad.map((p) => p[1]);
        expect(cx).toBeGreaterThan(Math.min(...xs));
        expect(cx).toBeLessThan(Math.max(...xs));
        expect(cy).toBeGreaterThan(Math.min(...ys));
        expect(cy).toBeLessThan(Math.max(...ys));
        expect(apply(m, width, height)[0]).toBeCloseTo(quad[2][0], 6);
      }
    }
  });
});

/** Whether `p` is inside the convex polygon `poly` (either winding). */
function inside(poly: readonly Point[], p: Point): boolean {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i];
    const [bx, by] = poly[(i + 1) % poly.length];
    const cross = (bx - ax) * (p[1] - ay) - (by - ay) * (p[0] - ax);
    if (Math.abs(cross) < 1e-9) continue;
    if (sign === 0) sign = Math.sign(cross);
    else if (Math.sign(cross) !== sign) return false;
  }
  return true;
}

describe('device layers', () => {
  const layers = Object.entries(DEVICE_SETS).flatMap(([name, set]) => set.layers.map((layer, i) => [`${name} ${i}`, layer] as const));

  it('draws a laptop alone, two phones, and the laptop behind a phone', () => {
    expect(DEVICE_SETS.laptop.layers.map((l) => l.kind)).toEqual(['laptop']);
    expect(DEVICE_SETS.phones.layers.map((l) => l.kind)).toEqual(['phone', 'phone']);
    expect(DEVICE_SETS.both.layers.map((l) => l.kind)).toEqual(['laptop', 'phone']);
  });

  it.each(layers)('%s: its outline is in its picture and holds its screen', (_, layer) => {
    expect(layer.outline.length).toBeGreaterThanOrEqual(3);
    for (const [x, y] of layer.outline) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(1);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(1);
    }
    // Its glass, but for its sharp corners (a phone's round off past the body's rounded silhouette).
    const cx = layer.corners.reduce((t, p) => t + p[0], 0) / 4;
    const cy = layer.corners.reduce((t, p) => t + p[1], 0) / 4;
    expect(inside(layer.outline, [cx, cy])).toBe(true);
    for (const [x, y] of layer.corners) expect(inside(layer.outline, [cx + (x - cx) * 0.95, cy + (y - cy) * 0.95])).toBe(true);
    expect(layer.image).toBeTruthy();
    expect(layer.rim).toBeTruthy();
  });

  it.each(layers)('%s: its model stands before the camera, the size its picture shows', (_, layer) => {
    expect(layer.model).toHaveLength(16);
    // Column-major: the last column is where it is (in front of the camera: -z), the bottom row 0 0 0 1.
    expect(layer.model[14]).toBeLessThan(0);
    expect([layer.model[3], layer.model[7], layer.model[11], layer.model[15]]).toEqual([0, 0, 0, 1]);
  });
});

describe('device models', () => {
  it.each(Object.entries(DEVICE_MODELS))('%s: its glass is a rectangle facing along its normal', (_, model) => {
    const [w, h] = model.screen.size;
    expect(w).toBeGreaterThan(0);
    expect(h).toBeGreaterThan(0);
    const n = model.screen.normal;
    expect(Math.hypot(n[0], n[1], n[2])).toBeCloseTo(1, 4);
    const [tl, tr, , bl] = model.screen.corners;
    expect(Math.hypot(tr[0] - tl[0], tr[1] - tl[1], tr[2] - tl[2])).toBeCloseTo(w, 3);
    expect(Math.hypot(bl[0] - tl[0], bl[1] - tl[1], bl[2] - tl[2])).toBeCloseTo(h, 3);
    // Its proportions are the screen's laid out on it.
    expect(w / h).toBeCloseTo(SCREEN_SIZE[model.url.includes('laptop') ? 'laptop' : 'phone'].width / SCREEN_SIZE[model.url.includes('laptop') ? 'laptop' : 'phone'].height, 1);
    expect(model.url).toMatch(/models\/projects\/(laptop|phone)\.glb/);
  });
});

describe('pictureIn', () => {
  it('fits the picture inside the box, centred', () => {
    const set = DEVICE_SETS.laptop;
    const r = pictureIn(set, 288, 196);
    expect(r.width / r.height).toBeCloseTo(set.width / set.height, 6);
    expect(r.width).toBeLessThanOrEqual(288 + 1e-9);
    expect(r.height).toBeLessThanOrEqual(196 + 1e-9);
    expect(r.left * 2 + r.width).toBeCloseTo(288, 6);
    expect(r.top * 2 + r.height).toBeCloseTo(196, 6);
    expect(Math.min(r.left, r.top)).toBeCloseTo(0, 6);
  });
});

describe('outlinePath and deviceKey', () => {
  it('writes an outline as a CSS polygon in shares of the box', () => {
    expect(outlinePath([[0, 0], [0.5, 0.25], [1, 1]])).toBe('polygon(0.00% 0.00%, 50.00% 25.00%, 100.00% 100.00%)');
  });

  it('names a device by its project and its layer', () => {
    expect(deviceKey(3, 1)).toBe('3:1');
  });
});

describe('deviceSetFor', () => {
  it('shows a laptop for the web, phones for mobile, and both for both', () => {
    expect(deviceSetFor(['web'])).toBe('laptop');
    expect(deviceSetFor(['mobile'])).toBe('phones');
    expect(deviceSetFor(['web', 'mobile'])).toBe('both');
    expect(deviceSetFor(['mobile', 'web'])).toBe('both');
  });
});

describe('project platforms', () => {
  const MOBILE = ['React Native', 'Expo'];
  const WEB = ['React', 'Next.js'];

  it.each(projects.map((p) => [p.name, p] as const))('%s is shown on what its stack was built for', (_, project) => {
    expect(project.platforms.length).toBeGreaterThan(0);
    expect(new Set(project.platforms).size).toBe(project.platforms.length);
    expect(project.platforms.includes('mobile')).toBe(project.stack.some((t) => MOBILE.includes(t)));
    expect(project.platforms.includes('web')).toBe(project.stack.some((t) => WEB.includes(t)));
  });

  it('has one product on both, MooMovesYou: its customer website and its partner app', () => {
    expect(projects.filter((p) => deviceSetFor(p.platforms) === 'both').map((p) => p.name)).toEqual(['MooMovesYou']);
  });
});
