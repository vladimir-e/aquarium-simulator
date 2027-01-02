import type { SimulationState } from '../../index.js';
import { SAMPLE_HOUR, joinHistory, lastSamples, runForward, type History, type Keeper, type Run } from '../../keeper/index.js';
import { PRESETS, emptyTank, type PresetId } from '../../presets/index.js';
import type { PassedHour } from '../../readings/index.js';
import { DAY } from '../figures.js';
import { faredFrom, recordedDay, watchLastHours, type FaredHour, type JudgedHour } from '../run/day.js';
import { noDays, roundedDays, tallyInto, type Days } from '../run/days.js';
import { seenBy, type SeenFault } from '../run/faults.js';
import { hourOf, type LastHour } from '../run/hour.js';
import { MOVED_DAYS, RECORDED_DAYS, SAMPLE_EVERY } from '../run/sampling.js';

/** A preset as the lab opens it: in the afternoon of the day it was handed over, with the last of its own life on record. */
export interface GrownTank {
  state: SimulationState;
  history: History;
  hour: LastHour;
  day: JudgedHour[];
  days: Days;
  faults: SeenFault[];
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
  const seed = emptyTank(preset);
  const afternoon = seed.tick + preset.age * DAY + SAMPLE_HOUR;
  const days = noDays();
  let last: PassedHour;
  const fares: FaredHour[] = [];
  const recorded = (from: SimulationState, keeper: Keeper, untilTick: number): Run => {
    const { opens, observe } = watchLastHours(untilTick);
    const run = runForward(from, {
      keeper,
      untilTick,
      sampleEvery: SAMPLE_EVERY,
      observe: (passed) => {
        observe(passed);
        if (passed.after.tick > afternoon - MOVED_DAYS * DAY) tallyInto(days, passed);
        last = passed;
      },
    });
    fares.push(...opens.map((state) => faredFrom(state, keeper)));
    return run;
  };
  const life = recorded(seed, { schedule: preset.life }, seed.tick + preset.age * DAY);
  const handedOver: SimulationState = { ...life.state, logs: [] };
  const day = recorded(handedOver, preset.keeper, afternoon);
  return {
    state: day.state,
    history: rounded(lastSamples(joinHistory(life.history, day.history), (RECORDED_DAYS * DAY) / SAMPLE_EVERY + 1)),
    hour: hourOf(last!),
    days: roundedDays(days),
    faults: seenBy(day.state.tick, [], [...life.faults, ...day.faults]),
    day: roundedDay(recordedDay([], fares)),
  };
}
