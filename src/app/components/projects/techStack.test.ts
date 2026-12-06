import { describe, expect, it } from 'vitest';
import { projects } from '@/data/projects';
import { techByUse } from './techStack';

describe('techByUse', () => {
  it('ranks the technologies by how many projects use them, ties in the order they first appear', () => {
    const stack = techByUse(projects);
    expect(stack.slice(0, 6)).toEqual([
      { name: 'TypeScript', count: 12 },
      { name: 'React', count: 7 },
      { name: 'Node.js', count: 6 },
      { name: 'React Native', count: 5 },
      { name: 'PostgreSQL', count: 5 },
      { name: 'Firebase', count: 4 },
    ]);
    expect(stack.slice(6).map((t) => t.name)).toEqual(['Expo', 'NestJS', 'Fabric.js', 'Canvas', 'Next.js', 'Twilio Conversations']);
  });
});
