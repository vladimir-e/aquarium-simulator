import { DEFAULT_CONFIG, type SimulationState } from '../../index.js';
import { SAMPLE_HOUR, joinHistory, lastSamples, runForward, type History } from '../../keeper/index.js';
import { PRESETS, emptyTank, type PresetId } from '../../presets/index.js';
import { DAY } from '../figures.js';
import { faredFrom, recordedDay, watchLastHours, type JudgedHour } from '../run/day.js';
import { hourFrom, type LastHour } from '../run/hour.js';
import { RECORDED_DAYS, SAMPLE_EVERY } from '../run/sampling.js';

/** A preset as the lab opens it: in the afternoon of the day it was handed over, with the last of its own life on record. */
export interface GrownTank {
  state: SimulationState;
  history: History;
  hour: LastHour;
  day: JudgedHour[];
}

/** Digits a recorded figure is kept to. More than any screen shows, and a third of the bytes. */
const DIGITS = 6;

const kept = (value: number): number => Number(value.toPrecision(DIGITS));

const rounded = ({ readings, ...history }: History): History => ({
  ...history,
  readings: Object.fromEntries(Object.entries(readings).map(([id, column]) => [id, column.map((value) => (value === null ? null : kept(value)))])) as History['readings'],
});

const roundedDay = (day: JudgedHour[]): JudgedHour[] => JSON.parse(JSON.stringify(day, (_, value: unknown) => (typeof value === 'number' && !Number.isInteger(value) ? kept(value) : value))) as JudgedHour[];

/**
 * Lives a preset's whole life over, from its empty tank, for the record its
 * saved state does without; then on to the afternoon under its own keeper.
 */
export function grow(id: PresetId): GrownTank {
  const preset = PRESETS.find((each) => each.id === id)!;
  const options = { config: DEFAULT_CONFIG, sampleEvery: SAMPLE_EVERY };
  const seed = emptyTank(preset);
  const past = watchLastHours(seed, seed.tick + preset.age * DAY);
  const life = runForward(seed, { ...options, keeper: { schedule: preset.life }, days: preset.age, observe: past.observe });
  const handedOver: SimulationState = { ...life.state, logs: [] };

  const afternoon = handedOver.tick + SAMPLE_HOUR;
  const { opens, observe } = watchLastHours(handedOver, afternoon);
  const day = runForward(handedOver, { ...options, keeper: preset.keeper, untilTick: afternoon, observe });
  return {
    state: day.state,
    history: rounded(lastSamples(joinHistory(life.history, day.history), (RECORDED_DAYS * DAY) / SAMPLE_EVERY + 1)),
    hour: hourFrom(opens.at(-1)!, preset.keeper),
    day: roundedDay(recordedDay([], [...past.opens.map((state) => faredFrom(state, { schedule: preset.life })), ...opens.map((state) => faredFrom(state, preset.keeper))])),
  };
}
