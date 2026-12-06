import { describe, expect, it } from 'vitest';
import { careerData } from '@/data/career';
import type { CareerRole } from '@/types';
import { TOP_LEVEL, cardStack, levelAt, pathRoles, periodDate, periodRange } from './career';

const role = (id: string, period: string, extra: Partial<CareerRole> = {}): CareerRole => ({
  id,
  title: id,
  period,
  techStack: [],
  shortDescription: '',
  responsibilities: [],
  impact: [],
  status: 'past',
  ...extra,
});

describe('periodDate', () => {
  it('reads months, years and the present', () => {
    expect(periodDate('Jul 2024')).toBe(2024.5);
    expect(periodDate('Jan 2019')).toBe(2019);
    expect(periodDate('September 2020')).toBeCloseTo(2020 + 8 / 12);
    expect(periodDate('2023')).toBe(2023.5);
    expect(periodDate('Present')).toBe(Infinity);
    expect(periodDate('Target Role')).toBeNaN();
  });
});

describe('periodRange', () => {
  it('splits on an en dash, an em dash or a hyphen', () => {
    expect(periodRange('Jan 2024 – Jul 2024')).toEqual({ start: 2024, end: 2024.5 });
    expect(periodRange('2023 — Present')).toEqual({ start: 2023.5, end: Infinity });
    expect(periodRange('2020-2021')).toEqual({ start: 2020.5, end: 2021.5 });
  });

  it('takes a single date as both ends', () => {
    expect(periodRange('2021')).toEqual({ start: 2021.5, end: 2021.5 });
  });
});

describe('levelAt', () => {
  it('runs from TOP_LEVEL at the top to 1 at the foot', () => {
    expect([0, 1, 2, 3].map((i) => levelAt(i, 4))).toEqual([TOP_LEVEL, 34, 17, 1]);
    expect(levelAt(0, 1)).toBe(TOP_LEVEL);
  });
});

describe('pathRoles', () => {
  it('orders by when each role ended, then began, keeping the data order between equals', () => {
    const roles = [
      role('a', '2022 – 2023'),
      role('b', 'Jan 2024 – Jul 2024'),
      role('c', '2023 – Present'),
      role('d', '2021 – 2023'),
      role('e', 'sometime'),
    ];
    expect(pathRoles(roles, []).map((r) => r.role.id)).toEqual(['c', 'b', 'a', 'd', 'e']);
  });

  it('leaves out future roles and hidden companies', () => {
    const roles = [role('f', 'Target Role', { status: 'future' }), role('h', '2019 – 2020', { company: 'Hidden Co.' }), role('k', '2019 – 2020')];
    expect(pathRoles(roles, ['Hidden Co.']).map((r) => r.role.id)).toEqual(['k']);
  });

  it('puts the current role at the top of the real data, at the top level', () => {
    const path = pathRoles(careerData);
    expect(path[0].role.status).toBe('current');
    expect(path[0].level).toBe(TOP_LEVEL);
    expect(path[path.length - 1].level).toBe(1);
    expect(path.map((r) => r.role.company)).not.toContain('Digital Solutions Co.');
    for (let i = 1; i < path.length; i++) expect(path[i].level).toBeLessThan(path[i - 1].level);
  });
});

describe('cardStack', () => {
  it('shows up to four, or three and a count of the rest', () => {
    expect(cardStack(['a', 'b', 'c'])).toEqual({ shown: ['a', 'b', 'c'], more: 0 });
    expect(cardStack(['a', 'b', 'c', 'd'])).toEqual({ shown: ['a', 'b', 'c', 'd'], more: 0 });
    expect(cardStack(['a', 'b', 'c', 'd', 'e'])).toEqual({ shown: ['a', 'b', 'c'], more: 2 });
  });
});
