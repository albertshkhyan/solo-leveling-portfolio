import { Brush, Code, Globe, MessagesSquare, Network, Puzzle, Shapes, type LucideIcon } from 'lucide-react';
import { useState } from 'react';

const DEVICON = 'https://cdn.jsdelivr.net/gh/devicons/devicon/icons/';
const SIMPLE = 'https://cdn.jsdelivr.net/npm/simple-icons@latest/icons/';

/**
 * Technology logos, from the same sources as the Skills section's (shared by the Projects tech
 * stack and the Experience cards). `light`: a dark logo, drawn light on the dark page. A technology
 * with none here gets a glyph.
 */
export const TECH_LOGOS: Record<string, { src: string; light?: boolean }> = {
  TypeScript: { src: `${DEVICON}typescript/typescript-original.svg` },
  JavaScript: { src: `${DEVICON}javascript/javascript-original.svg` },
  'ES6+': { src: `${DEVICON}javascript/javascript-original.svg` },
  React: { src: `${DEVICON}react/react-original.svg` },
  'React 18': { src: `${DEVICON}react/react-original.svg` },
  'React Native': { src: `${DEVICON}react/react-original.svg` },
  'Node.js': { src: `${DEVICON}nodejs/nodejs-original.svg` },
  PostgreSQL: { src: `${DEVICON}postgresql/postgresql-original.svg` },
  Firebase: { src: `${DEVICON}firebase/firebase-plain.svg` },
  NestJS: { src: `${DEVICON}nestjs/nestjs-original.svg` },
  'Next.js': { src: `${DEVICON}nextjs/nextjs-original.svg`, light: true },
  Expo: { src: `${SIMPLE}expo.svg`, light: true },
  Redux: { src: `${DEVICON}redux/redux-original.svg` },
  'Redux Toolkit': { src: `${DEVICON}redux/redux-original.svg` },
  'RTK Query': { src: `${DEVICON}redux/redux-original.svg` },
  Vite: { src: `${DEVICON}vitejs/vitejs-original.svg` },
  GraphQL: { src: `${DEVICON}graphql/graphql-plain.svg` },
  TailwindCSS: { src: 'https://cdn.jsdelivr.net/npm/devicon@2.16.0/icons/tailwindcss/tailwindcss-original.svg' },
  Webpack: { src: `${DEVICON}webpack/webpack-original.svg` },
  SCSS: { src: `${DEVICON}sass/sass-original.svg` },
  CSS3: { src: `${DEVICON}css3/css3-original.svg` },
  Figma: { src: `${DEVICON}figma/figma-original.svg` },
  Git: { src: `${DEVICON}git/git-original.svg` },
  MUI: { src: `${DEVICON}materialui/materialui-original.svg` },
  Stripe: { src: `${SIMPLE}stripe.svg`, light: true },
  Fastlane: { src: `${SIMPLE}fastlane.svg`, light: true },
  S3: { src: `${SIMPLE}amazons3.svg`, light: true },
};

const GLYPHS: Record<string, LucideIcon> = {
  'Fabric.js': Shapes,
  Canvas: Brush,
  'Twilio Conversations': MessagesSquare,
  'REST APIs': Network,
  Web: Globe,
  'Problem Solving': Puzzle,
};

/** A technology's logo, `size` px square (a glyph where it has none, or its logo fails to load). */
export function TechLogo({ name, size = 16 }: { name: string; size?: number }) {
  const logo = TECH_LOGOS[name];
  const [failed, setFailed] = useState(false);
  if (!logo || failed) {
    const Glyph = GLYPHS[name] ?? Code;
    return <Glyph aria-hidden="true" size={size - 1} className="shrink-0 text-[#A5B4FC]" strokeWidth={2} />;
  }
  return (
    <img
      src={logo.src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className="shrink-0 object-contain"
      style={{ width: size, height: size, ...(logo.light ? { filter: 'invert(1) brightness(0.92)' } : null) }}
    />
  );
}
