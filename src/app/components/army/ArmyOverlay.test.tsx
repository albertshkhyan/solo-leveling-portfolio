import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef } from 'react';
import type { SceneApi } from '../dragon/DragonScene';
import { ArmyOverlay, roleOf, summonTechnologies, type ArmyOverlayProps } from './ArmyOverlay';
import { createArmyDom } from './armyDom';
import { carouselStepPx } from './carousel';
import { SUMMONS, activeSummons, type SummonSlot } from './summons';
import { allSoldiers } from '@/data/shadowArmy';

/** Where the fake scene finds each summon across the page (CSS px). */
function pick(x: number): SummonSlot | null {
  if (x < 100) return 1; // Frontend Engineering
  if (x < 200) return 6; // AI Engineering (a draft)
  if (x < 300) return 3; // Backend & APIs (Igris)
  if (x < 400) return 4; // System Architecture
  if (x < 450) return 7; // Testing & Quality (a draft)
  return null;
}

const api = {
  setArmyFocus: vi.fn<SceneApi['setArmyFocus']>(),
  setCarousel: vi.fn<SceneApi['setCarousel']>(),
};

function Harness(props: Partial<ArmyOverlayProps>) {
  const section = useRef<HTMLElement>(null);
  const dom = useRef(createArmyDom());
  const sceneApi = useRef<SceneApi | null>({
    hitTest: () => null,
    pickSummon: (x) => pick(x),
    setArmyFocus: api.setArmyFocus,
    setCarousel: api.setCarousel,
  });
  return (
    <section ref={section} data-testid="hero">
      <ArmyOverlay
        section={section}
        sceneApi={sceneApi}
        dom={dom}
        summons={activeSummons(true)}
        ready
        paused={false}
        mobile={false}
        onStatus={vi.fn()}
        onDossier={vi.fn()}
        {...props}
      />
    </section>
  );
}

const hero = () => screen.getByTestId('hero');
/** The targets, shown over their summons as the scene does once it has placed them. */
const targets = () => {
  const all = [...document.querySelectorAll<HTMLButtonElement>('button[aria-label$="open its window"]')];
  for (const t of all) t.style.visibility = 'visible';
  return all;
};
const label = () => document.querySelector('[data-army-ui] > div > div') as HTMLElement;
const labelShown = () => label().style.opacity === '1';
const moveTo = (x: number) => fireEvent.pointerMove(hero(), { clientX: x, clientY: 300, pointerType: 'mouse' });
const clickAt = (x: number, pointerType = 'mouse') => {
  fireEvent.pointerDown(hero(), { clientX: x, clientY: 300, pointerType });
  fireEvent.click(hero(), { clientX: x, clientY: 300 });
};

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  // A frame at once (its id 0: none pending once it has run).
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    cb(0);
    return 0;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {});
  api.setArmyFocus.mockClear();
  api.setCarousel.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ArmyOverlay: the pointer', () => {
  it('labels the summon under the pointer, one at a time, and lights it in the scene', () => {
    render(<Harness />);
    expect(labelShown()).toBe(false);
    moveTo(50);
    expect(labelShown()).toBe(true);
    expect(label()).toHaveTextContent('Frontend Engineering');
    expect(label()).toHaveTextContent('Senior Frontend Engineer');
    expect(api.setArmyFocus).toHaveBeenLastCalledWith(1, 0);
    moveTo(150);
    expect(label()).toHaveTextContent('AI Engineering');
    expect(label()).toHaveTextContent('Draft');
    expect(api.setArmyFocus).toHaveBeenLastCalledWith(6, 0);
  });

  it('keeps the label a moment over a gap, then lets it go', async () => {
    render(<Harness />);
    moveTo(50);
    moveTo(600);
    // Not at once: a gap between two boxes of one body does not make it flicker.
    expect(labelShown()).toBe(true);
    await waitFor(() => expect(labelShown()).toBe(false));
    expect(api.setArmyFocus).toHaveBeenLastCalledWith(0, 0);
  });

  it('opens a window with what the page already says of that skill, and nothing more', () => {
    render(<Harness />);
    clickAt(350);
    const dialog = screen.getByRole('dialog', { name: 'System Architecture' });
    const card = allSoldiers.find((s) => s.id === 4)!;
    expect(dialog).toHaveTextContent(card.title);
    expect(dialog).toHaveTextContent(card.subtitle);
    for (const skill of card.skills) expect(dialog).toHaveTextContent(skill.name);
    // Its career line, with the role it is from.
    expect(dialog).toHaveTextContent('Set up and maintained CI/CD pipelines and app configuration for iOS and Android releases');
    expect(dialog).toHaveTextContent(roleOf('current'));
    // No numbers of the card's own: no metrics, no levels, no percentages.
    for (const m of card.metrics) expect(dialog).not.toHaveTextContent(m.value);
    for (const e of card.expertise) expect(dialog).not.toHaveTextContent(`${e.value}`);
    expect(dialog).not.toHaveTextContent('%');
    expect(api.setArmyFocus).toHaveBeenLastCalledWith(0, 4);
  });

  it('closes the window with its button, with Escape, and with a click on nothing', () => {
    render(<Harness />);
    clickAt(50);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close the window' }));
    return waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      .then(() => {
        clickAt(50);
        fireEvent.keyDown(window, { key: 'Escape' });
        return waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      })
      .then(() => {
        clickAt(50);
        clickAt(700);
        return waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      });
  });

  it('switches the window to another summon clicked', () => {
    render(<Harness />);
    clickAt(50);
    expect(screen.getByRole('dialog', { name: 'Frontend Engineering' })).toBeInTheDocument();
    clickAt(250);
    return waitFor(() => expect(screen.getByRole('dialog', { name: 'Backend & APIs' })).toBeInTheDocument());
  });
});

