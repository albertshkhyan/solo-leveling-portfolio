import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allSoldiers, shadowArmy } from '@/data/shadowArmy';
import { careerData } from '@/data/career';
import { projects } from '@/data/projects';
import { SUMMONS, activeSummons, summonSpec, type SummonSlot } from './summons';
import { boundsWidth } from './formation';
import { SYMBOL_CELLS, SYMBOL_ICONS } from './symbolIcons';
import { emergeStart } from './armyTimeline';

const MODELS = join(process.cwd(), 'public', 'models', 'army');

describe('the army (summons.ts)', () => {
  it('has seven summons, one for each skill card, in their slots', () => {
    expect(SUMMONS).toHaveLength(7);
    expect(SUMMONS.map((s) => s.slot)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(new Set(SUMMONS.map((s) => s.soldierId)).size).toBe(7);
    for (const spec of SUMMONS) expect(allSoldiers.some((s) => s.id === spec.soldierId)).toBe(true);
    // Every card has its summon.
    for (const soldier of allSoldiers) expect(SUMMONS.some((s) => s.soldierId === soldier.id)).toBe(true);
  });

  it('raises each card in its own body: its model, Igris for Backend, or nothing until its model is made', () => {
    for (const spec of SUMMONS) {
      const soldier = allSoldiers.find((s) => s.id === spec.soldierId)!;
      if (spec.body.kind === 'model') {
        // The card's own model, and the file is there.
        expect(spec.body.model).toBe(soldier.model);
        expect(existsSync(join(MODELS, `${spec.body.model}.glb`))).toBe(true);
      } else if (spec.body.kind === 'igris') {
        expect(soldier.name).toBe('Backend & APIs');
      } else {
        // Waiting for its model: never stood in for by another character.
        expect(soldier.model).toBeUndefined();
      }
    }
    // Mobile Engineering is the Crimson Winged Reaper, Testing & Quality the Voidflame Titan.
    expect(summonSpec(2).body).toEqual({ kind: 'model', model: 'reaper' });
    expect(summonSpec(7).body).toEqual({ kind: 'model', model: 'voidflame' });
  });

  it('shows each soldier with a model in his own picture on his card, as the model fades in over it', () => {
    for (const soldier of allSoldiers) if (soldier.model) expect(soldier.image, soldier.name).toBeDefined();
  });

  it('summons every card in production, now that each has its body', () => {
    const prod = activeSummons(false);
    expect(prod.map((a) => a.spec.slot)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(prod.every((a) => !a.placeholder)).toBe(true);
    expect(activeSummons(true).every((a) => !a.placeholder)).toBe(true);
  });

  it('raises a card still waiting for its model in development only, as a stand-in', () => {
    const waiting = SUMMONS.map((s) => (s.slot === 2 ? { ...s, body: { kind: 'pending' } as const } : s));
    expect(activeSummons(false, waiting).map((a) => a.spec.slot)).toEqual([1, 3, 4, 5, 6, 7]);
    const dev = activeSummons(true, waiting);
    expect(dev.map((a) => a.spec.slot)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(dev.filter((a) => a.placeholder).map((a) => a.spec.slot)).toEqual([2]);
  });

  it('keeps the drafts apart: flagged on their cards, off the Skills section in production', () => {
    const drafts = allSoldiers.filter((s) => s.draft).map((s) => s.id);
    expect(drafts).toEqual([6, 7]);
    // In the test build (not development) the Skills section leaves them out.
    if (!import.meta.env.DEV) expect(shadowArmy.some((s) => s.draft)).toBe(false);
  });

  it('quotes the career word for word, from the role it names', () => {
    for (const spec of SUMMONS) {
      for (const { role, line } of spec.experience) {
        const entry = careerData.find((r) => r.id === role);
        expect(entry, `${spec.slot}: role ${role}`).toBeDefined();
        expect([...entry!.responsibilities, ...entry!.impact], `${spec.slot}: ${line}`).toContain(line);
      }
    }
  });

  it('lists only projects the page has', () => {
    const names = new Set(projects.map((p) => p.name));
    for (const spec of SUMMONS) for (const p of spec.projects) expect(names.has(p), `${spec.slot}: ${p}`).toBe(true);
  });

  it('draws a symbol the circles and the page both have', () => {
    for (const spec of SUMMONS) {
      expect(SYMBOL_CELLS[spec.symbol]).toBeGreaterThanOrEqual(0);
      expect(SYMBOL_ICONS[spec.symbol]).toBeDefined();
    }
    // One symbol each, and a cell each in the 4 × 2 atlas (the crown is the character's).
    expect(new Set(SUMMONS.map((s) => s.symbol)).size).toBe(7);
    expect(new Set(Object.values(SYMBOL_CELLS)).size).toBe(8);
    expect(Math.max(...Object.values(SYMBOL_CELLS))).toBeLessThan(8);
  });

  it('gives the pointer a body to hit and the label a place above the head', () => {
    for (const spec of SUMMONS) {
      expect(spec.bounds.length).toBeGreaterThan(0);
      const top = Math.max(...spec.bounds.map((b) => b.y[1]));
      for (const b of spec.bounds) {
        expect(b.x[0]).toBeLessThan(b.x[1]);
        expect(b.y[0]).toBeLessThan(b.y[1]);
        expect(b.z[0]).toBeLessThan(b.z[1]);
      }
      expect(spec.labelAnchor[1], `slot ${spec.slot}`).toBeGreaterThanOrEqual(top - 0.05);
      expect(spec.circleRadius).toBeGreaterThan(0);
      expect(spec.aura).toMatch(/^#[0-9a-f]{6}$/i);
      // Phones may fit it by a narrower width than its bounds' (long wings then pass the screen's edges),
      // never a wider one.
      if (spec.carouselWidth !== undefined) {
        expect(spec.carouselWidth, `slot ${spec.slot}`).toBeGreaterThan(0);
        expect(spec.carouselWidth, `slot ${spec.slot}`).toBeLessThan(boundsWidth(spec.bounds));
      }
    }
  });

  it('raises them in turn, one at a time', () => {
    const starts = SUMMONS.map((s) => emergeStart(s));
    expect(new Set(starts).size).toBe(starts.length);
    // Igris rises with the word.
    expect(summonSpec(3).emergeAfter).toBe(0);
  });

  it('throws for a slot it does not have', () => {
    expect(() => summonSpec(9 as SummonSlot)).toThrow();
  });
});
