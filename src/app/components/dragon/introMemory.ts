/**
 * Remembers that this browser has watched the dragon's entrance, so return visits start with the
 * dragon already landed. No three.js here: the hero imports it without pulling in the 3D chunk.
 */
const KEY = 'kamish-intro-seen';

export function hasSeenIntro(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false; // storage blocked (private mode, sandboxed iframe)
  }
}

export function markIntroSeen(): void {
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    // nothing to do: the intro just plays again next time
  }
}