describe('ArmyOverlay: touch', () => {
  it('labels a summon at the first touch and opens it at the second', () => {
    render(<Harness />);
    clickAt(50, 'touch');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(labelShown()).toBe(true);
    expect(label()).toHaveTextContent('Tap again for details');
    clickAt(50, 'touch');
    expect(screen.getByRole('dialog', { name: 'Frontend Engineering' })).toBeInTheDocument();
  });

  it('puts the label away at a touch on nothing', () => {
    render(<Harness />);
    clickAt(50, 'touch');
    clickAt(700, 'touch');
    expect(labelShown()).toBe(false);
  });
});

describe('ArmyOverlay: the keyboard', () => {
  it('has a target for every summon, once the army has risen', () => {
    const { rerender } = render(<Harness ready={false} />);
    expect(targets()).toHaveLength(7);
    for (const t of screen.getAllByRole('button', { name: /open its window/ })) expect(t).toHaveAttribute('tabindex', '-1');
    rerender(<Harness ready />);
    for (const t of screen.getAllByRole('button', { name: /open its window/ })) expect(t).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('button', { name: 'AI Engineering (draft): open its window' })).toBeInTheDocument();
  });

  it('labels the focused summon, opens it, and comes back to it on Escape', async () => {
    render(<Harness />);
    targets();
    const target = screen.getByRole('button', { name: 'Backend & APIs: open its window' });
    act(() => target.focus());
    expect(labelShown()).toBe(true);
    expect(label()).toHaveTextContent('Backend & APIs');
    fireEvent.click(target, { detail: 0 });
    const dialog = screen.getByRole('dialog', { name: 'Backend & APIs' });
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Close the window' })).toHaveFocus());
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(target).toHaveFocus());
  });
});

