import type { SummonSlot } from './summons';

/** A label of the phones' row: the element the scene places, and its box's size (px, unscaled), kept by the page. */
export interface RowLabel {
  el: HTMLElement;
  width: number;
  height: number;
}

/**
 * The page's side of the army (ArmyOverlay), which the scene (ShadowArmy) keeps placed over the
 * summons each frame, without React: the label over the labelled summon's head, and a focus target
 * over each summon's body. On phones, where the army is a carousel behind him, each summon has its
 * own label instead, shown for the one in front and its neighbours.
 */
export interface ArmyDom {
  /** The label: its transform puts it at the summon's head (its anchor), `--label-shift` slides it along the screen. */
  label: HTMLElement | null;
  /** The label's size (px), kept by the page as its content changes, so the scene never measures it. */
  labelSize: { width: number; height: number };
  targets: Map<SummonSlot, HTMLElement>;
  /**
   * Phones: a label for each summon. The scene sets its transform (at the head), its opacity and
   * visibility, `--label-shift` (along the screen), `--label-thread` (its thread's length, px before
   * `--label-scale`), `--label-scale` and `--label-front` (1 in front).
   */
  row: Map<SummonSlot, RowLabel>;
}

export function createArmyDom(): ArmyDom {
  return { label: null, labelSize: { width: 0, height: 0 }, targets: new Map(), row: new Map() };
}
