/**
 * What the System's status window shows on his phone (the third pose of the hero's character: see
 * scripts/blender/pose.py and src/app/components/dragon/systemScreen.ts). Levels are those of the
 * shadow army's skills (shadowArmy.ts), where the same skill is listed.
 */
export interface SystemAttribute {
  name: string;
  /** 0..100 */
  level: number;
}

export interface SystemStatus {
  title: string;
  class: string;
  experience: string;
  specialization: string;
  attributes: SystemAttribute[];
}

export const systemStatus: SystemStatus = {
  title: 'Shadow Developer',
  class: 'Senior Mobile Engineer',
  experience: '5+ years',
  specialization: 'React Native',
  attributes: [
    { name: 'React Native', level: 90 },
    { name: 'TypeScript', level: 92 },
    { name: 'React', level: 95 },
    { name: 'Node.js', level: 92 },
    { name: 'System Design', level: 85 },
  ],
};
