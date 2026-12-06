import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { projects } from '@/data/projects';
import { ProjectCarousel } from './ProjectCarousel';
import type { PlatformStageProps } from './PlatformStage';
import type { FocusStageProps } from './FocusStage';
import { SCREEN_SIZE } from './devices';
import { screenDesign } from './focusLayout';

/** The platforms' canvas, stood in for (jsdom has no WebGL): it draws at once, or cannot draw at all. */
const stage = vi.hoisted(() => ({ fails: false, props: null as PlatformStageProps | null }));
vi.mock('./PlatformStage', () => {
  function Drawn(props: PlatformStageProps) {
    useEffect(() => props.onReady(), [props]);
    return null;
  }
  function NoWebGL(): null {
    throw new Error('WebGL is not available');
  }
  return {
    default: function PlatformStage(props: PlatformStageProps) {
      stage.props = props;
      return stage.fails ? <NoWebGL /> : <Drawn {...props} />;
    },
  };
});

/**
 * The device's 3D stage, stood in for: ready at once, each chosen device drawn at once (where its
 * picture is, so it flies), its screen laid out at its picture's size.
 */
vi.mock('./FocusStage', () => ({
  default: function FocusStage({ session, onReady, onPlan, onShown }: FocusStageProps) {
    useEffect(() => onReady(), [onReady]);
    useEffect(() => {
      if (!session) return;
      onPlan({ design: screenDesign(session.kind, SCREEN_SIZE[session.kind]) });
      onShown(session.id);
    }, [session, onPlan, onShown]);
    return null;
  },
}));

/** The page's intersection observers, told by each test when the row is near and on screen. */
class Observer {
  static all: Observer[] = [];
  target: Element | null = null;
  constructor(
    private readonly callback: IntersectionObserverCallback,
    readonly options: IntersectionObserverInit = {}
  ) {
    Observer.all.push(this);
  }
  observe(target: Element) {
    this.target = target;
  }
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
  /** The row is (or is not) within this observer's margin of the screen. */
  report(isIntersecting: boolean) {
    this.callback([{ isIntersecting, target: this.target } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
  }
}

/** The row comes on screen (and so, first, near it). */
function scrollRowIntoView() {
  act(() => Observer.all.forEach((o) => o.report(true)));
}

const platforms = (container: HTMLElement, kind: string) => container.querySelectorAll(`[data-platform="${kind}"]`).length;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Observer.all = [];
  stage.fails = false;
  stage.props = null;
});

/** The carousel as the section holds it: it says which project is in the middle. */
function Carousel({ onOpen = () => {} }: { onOpen?: (index: number) => void }) {
  const [index, setIndex] = useState(0);
  return (
    <ProjectCarousel projects={projects} viewMode="business" index={index} onIndexChange={setIndex} onOpen={onOpen} reducedMotion />
  );
}

const middle = (name: string) => screen.getByRole('button', { name: new RegExp(`^View details for ${name},`) });
const announced = () => screen.getByText(/^Project \d+ of 12:/).textContent;

