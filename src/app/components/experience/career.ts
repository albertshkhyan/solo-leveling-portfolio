import type { CareerRole } from '@/types';

/**
 * The roles on the Experience path: which are shown, in what order, at what level, and which of a
 * role's technologies its card shows.
 */

/** Companies left off the timeline. */
export const HIDDEN_COMPANIES: readonly string[] = ['Digital Solutions Co.'];

/** The level of the path's top (the latest role); its foot (the first role) is level 1. */
export const TOP_LEVEL = 50;

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * A date from a role's period as a year with its month as a fraction ("Jul 2024" → 2024.5). A year
 * alone counts from its middle ("2023" → 2023.5), "Present" is Infinity, anything else NaN.
 */
export function periodDate(text: string): number {
  const t = text.trim().toLowerCase();
  if (t === 'present' || t === 'now') return Infinity;
  const m = /^(?:([a-z]{3})[a-z]*\.?\s+)?(\d{4})$/.exec(t);
  if (!m) return NaN;
  const year = Number(m[2]);
  if (!m[1]) return year + 0.5;
  const month = MONTHS.indexOf(m[1]);
  return month < 0 ? NaN : year + month / 12;
}

/** A role's period ("Jan 2024 – Jul 2024", "2023 – Present", "2021") as its start and end dates. */
export function periodRange(period: string): { start: number; end: number } {
  const [from = '', to = from] = period.split(/\s*[–—-]\s*/);
  return { start: periodDate(from), end: periodDate(to) };
}

/** Later first; an unreadable date last. */
function latestFirst(a: number, b: number): number {
  const x = Number.isNaN(a) ? -Infinity : a;
  const y = Number.isNaN(b) ? -Infinity : b;
  return x === y ? 0 : x > y ? -1 : 1;
}

/** The level of the `i`th of `count` roles from the top: TOP_LEVEL at the top, 1 at the foot, evenly between. */
export function levelAt(i: number, count: number): number {
  if (count <= 1) return TOP_LEVEL;
  return Math.round(1 + ((TOP_LEVEL - 1) * (count - 1 - i)) / (count - 1));
}

export interface PathRole {
  role: CareerRole;
  /** Its level on the path: TOP_LEVEL at the top (the latest), 1 at the foot (the first). */
  level: number;
}

/**
 * The roles on the path, top first: the latest (by when it ended, then when it began; the data's
 * order between equals), without future roles or hidden companies, each with its level.
 */
export function pathRoles(roles: readonly CareerRole[], hidden: readonly string[] = HIDDEN_COMPANIES): PathRole[] {
  const shown = roles
    .filter((r) => r.status !== 'future' && !(r.company && hidden.includes(r.company)))
    .map((role) => ({ role, ...periodRange(role.period) }))
    .sort((a, b) => latestFirst(a.end, b.end) || latestFirst(a.start, b.start));
  return shown.map(({ role }, i) => ({ role, level: levelAt(i, shown.length) }));
}

/** A card's technologies: all of them when `fit` or fewer, else the first `fit - 1` and how many more. */
export function cardStack(stack: readonly string[], fit = 4): { shown: string[]; more: number } {
  if (stack.length <= fit) return { shown: [...stack], more: 0 };
  return { shown: stack.slice(0, fit - 1), more: stack.length - (fit - 1) };
}
