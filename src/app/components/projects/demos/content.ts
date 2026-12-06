import type { Project } from '@/types';

/**
 * What the demos show, drawn from a project's own details only (src/data/projects.ts): nothing here
 * is invented, so the demos never claim more than the portfolio does elsewhere.
 */

/** Its architecture's stages, in order ("React → NestJS API → PostgreSQL"). */
export function architectureSteps(project: Project): string[] {
  return project.architecture
    .split(/\s*(?:→|->)\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** The technologies of its stack named in a stage (case aside), else none. */
export function stackIn(step: string, stack: readonly string[]): string[] {
  const text = step.toLowerCase();
  return stack.filter((t) => text.includes(t.toLowerCase()));
}

export interface Metric {
  label: string;
  value: string;
}

/** What it did for the business, as its details put it. */
export function businessMetrics(project: Project): Metric[] {
  const m = project.businessMetrics;
  return [
    { label: 'Reach', value: m.userGrowth },
    { label: 'Business impact', value: m.revenueImpact },
    { label: 'Retention', value: m.retention },
  ].filter((x) => x.value);
}

/** How it was engineered, as its details put it. */
export function engineeringMetrics(project: Project): Metric[] {
  const m = project.engineeringMetrics;
  return [
    { label: 'Performance', value: m.performance },
    { label: 'Scalability', value: m.scalability },
    { label: 'Reliability', value: m.uptime },
    { label: 'Code quality', value: m.codeQuality },
  ].filter((x) => x.value);
}

/** The line every demo carries: what it is, and what it is not. */
export const DISCLAIMER = "An illustrative preview built from this project's details, not a recording of the product.";
