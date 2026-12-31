import { DEFAULT_CONFIG, type SimulationState } from '../../index.js';
import { SAMPLE_HOUR, joinHistory, lastSamples, type History, type Keeper } from '../../keeper/index.js';
import { PRESETS, emptyTank, type PresetId } from '../../presets/index.js';
import type { PassedHour } from '../../readings/index.js';
import { DAY } from '../figures.js';
import { faredFrom, recordedDay, watchLastHours, type JudgedHour } from '../run/day.js';
import { noDays, roundedDays, tallyInto, type Days } from '../run/days.js';
import { passForward } from '../run/forward.js';
import { hourOf, type LastHour } from '../run/hour.js';
import { MOVED_DAYS, RECORDED_DAYS, SAMPLE_EVERY } from '../run/sampling.js';

/** A preset as the lab opens it: in the afternoon of the day it was handed over, with the last of its own life on record. */
export interface GrownTank {
  state: SimulationState;
  history: History;
  hour: LastHour;
  day: JudgedHour[];
  days: Days;
}

/** Digits a recorded figure is kept to. More than any screen shows, and a third of the bytes. */
const DIGITS = 6;

const kept = (value: number, digits = DIGITS): number => Number(value.toPrecision(digits));
/** A step's total is only ever added up and drawn. */
const TOTAL_DIGITS = 5;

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
  const afternoon = seed.tick + preset.age * DAY + SAMPLE_HOUR;
  const days = noDays();
  let last: PassedHour;
  const tallied =
    (keeper: Keeper) =>
    (passed: PassedHour): void => {
      if (passed.after.tick > afternoon - MOVED_DAYS * DAY) tallyInto(days, passed, keeper);
      last = passed;
    };
  const past = watchLastHours(seed, seed.tick + preset.age * DAY);
  const life = passForward(seed, { ...options, keeper: { schedule: preset.life }, days: preset.age, observe: past.observe }, tallied({ schedule: preset.life }));
  const handedOver: SimulationState = { ...life.state, logs: [] };

  const { opens, observe } = watchLastHours(handedOver, afternoon);
  const day = passForward(handedOver, { ...options, keeper: preset.keeper, untilTick: afternoon, observe }, tallied(preset.keeper));
  return {
    state: day.state,
    history: rounded(lastSamples(joinHistory(life.history, day.history), (RECORDED_DAYS * DAY) / SAMPLE_EVERY + 1)),
    hour: hourOf(last!),
    days: roundedDays(days, (amount) => kept(amount, TOTAL_DIGITS)),
    day: roundedDay(recordedDay([], [...past.opens.map((state) => faredFrom(state, { schedule: preset.life })), ...opens.map((state) => faredFrom(state, preset.keeper))])),
  };
}
