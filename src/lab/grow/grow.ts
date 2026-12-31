import { DEFAULT_CONFIG, type SimulationState } from '../../index.js';
import { SAMPLE_HOUR, joinHistory, lastSamples, runForward, type History } from '../../keeper/index.js';
import { PRESETS, emptyTank, type PresetId } from '../../presets/index.js';
import { hourFrom, type LastHour } from '../tank/hour.js';
import { SAMPLE_EVERY } from '../tank/sampling.js';

/** A preset as the lab opens it: in the afternoon of the day it was handed over, with the last of its own life on record. */
export interface GrownTank {
  state: SimulationState;
  history: History;
  hour: LastHour;
}

const RECORDED_DAYS = 30;
/** Digits a recorded figure is kept to. More than any screen shows, and a third of the bytes. */
const DIGITS = 6;

const rounded = ({ readings, ...history }: History): History => ({
  ...history,
  readings: Object.fromEntries(
    Object.entries(readings).map(([id, column]) => [id, column.map((value) => (value === null ? null : Number(value.toPrecision(DIGITS))))])
  ) as History['readings'],
});

/**
 * Lives a preset's whole life over, from its empty tank, for the record its
 * saved state does without; then on to the afternoon under its own keeper.
 */
export function grow(id: PresetId): GrownTank {
  const preset = PRESETS.find((each) => each.id === id)!;
  const options = { config: DEFAULT_CONFIG, sampleEvery: SAMPLE_EVERY };
  const life = runForward(emptyTank(preset), { ...options, keeper: { schedule: preset.life }, days: preset.age });
  const handedOver: SimulationState = { ...life.state, logs: [] };

  let before = handedOver;
  const day = runForward(handedOver, {
    ...options,
    keeper: preset.keeper,
    untilTick: handedOver.tick + SAMPLE_HOUR,
    observe: (state) => {
      if (state.tick === handedOver.tick + SAMPLE_HOUR - 1) before = state;
    },
  });
  return {
    state: day.state,
    history: rounded(lastSamples(joinHistory(life.history, day.history), (RECORDED_DAYS * 24) / SAMPLE_EVERY + 1)),
    hour: hourFrom(before, preset.keeper),
  };
}
