import type { Project } from '@/types';

export interface TechUse {
  name: string;
  /** How many of the projects use it. */
  count: number;
}

/** The technologies the projects were built with, the most used first (ties in the order they first appear). */
export function techByUse(projects: Project[]): TechUse[] {
  const uses = new Map<string, number>();
  for (const project of projects) for (const tech of project.stack) uses.set(tech, (uses.get(tech) ?? 0) + 1);
  return [...uses].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }));
}
