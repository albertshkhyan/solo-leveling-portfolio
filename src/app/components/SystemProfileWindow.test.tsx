import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { SystemProfileWindow } from './SystemProfileWindow';
import { createSystemDom } from './dragon/systemDom';
import { systemStatus } from '@/data/systemStatus';

/** The window as the hero opens it, with the scene's side of it (`dom`). */
function open() {
  const dom = { current: createSystemDom() };
  const onClose = vi.fn();
  const onDetails = vi.fn();
  const view = render(<SystemProfileWindow domRef={dom} onClose={onClose} onDetails={onDetails} />);
  return { dom: dom.current, onClose, onDetails, unmount: view.unmount };
}

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  // His portrait is cropped on a canvas, which jsdom does not draw.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('SystemProfileWindow', () => {
  it('shows his profile and his six skills, AI-Driven Development among them', () => {
    open();
    const profile = screen.getByRole('dialog', { name: 'SYSTEM / PROFILE' });
    expect(profile).toHaveTextContent('Shadow Developer');
    expect(profile).toHaveTextContent('Senior Mobile Engineer');
    expect(profile).toHaveTextContent('5+ years experience');
    const tiles = within(screen.getByRole('list', { name: 'Skills' })).getAllByRole('listitem');
    // Each tile: its icon, then its name.
    expect(tiles.map((t) => t.lastElementChild?.textContent)).toEqual(systemStatus.skills.map((s) => s.name));
    expect(tiles).toHaveLength(6);
    expect(tiles[5]).toHaveTextContent('AI-Driven Development');
  });

  it('opens the whole status window from View Details', () => {
    const { onDetails } = open();
    fireEvent.click(screen.getByRole('button', { name: /view details/i }));
    expect(onDetails).toHaveBeenCalledTimes(1);
  });

  it('takes the focus on opening, and closes from its X or Escape', () => {
    const { onClose } = open();
    const close = screen.getByRole('button', { name: 'Close the System' });
    expect(close).toHaveFocus();
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('hands the scene its element to place, and takes it back when it closes', () => {
    const { dom, unmount } = open();
    expect(dom.window).toBe(screen.getByRole('dialog'));
    unmount();
    expect(dom.window).toBeNull();
  });
});
