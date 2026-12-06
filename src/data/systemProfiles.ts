import { systemStatus, type SystemAttribute } from './systemStatus';
import jinwooPoster from '@/assets/jinwoo-poster.webp';
import igrisPortrait from '@/assets/igris-portrait.webp';

/**
 * The System's status windows (SystemPanel.tsx): the hero's (systemStatus.ts, as his profile window), and
 * his shadow knight's. Igris's record is from the story; his combat attributes are illustrative,
 * made up for this page, and the window says so.
 */
export type SystemProfileId = 'jinwoo' | 'igris';

export interface SystemField {
  label: string;
  value: string;
}

export interface SystemProfile {
  id: SystemProfileId;
  /** As the window heads it, and the short name of its tab. */
  name: string;
  tab: string;
  title: string;
  portrait: {
    src: string;
    alt: string;
    /** Where to crop the picture to a square (shares of its width and height: the centre and half the side), if it is not one already. */
    crop?: { x: number; y: number; half: number };
  };
  /** The record: what the window states as fact (for Igris, from the story; for the hero, this portfolio). */
  record: SystemField[];
  attributes: {
    heading: string;
    items: SystemAttribute[];
    /** Illustrative RPG numbers, not from any source: the window labels them so. */
    illustrative: boolean;
  };
  description: string;
}

export const systemProfiles: Record<SystemProfileId, SystemProfile> = {
  jinwoo: {
    id: 'jinwoo',
    name: 'SUNG JINWOO',
    tab: 'Sung Jinwoo',
    title: systemStatus.title,
    portrait: { src: jinwooPoster, alt: 'Sung Jinwoo', crop: { x: 0.42, y: 0.19, half: 0.085 } },
    record: [
      { label: 'Title', value: systemStatus.title },
      { label: 'Class', value: systemStatus.class },
      { label: 'Experience', value: systemStatus.experience },
      { label: 'Specialization', value: systemStatus.specialization },
      { label: 'Workflow', value: systemStatus.aiDriven },
    ],
    attributes: { heading: 'Skills', items: systemStatus.attributes, illustrative: false },
    description: 'The hunter who levels alone: React, React Native and TypeScript, from the first component to the app store.',
  },
  igris: {
    id: 'igris',
    name: 'IGRIS',
    tab: 'Igris',
    title: 'Shadow Knight',
    portrait: { src: igrisPortrait, alt: 'Igris, the shadow knight' },
    record: [
      { label: 'Title', value: 'Shadow Knight' },
      { label: 'Grade', value: 'Knight, raised to Marshal' },
      { label: 'Class', value: 'Knight' },
      { label: 'Status', value: 'Shadow Soldier · first of the army' },
      { label: 'Origin', value: 'Blood-Red Commander of the Job-Change dungeon' },
    ],
    attributes: {
      heading: 'Combat attributes',
      items: [
        { name: 'Strength', level: 94 },
        { name: 'Agility', level: 88 },
        { name: 'Vitality', level: 90 },
        { name: 'Sense', level: 82 },
        { name: 'Loyalty', level: 100 },
      ],
      illustrative: true,
    },
    description:
      'The first knight Sung Jinwoo raised from the dead: the commander who guarded the Job-Change dungeon, extracted after his defeat. Silent, disciplined and never more than a step from his master, he kneels when called and stands when the System wakes.',
  },
};
