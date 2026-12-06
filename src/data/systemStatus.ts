/**
 * What the System shows of him: its profile window, which materialises over his hand when he is
 * clicked after ARISE (SystemProfileWindow.tsx: the tiles), and its status window on the page
 * (systemProfiles.ts, SystemPanel.tsx: the record and the levels). Levels are those of the shadow
 * army's skills (shadowArmy.ts), where the same skill is listed.
 */
export interface SystemAttribute {
  name: string;
  /** 0..100 */
  level: number;
}

/** The icon on a skill's tile in the profile window. */
export type SystemSkillIcon = 'reactNative' | 'react' | 'typescript' | 'node' | 'systemDesign' | 'ai';

export interface SystemSkill {
  name: string;
  icon: SystemSkillIcon;
}

export interface SystemStatus {
  title: string;
  class: string;
  experience: string;
  specialization: string;
  /** The profile window's tiles, in its order (three to a row). */
  skills: SystemSkill[];
  /** The status window's bars. */
  attributes: SystemAttribute[];
  /**
   * What "AI-Driven Development" stands for, in the author's words (2026-12-06): AI tools used
   * throughout the development workflow. A way of working, not a claim of machine-learning or AI
   * engineering experience.
   */
  aiDriven: string;
}

export const systemStatus: SystemStatus = {
  title: 'Shadow Developer',
  class: 'Senior Mobile Engineer',
  experience: '5+ years',
  specialization: 'React Native',
  skills: [
    { name: 'React Native', icon: 'reactNative' },
    { name: 'React', icon: 'react' },
    { name: 'TypeScript', icon: 'typescript' },
    { name: 'Node.js', icon: 'node' },
    { name: 'System Design', icon: 'systemDesign' },
    { name: 'AI-Driven Development', icon: 'ai' },
  ],
  attributes: [
    { name: 'React Native', level: 90 },
    { name: 'TypeScript', level: 92 },
    { name: 'React', level: 95 },
    { name: 'Node.js', level: 92 },
    { name: 'System Design', level: 85 },
  ],
  aiDriven:
    'AI-driven development: AI tools, including Claude Code and Cursor, throughout the workflow, for architecture, implementation, debugging, code review, automated testing, documentation and workflow automation.',
};
