/**
 * The page held still while a device is before the viewer, without hiding its scrollbar (so nothing
 * shifts under the dimmed page): the wheel, touch and keys that would scroll it are stopped, except
 * where they scroll something inside `inside` (the device's screen) that can still scroll that way.
 * Returns the release.
 */

const KEYS: Record<string, number> = { ArrowUp: -1, ArrowDown: 1, PageUp: -1, PageDown: 1, Home: -1, End: 1, ' ': 1 };

const scrolls = (overflow: string) => overflow === 'auto' || overflow === 'scroll';

/** Whether something from `from` up to `root` can scroll by (dx, dy) (signs only). */
export function canScroll(from: Element | null, root: Element | null, dx: number, dy: number): boolean {
  if (!root || !from || !root.contains(from)) return false;
  for (let el: Element | null = from; el && el !== root.parentElement; el = el.parentElement) {
    if (!(el instanceof HTMLElement)) continue;
    const style = getComputedStyle(el);
    if (dy !== 0 && scrolls(style.overflowY) && el.scrollHeight > el.clientHeight + 1) {
      if (dy < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1) return true;
    }
    if (dx !== 0 && scrolls(style.overflowX) && el.scrollWidth > el.clientWidth + 1) {
      if (dx < 0 ? el.scrollLeft > 0 : el.scrollLeft + el.clientWidth < el.scrollWidth - 1) return true;
    }
  }
  return false;
}

export function lockScroll(inside: () => Element | null): () => void {
  let touch: { x: number; y: number } | null = null;
  const onWheel = (e: WheelEvent) => {
    if (!canScroll(e.target as Element, inside(), Math.sign(e.deltaX), Math.sign(e.deltaY))) e.preventDefault();
  };
  const onTouchStart = (e: TouchEvent) => {
    const t = e.touches[0];
    touch = t ? { x: t.clientX, y: t.clientY } : null;
  };
  const onTouchMove = (e: TouchEvent) => {
    const t = e.touches[0];
    if (!t || !touch || e.touches.length > 1) return;
    // A finger moving up scrolls the content down.
    const dx = Math.sign(touch.x - t.clientX);
    const dy = Math.sign(touch.y - t.clientY);
    touch = { x: t.clientX, y: t.clientY };
    if (e.cancelable && !canScroll(e.target as Element, inside(), dx, dy)) e.preventDefault();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const dir = KEYS[e.key];
    if (dir === undefined || e.defaultPrevented) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
    // Space presses a button or link; it does not scroll from one.
    if (e.key === ' ' && target?.closest('button, a[href], [role="button"], summary')) return;
    if (!canScroll(target, inside(), 0, e.shiftKey && e.key === ' ' ? -1 : dir)) e.preventDefault();
  };
  const passive = { passive: false, capture: true } as const;
  window.addEventListener('wheel', onWheel, passive);
  window.addEventListener('touchstart', onTouchStart, { passive: true, capture: true });
  window.addEventListener('touchmove', onTouchMove, passive);
  window.addEventListener('keydown', onKeyDown, true);
  return () => {
    window.removeEventListener('wheel', onWheel, passive);
    window.removeEventListener('touchstart', onTouchStart, { capture: true });
    window.removeEventListener('touchmove', onTouchMove, passive);
    window.removeEventListener('keydown', onKeyDown, true);
  };
}