describe('ArmyOverlay: before the army stands, and over other windows', () => {
  it('picks nothing before the army has risen', () => {
    render(<Harness ready={false} />);
    moveTo(50);
    clickAt(50);
    expect(labelShown()).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('picks nothing while another window has the page', () => {
    render(<Harness paused />);
    moveTo(50);
    expect(labelShown()).toBe(false);
  });
});

describe('ArmyOverlay: its windows', () => {
  it('links Igris to his status window, and a finished card to its full card', () => {
    const onStatus = vi.fn();
    const onDossier = vi.fn();
    render(<Harness onStatus={onStatus} onDossier={onDossier} />);
    clickAt(250);
    fireEvent.click(screen.getByRole('button', { name: 'Igris’s status' }));
    expect(onStatus).toHaveBeenCalledWith('igris');
    fireEvent.click(screen.getByRole('button', { name: 'Full card' }));
    expect(onDossier).toHaveBeenCalledWith(allSoldiers.find((s) => s.id === 3));
  });

  it('says a draft is one, shows only what it has, and has no full card', () => {
    render(<Harness />);
    clickAt(420);
    const dialog = screen.getByRole('dialog', { name: 'Testing & Quality' });
    expect(within(dialog).getByText('Draft')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('This card is still being written');
    // Its figure is its own model (the Titan), not a stand-in.
    expect(dialog).not.toHaveTextContent('stand-in');
    expect(dialog).toHaveTextContent('Cypress');
    expect(dialog).toHaveTextContent('MooMovesYou');
    expect(within(dialog).queryByRole('button', { name: 'Full card' })).toBeNull();
  });

  it('says a stand-in is one, for a card still waiting for its model (development only)', () => {
    const waiting = SUMMONS.map((s) => (s.slot === 7 ? { ...s, body: { kind: 'pending' } as const } : s));
    render(<Harness summons={activeSummons(true, waiting)} />);
    moveTo(420);
    expect(label()).toHaveTextContent('Model to come');
    clickAt(420);
    expect(screen.getByRole('dialog', { name: 'Testing & Quality' })).toHaveTextContent('Its figure is a stand-in until its model is made.');
  });
});

describe('ArmyOverlay: phones, where the army is a carousel', () => {
  const dots = () => screen.getByRole('group', { name: 'The shadow army' });
  /** The summon in front, as its dot says. */
  const front = () => within(dots()).getAllByRole('button').find((b) => b.getAttribute('aria-current') === 'true')?.getAttribute('aria-label');
  const next = () => screen.queryByRole('button', { name: /^Next skill/ });
  const previous = () => screen.queryByRole('button', { name: /^Previous skill/ });
  const swipeHint = () => screen.queryByText('Swipe to explore skills');
  /** A summon's label in the row (its box). */
  const rowLabel = (name: string) => screen.getByText(name).closest('button')!;
  /** A finger across the hero: `[x, ms]` at each point, down at the first and up at the last. */
  const swipe = (points: [number, number][]) => {
    let now = points[0][1];
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    try {
      points.forEach(([x, t], i) => {
        now = t;
        const init = { clientX: x, clientY: 300, pointerType: 'touch' };
        if (i === 0) fireEvent.pointerDown(hero(), init);
        else if (i === points.length - 1) fireEvent.pointerUp(hero(), init);
        else fireEvent.pointerMove(hero(), init);
      });
    } finally {
      clock.mockRestore();
    }
  };

  it('stands Igris in front to start, with an arrow to either neighbour and a dot for each summon', () => {
    render(<Harness mobile />);
    expect(within(dots()).getAllByRole('button')).toHaveLength(7);
    expect(front()).toBe('Backend & APIs');
    expect(within(dots()).getByRole('button', { name: 'AI Engineering (draft)' })).toBeInTheDocument();
    expect(previous()).toHaveAccessibleName('Previous skill: Mobile Engineering');
    expect(next()).toHaveAccessibleName('Next skill: System Architecture');
    expect(api.setCarousel).toHaveBeenLastCalledWith(2, 0);
    // The scene lights the one in front.
    expect(api.setArmyFocus).toHaveBeenLastCalledWith(3, 0);
  });

  it('steps the row with its arrows and its dots, and has no arrow past either end', async () => {
    render(<Harness mobile />);
    fireEvent.click(next()!);
    expect(front()).toBe('System Architecture');
    expect(api.setCarousel).toHaveBeenLastCalledWith(3, 0);
    fireEvent.click(within(dots()).getByRole('button', { name: 'Frontend Engineering' }));
    expect(front()).toBe('Frontend Engineering');
    expect(api.setCarousel).toHaveBeenLastCalledWith(0, 0);
    await waitFor(() => expect(previous()).toBeNull());
    fireEvent.click(within(dots()).getByRole('button', { name: 'Testing & Quality (draft)' }));
    expect(front()).toBe('Testing & Quality (draft)');
    await waitFor(() => expect(next()).toBeNull());
  });

  it('drags the row under a sideways swipe and lets it settle on the summon it was flicked toward; a swipe is not a tap', () => {
    render(<Harness mobile />);
    swipe([
      [300, 0],
      [295, 10],
      [250, 40],
      [250, 60],
    ]);
    // Not before the finger has gone far enough to be a swipe; then with it, and on to the next.
    expect(api.setCarousel).not.toHaveBeenCalledWith(2, -5);
    expect(api.setCarousel).toHaveBeenCalledWith(2, -50);
    expect(api.setCarousel).toHaveBeenLastCalledWith(3, 0);
    expect(front()).toBe('System Architecture');
    // The click that ends a swipe opens nothing.
    fireEvent.click(hero(), { clientX: 350, clientY: 300 });
    expect(screen.queryByRole('dialog')).toBeNull();
    // The next press is a tap again, whatever makes it.
    clickAt(350);
    expect(screen.getByRole('dialog', { name: 'System Architecture' })).toBeInTheDocument();
  });

  it('settles a slow drag as far as it went, and takes a short one back', () => {
    render(<Harness mobile />);
    const step = carouselStepPx(window.innerWidth);
    swipe([
      [900, 0],
      [900 - step, 300],
      [900 - 2.2 * step, 600],
      [900 - 2.2 * step, 900],
      [900 - 2.2 * step, 1200],
    ]);
    expect(front()).toBe('Performance & Scalability');
    swipe([
      [300, 2000],
      [300 + 0.1 * step, 2400],
      [300 + 0.1 * step, 2800],
    ]);
    expect(front()).toBe('Performance & Scalability');
    expect(api.setCarousel).toHaveBeenLastCalledWith(4, 0);
  });

  it('opens the summon in front at a tap, and brings a neighbour to the front at a tap on it', () => {
    render(<Harness mobile />);
    clickAt(350, 'touch');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(front()).toBe('System Architecture');
    clickAt(350, 'touch');
    expect(screen.getByRole('dialog', { name: 'System Architecture' })).toBeInTheDocument();
  });

  it('does the same at a tap on a summon’s label', () => {
    render(<Harness mobile />);
    fireEvent.click(rowLabel('Frontend Engineering'));
    expect(front()).toBe('Frontend Engineering');
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(rowLabel('Frontend Engineering'));
    expect(screen.getByRole('dialog', { name: 'Frontend Engineering' })).toBeInTheDocument();
  });

  it('keeps an open window on the summon in front as the row moves', async () => {
    render(<Harness mobile />);
    clickAt(250, 'touch');
    expect(screen.getByRole('dialog', { name: 'Backend & APIs' })).toBeInTheDocument();
    fireEvent.click(next()!);
    expect(await screen.findByRole('dialog', { name: 'System Architecture' })).toBeInTheDocument();
    expect(api.setArmyFocus).toHaveBeenLastCalledWith(4, 4);
  });

  it('says to swipe until the row is first moved, and tells the page once', async () => {
    const onExplore = vi.fn();
    render(<Harness mobile onExplore={onExplore} />);
    expect(swipeHint()).toBeInTheDocument();
    // A tap on nothing does not move it.
    clickAt(700, 'touch');
    expect(swipeHint()).toBeInTheDocument();
    expect(onExplore).not.toHaveBeenCalled();
    fireEvent.click(next()!);
    await waitFor(() => expect(swipeHint()).toBeNull());
    expect(onExplore).toHaveBeenCalledTimes(1);
    fireEvent.click(previous()!);
    expect(onExplore).toHaveBeenCalledTimes(1);
    expect(swipeHint()).toBeNull();
  });

  it('keeps the hint out of the way of a window', async () => {
    render(<Harness mobile />);
    clickAt(250, 'touch');
    expect(screen.getByRole('dialog', { name: 'Backend & APIs' })).toBeInTheDocument();
    await waitFor(() => expect(swipeHint()).toBeNull());
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(await screen.findByText('Swipe to explore skills')).toBeInTheDocument();
  });

  it('brings the summon the keyboard is on to the front', () => {
    const onExplore = vi.fn();
    render(<Harness mobile onExplore={onExplore} />);
    targets();
    act(() => screen.getByRole('button', { name: 'Frontend Engineering: open its window' }).focus());
    expect(front()).toBe('Frontend Engineering');
    // Not the visitor's own move of the row: the hint stays.
    expect(onExplore).not.toHaveBeenCalled();
  });

  it('has no row on wider screens, before the army stands, or under the page’s own windows', () => {
    const { rerender } = render(<Harness />);
    expect(screen.queryByRole('group', { name: 'The shadow army' })).toBeNull();
    expect(next()).toBeNull();
    expect(swipeHint()).toBeNull();
    expect(api.setCarousel).not.toHaveBeenCalled();
    rerender(<Harness mobile ready={false} />);
    expect(screen.queryByRole('group', { name: 'The shadow army' })).toBeNull();
    expect(swipeHint()).toBeNull();
    rerender(<Harness mobile paused />);
    expect(screen.queryByRole('group', { name: 'The shadow army' })).toBeNull();
    expect(next()).toBeNull();
  });
});

describe('what a window lists', () => {
  it('lists a card’s skills, or its tooling where it has none, once each', () => {
    const frontend = allSoldiers.find((s) => s.id === 1)!;
    expect(summonTechnologies(frontend)).toEqual(frontend.skills.map((s) => s.name));
    const testing = allSoldiers.find((s) => s.id === 7)!;
    expect(summonTechnologies(testing)).toEqual(['Jest', 'React Testing Library', 'Cypress', 'Detox', 'Appium']);
  });

  it('names a career line’s role as the career section does', () => {
    expect(roleOf('past-3')).toBe('Frontend Engineer · Brainstorm · 2020 – 2021');
    expect(roleOf('nobody')).toBe('nobody');
  });
});