describe('ProjectCarousel', () => {
  it('puts only the middle card in the tab order, and hides the cards out of sight', () => {
    render(<Carousel />);
    expect(middle('MooMovesYou')).toHaveAttribute('tabindex', '0');
    // On a narrow screen, one neighbour shows to either side; the ring turns round.
    expect(screen.getByRole('button', { name: 'Show Postcards' })).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('button', { name: 'Show Reserve-Me' })).toHaveAttribute('tabindex', '-1');
    const slides = screen.getAllByRole('group', { hidden: true }).filter((g) => g.getAttribute('aria-roledescription') === 'slide');
    expect(slides).toHaveLength(12);
    expect(slides.filter((s) => s.getAttribute('aria-hidden') === 'true')).toHaveLength(9);
  });

  it('moves with the arrow keys, Home and End, focus following the middle card, and says where it is', () => {
    render(<Carousel />);
    middle('MooMovesYou').focus();
    fireEvent.keyDown(middle('MooMovesYou'), { key: 'ArrowRight' });
    expect(middle('Postcards')).toHaveFocus();
    expect(announced()).toBe('Project 2 of 12: Postcards');

    fireEvent.keyDown(middle('Postcards'), { key: 'ArrowLeft' });
    fireEvent.keyDown(middle('MooMovesYou'), { key: 'ArrowLeft' });
    expect(middle('Reserve-Me')).toHaveFocus();
    expect(announced()).toBe('Project 12 of 12: Reserve-Me');

    fireEvent.keyDown(middle('Reserve-Me'), { key: 'Home' });
    expect(middle('MooMovesYou')).toHaveFocus();
    fireEvent.keyDown(middle('MooMovesYou'), { key: 'End' });
    expect(middle('Reserve-Me')).toHaveFocus();
  });

  it('brings a neighbour to the middle, and opens the middle card', () => {
    const onOpen = vi.fn();
    render(<Carousel onOpen={onOpen} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show Postcards' }));
    expect(announced()).toBe('Project 2 of 12: Postcards');
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.click(middle('Postcards'));
    expect(onOpen).toHaveBeenCalledWith(1);
  });

  it('moves with its arrows and its dots', () => {
    render(<Carousel />);
    fireEvent.click(screen.getByRole('button', { name: 'Next project' }));
    expect(announced()).toBe('Project 2 of 12: Postcards');
    fireEvent.click(screen.getByRole('button', { name: 'Previous project' }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous project' }));
    expect(announced()).toBe('Project 12 of 12: Reserve-Me');
    const unico = screen.getByRole('button', { name: 'Unico, project 7 of 12' });
    fireEvent.click(unico);
    expect(announced()).toBe('Project 7 of 12: Unico');
    expect(unico).toHaveAttribute('aria-current', 'true');
    expect(unico).toHaveAttribute('tabindex', '0');
  });

  it('follows the project shown when it changes from outside (the details’ previous and next)', () => {
    const props = { projects, viewMode: 'business' as const, onIndexChange: () => {}, onOpen: () => {}, reducedMotion: true };
    const { rerender } = render(<ProjectCarousel {...props} index={0} />);
    rerender(<ProjectCarousel {...props} index={5} />);
    expect(middle('GiftReggies')).toHaveAttribute('tabindex', '0');
    expect(announced()).toBe('Project 6 of 12: GiftReggies');
  });

  it('loads the platforms as the row nears the screen, and shows them once they are drawn', async () => {
    vi.stubGlobal('IntersectionObserver', Observer);
    const { container } = render(<Carousel />);
    // Far from the screen: nothing loaded, the cards waiting for their platforms.
    expect(stage.props).toBeNull();
    expect(platforms(container, 'loading')).toBe(12);

    scrollRowIntoView();
    await waitFor(() => expect(platforms(container, 'live')).toBe(12));
    expect(stage.props).toMatchObject({ seen: true, moving: false, cardWidth: 320 });

    // Off screen again: it stays loaded, and stops drawing.
    const onScreen = Observer.all.find((o) => o.options.rootMargin === '80px 0px');
    act(() => onScreen?.report(false));
    expect(stage.props).toMatchObject({ seen: false });
    expect(platforms(container, 'live')).toBe(12);
  });

  it('stands the cards on pedestals of their own where the page cannot draw in 3D', async () => {
    vi.stubGlobal('IntersectionObserver', Observer);
    // The failure is expected: React and jsdom report it, and need not.
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const expected = (e: ErrorEvent) => {
      if (e.error?.message === 'WebGL is not available') e.preventDefault();
    };
    window.addEventListener('error', expected);
    stage.fails = true;
    const { container } = render(<Carousel />);
    scrollRowIntoView();
    await waitFor(() => expect(platforms(container, 'css')).toBe(12));
    window.removeEventListener('error', expected);
    // And the carousel still works.
    fireEvent.click(screen.getByRole('button', { name: 'Next project' }));
    expect(announced()).toBe('Project 2 of 12: Postcards');
  });
  it("brings a device before the viewer as a dialog, and back with Escape, focus going back to it", async () => {
    render(<Carousel />);
    const laptop = screen.getByRole('button', { name: "Explore MooMovesYou's web app preview" });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(laptop);
    const dialog = await screen.findByRole('dialog');
    const close = within(dialog).getByRole('button', { name: 'Close the preview and go back to the projects' });
    await waitFor(() => expect(close).toHaveFocus());
    expect(within(dialog).getByText(/Web app/)).toBeInTheDocument();
    // The carousel holds still meanwhile: its keys do not move it.
    fireEvent.keyDown(close, { key: 'ArrowRight' });
    expect(announced()).toMatch(/^Project 1 of 12:/);
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(laptop).toHaveFocus());
  });

  it('closes a sheet open on the phone with Escape before the preview itself', async () => {
    render(<Carousel />);
    const phone = screen.getByRole('button', { name: "Explore MooMovesYou's mobile app preview" });
    fireEvent.click(phone);
    const preview = await screen.findByRole('dialog');
    // Once the phone has arrived, its app: a highlight's details open in a sheet, focus going into it.
    const [first] = projects.find((p) => p.name === 'MooMovesYou')!.technicalHighlights;
    const card = await within(preview).findByRole('button', { name: (name) => name.includes(first) }, { timeout: 4000 });
    act(() => card.focus());
    fireEvent.click(card);
    const sheet = within(preview).getByRole('dialog', { name: first });
    const closeSheet = within(sheet).getByRole('button', { name: 'Close' });
    await waitFor(() => expect(closeSheet).toHaveFocus());
    // Escape closes the sheet, focus going back to its card; the preview stays.
    fireEvent.keyDown(closeSheet, { key: 'Escape' });
    await waitFor(() => expect(within(preview).queryByRole('dialog')).toBeNull(), { timeout: 2000 });
    expect(card).toHaveFocus();
    expect(screen.getByRole('dialog')).toBe(preview);
    // Escape again closes the preview, focus going back to the phone.
    fireEvent.keyDown(card, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 3000 });
    await waitFor(() => expect(phone).toHaveFocus());
  });

  it('makes the second of two phones a stop for the pointer only, the one in front for everyone', () => {
    render(<Carousel />);
    fireEvent.click(screen.getByRole('button', { name: 'TeeSheet, project 9 of 12' }));
    const phones = document.querySelectorAll(`button[aria-label="Explore TeeSheet's mobile app preview"]`);
    expect(phones).toHaveLength(2);
    expect(phones[0]).toHaveAttribute('tabindex', '-1');
    expect(phones[1]).not.toHaveAttribute('tabindex');
    expect(screen.getAllByRole('button', { name: "Explore TeeSheet's mobile app preview" })).toEqual([phones[1]]);
    // A laptop and a phone are two previews: both are stops.
    fireEvent.click(screen.getByRole('button', { name: 'MooMovesYou, project 1 of 12' }));
    expect(screen.getByRole('button', { name: "Explore MooMovesYou's web app preview" })).not.toHaveAttribute('tabindex');
    expect(screen.getByRole('button', { name: "Explore MooMovesYou's mobile app preview" })).not.toHaveAttribute('tabindex');
  });
});
