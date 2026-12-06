import type { PreviewMedia } from '@/data/projectPreviews';
import type { Project } from '@/types';
import type { DeviceKind, DeviceLayer, DeviceSet } from './devices';
import type { HoverTilt, ViewRect } from './focusPose';

/**
 * A device on the middle card, looked at closely: pointed at (HOVERED: it tilts toward the pointer,
 * its rim lights up), chosen (APPROACHING: it flies to the viewer, turning its screen to face them),
 * there (FOCUSED: its screen comes alive, to scroll, tap and click), and let go (RETURNING: back to
 * its card). One device at a time; nothing else in the carousel moves while one is away from its
 * card (`isAway`).
 */

export type FocusPhase = 'idle' | 'hovered' | 'approaching' | 'focused' | 'returning';

/** A device: its project's place in the carousel, and its layer in that project's set. */
export interface FocusTarget {
  project: number;
  layer: number;
}

export interface FocusState {
  phase: FocusPhase;
  target: FocusTarget | null;
}

export type FocusAction =
  /** The pointer (or the keyboard's focus) is on a device. */
  | { type: 'hover'; target: FocusTarget }
  /** It has left that device. */
  | { type: 'unhover'; target: FocusTarget }
  /** A device was clicked or tapped (or a pointed-at one; or one coming back, to have it again). */
  | { type: 'select'; target: FocusTarget }
  /** The device is before the viewer. */
  | { type: 'arrived' }
  /** Escape, a click outside it, or the close button. */
  | { type: 'dismiss' }
  /** The device is back on its card. */
  | { type: 'returned' };

export const IDLE: FocusState = { phase: 'idle', target: null };

export const sameTarget = (a: FocusTarget | null, b: FocusTarget | null): boolean =>
  !!a && !!b && a.project === b.project && a.layer === b.layer;

export function focusReducer(state: FocusState, action: FocusAction): FocusState {
  switch (action.type) {
    case 'hover':
      if (state.phase !== 'idle' && state.phase !== 'hovered') return state;
      return sameTarget(state.target, action.target) && state.phase === 'hovered' ? state : { phase: 'hovered', target: action.target };
    case 'unhover':
      return state.phase === 'hovered' && sameTarget(state.target, action.target) ? IDLE : state;
    case 'select':
      if (state.phase === 'idle' || state.phase === 'hovered') return { phase: 'approaching', target: action.target };
      if (state.phase === 'returning' && sameTarget(state.target, action.target)) return { phase: 'approaching', target: state.target };
      return state;
    case 'arrived':
      return state.phase === 'approaching' ? { ...state, phase: 'focused' } : state;
    case 'dismiss':
      return state.phase === 'approaching' || state.phase === 'focused' ? { ...state, phase: 'returning' } : state;
    case 'returned':
      return state.phase === 'returning' ? IDLE : state;
  }
}

/** A device is off its card (flying, before the viewer, or coming back): the carousel holds still. */
export function isAway(phase: FocusPhase): boolean {
  return phase === 'approaching' || phase === 'focused' || phase === 'returning';
}

/** A device chosen: what it is, where its picture was, and what its screen will show. */
export interface FocusSession {
  /** A new one each time a device is chosen. */
  id: number;
  key: string;
  target: FocusTarget;
  project: Project;
  set: DeviceSet;
  layer: DeviceLayer;
  kind: DeviceKind;
  /** What its picture's screen shows (a phone in front shows its app launching, one behind its home screen). */
  view: 'launch' | 'home';
  media: PreviewMedia;
  /** A video for the glass, when its media is one (loaded from the start, played from arrival). */
  video: HTMLVideoElement | null;
  /** Where the card's picture was (CSS px, the viewport's) when it was chosen, or let go. */
  rect: ViewRect;
  /** How the card had tilted it toward the pointer. */
  tilt?: HoverTilt;
}
