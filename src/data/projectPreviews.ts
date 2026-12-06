import type { Project, ProjectPlatform } from '@/types';

/**
 * What each project's devices show when one is chosen and brought before the viewer: its web app on
 * the laptop, its mobile app on the phone. Until a project has recordings of its own, it shows its
 * demo: an illustrative app made from its details (src/app/components/projects/demos/), to scroll,
 * tap and click through.
 *
 * To give a project real media, set its entry here:
 *   video     — a recording, played on the device's glass (muted, from when the device arrives; play, pause, replay).
 *   animated  — a loop: a GIF or animated WebP, or a short video (it loops, without controls).
 *   iframe    — the live product in a frame, only for a site known to allow being framed (most do not:
 *               X-Frame-Options or frame-ancestors); its `fallback` shows if it does not load, and a
 *               link opens the site in a tab either way.
 * Media files go in public/previews/ (`src` relative to the site's base: 'previews/vendo-web.mp4').
 */
export type PreviewMedia =
  | { kind: 'interactive' }
  | { kind: 'video'; src: string; poster?: string }
  | { kind: 'animated'; src: string; alt: string }
  | { kind: 'iframe'; src: string; title: string; fallback: Exclude<PreviewMedia, { kind: 'iframe' }> };

export type ProjectPreview = Partial<Record<ProjectPlatform, PreviewMedia>>;

const DEMO: PreviewMedia = { kind: 'interactive' };

/** By project name: a preview for each platform the project was built for. */
export const PROJECT_PREVIEWS: Record<string, ProjectPreview> = {
  MooMovesYou: { web: DEMO, mobile: DEMO },
  Postcards: { web: DEMO },
  Sigma: { web: DEMO },
  TicketShield: { web: DEMO },
  TeeSwap: { web: DEMO },
  GiftReggies: { web: DEMO },
  Unico: { web: DEMO },
  Vendo: { web: DEMO },
  TeeSheet: { mobile: DEMO },
  Mementix: { mobile: DEMO },
  'My Fits': { mobile: DEMO },
  'Reserve-Me': { mobile: DEMO },
};

/** What `project`'s device for `platform` shows (its demo, without an entry). */
export function previewFor(project: Project, platform: ProjectPlatform): PreviewMedia {
  return PROJECT_PREVIEWS[project.name]?.[platform] ?? DEMO;
}

/** A media file's address: as given if absolute, else under the site's base. */
export function mediaUrl(src: string): string {
  return /^(https?:)?\/\//.test(src) || src.startsWith('/') ? src : `${import.meta.env.BASE_URL}${src}`;
}

/** Whether a source is a video (by its extension). */
export function isVideo(src: string): boolean {
  return /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(src);
}
