import { describe, expect, it } from 'vitest';
import { ISLAND, PORTAL, boltPoints, islandUnder, sceneLayout, type Box, type PathFrame } from './path';

/** A desktop path like the page's at 1512 px: seven cards zigzagging down a 1176 px column. */
function desktop(): PathFrame {
  const column = { x: 168, w: 1176 };
  const cards: Box[] = Array.from({ length: 7 }, (_, i) => {
    const centre = i % 2 === 0 ? 0.7 : 0.42;
    const w = 600;
    return { x: column.x + centre * column.w - w / 2, y: 343 + i * 330, w, h: 154 };
  });
  return { width: 1512, height: 343 + 7 * 330 - 176 + 250, column, cards, headerBottom: 295, phone: false };
}

/** A phone's: one column of cards under the header, every other one set in. */
function phone(): PathFrame {
  const column = { x: 16, w: 358 };
  const cards: Box[] = Array.from({ length: 7 }, (_, i) => ({ x: 16 + (i % 2 ? 30 : 16), y: 560 + i * 374, w: 322, h: 250 }));
  return { width: 390, height: 560 + 7 * 374 - 124 + 400, column, cards, headerBottom: 300, phone: true };
}

describe('islandUnder', () => {
  it('stands the card on the middle of its top, a little wider than the card', () => {
    const island = islandUnder({ x: 100, y: 50, w: 500, h: 160 });
    expect(island.cx).toBe(350);
    expect(island.top).toBe(50 + 160 + ISLAND.sink);
    expect(island.width).toBeCloseTo(500 * ISLAND.span);
    expect(island.front).toBeGreaterThan(island.top);
    expect(island.tip).toBeGreaterThan(island.front);
  });
});

describe('sceneLayout', () => {
  for (const [name, frame] of [
    ['desktop', desktop()],
    ['phone', phone()],
  ] as const) {
    describe(name, () => {
      const scene = sceneLayout(frame);

      it('puts one island under each card', () => {
        expect(scene.islands).toHaveLength(frame.cards.length);
      });

      it("keeps the gate off the header on a phone and below the site's bar on a wider screen, its rock tucked behind the first card", () => {
        const portal = scene.portal;
        expect(portal).not.toBeNull();
        if (!portal) return;
        const spires = portal.tip - PORTAL.height * portal.width;
        if (frame.phone) expect(spires).toBeGreaterThanOrEqual(frame.headerBottom - 12);
        else expect(spires).toBeGreaterThanOrEqual(PORTAL.clear - 1e-9);
        expect(portal.tip).toBeGreaterThan(frame.cards[0].y);
        expect(portal.cx + 0.36 * portal.width).toBeLessThanOrEqual(frame.width + 1e-9);
      });

      it('runs a bolt between each pair of islands, and one from the rock up to the lowest', () => {
        expect(scene.bolts).toHaveLength(frame.cards.length);
        scene.bolts.slice(0, -1).forEach((bolt, i) => {
          expect(bolt.from[1]).toBeGreaterThan(scene.islands[i].top);
          expect(bolt.to[1]).toBeGreaterThan(scene.islands[i + 1].top);
        });
      });

      it("starts each bolt inside its upper island's rock, which narrows to the tip", () => {
        scene.bolts.slice(0, -1).forEach((bolt, i) => {
          const up = scene.islands[i];
          const depth = (bolt.from[1] - up.top) / (up.tip - up.top);
          expect(Math.abs(bolt.from[0] - up.cx)).toBeLessThan(((1 - depth) * up.width) / 2);
        });
      });

      it('lets no loose rock drift over the header', () => {
        for (const d of scene.debris) expect(d.y).toBeGreaterThanOrEqual(frame.headerBottom + 40);
      });

      it('stands the figure on a rock that sinks below the field foot', () => {
        expect(scene.ledge.base).toBeGreaterThan(frame.height);
        expect(scene.figure.height).toBeGreaterThan(0);
      });
    });
  }

  it('on the desktop, keeps each bolt clear of the lower card it runs down beside', () => {
    const frame = desktop();
    const scene = sceneLayout(frame);
    scene.bolts.slice(0, -1).forEach((bolt, i) => {
      const card = frame.cards[i + 1];
      const x = bolt.side > 0 ? Math.min(bolt.from[0], bolt.to[0]) : Math.max(bolt.from[0], bolt.to[0]);
      if (bolt.side > 0) expect(x).toBeGreaterThan(card.x + card.w);
      else expect(x).toBeLessThan(card.x);
    });
  });
});

describe('boltPoints', () => {
  it('starts and ends exactly at the bolt, bowed out to its side', () => {
    const bolt = { from: [100, 100] as [number, number], to: [100, 300] as [number, number], side: 1 as const, seed: 3 };
    const points = boltPoints(bolt, 20);
    expect(points[0]).toEqual([100, 100]);
    expect(points[20]).toEqual([100, 300]);
    const mid = points[10];
    expect(mid[0]).toBeGreaterThan(100);
    const left = boltPoints({ ...bolt, side: -1 }, 20)[10];
    expect(left[0]).toBeLessThan(100);
  });
});
