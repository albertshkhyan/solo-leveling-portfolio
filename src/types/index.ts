import type { LucideIcon } from 'lucide-react';

export type SkillCategory = 'primary' | 'secondary' | 'additional';

export interface SubSkill {
  name: string;
  proficiency: number;
}

export interface Skill {
  name: string;
  level: number;
  experience: string;
  description: string;
  category: SkillCategory;
  rarity: number;
  iconUrl?: string;
  tier?: 'ultimate' | 'advanced' | 'basic';
  fullName?: string;
  docsUrl?: string;
  websiteUrl?: string;
}

export interface EngineeringMetric {
  label: string;
  value: string;
  icon?: string;
}

export interface Achievement {
  title: string;
  description: string;
}

export interface ShadowSoldier {
  id: number;
  name: string;
  title: string;
  subtitle: string;
  description: string;
  /** His picture (src/assets): every card has one but a draft whose art is still to come. */
  image?: string;
  color: string;
  accentColor: string;
  expertise: { label: string; value: number }[];
  metrics: EngineeringMetric[];
  skills: Skill[];
  achievements: Achievement[];
  tooling: { category: string; tools: string[] }[];
  cta: { github?: string; demo?: string; portfolio?: string };
  /** Content still to be written: shown in development builds only, and its card does not open. */
  draft?: boolean;
  /** His own 3D model, shown live on his card once he has risen (else his picture stays). */
  model?: SoldierModelName;
}

/** The soldiers whose models a card can show live (src/app/components/army/SoldierModel.tsx). */
export type SoldierModelName = 'sovereign' | 'archmage' | 'warlord' | 'colossus' | 'reaper' | 'voidflame' | 'knight';

export interface CareerRole {
  id: string;
  title: string;
  company?: string;
  period: string;
  techStack: string[];
  shortDescription: string;
  responsibilities: string[];
  impact: string[];
  status: 'current' | 'past' | 'future';
  iconUrl?: string;
}

/** Where a project runs. Its card shows a laptop for the web, phones for mobile, and both for both. */
export type ProjectPlatform = 'web' | 'mobile';

export interface Project {
  name: string;
  subtitle: string;
  description: string;
  image: string;
  fallbackImage?: string;
  /** What it was built for, as its stack shows: web, mobile, or both. */
  platforms: ProjectPlatform[];
  /** Its emblem: on its pedestal, and as its app icon on the device's screen. */
  icon: LucideIcon;
  stack: string[];
  tier: string;
  tierColor: string;
  glowColor: string;
  borderColor: string;
  role: string;
  businessMetrics: { userGrowth: string; revenueImpact: string; retention: string };
  engineeringMetrics: {
    performance: string;
    scalability: string;
    uptime: string;
    codeQuality: string;
  };
  architecture: string;
  technicalHighlights: string[];
  github?: string;
  demo?: string;
}
