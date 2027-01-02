import { COLONY_SPECIES, STATE_VERSION, faultText, type ColonySpecies, type Fault, type SimulationState } from '../../index.js';
import { historyOf, joinHistory, lastSamples, type History, type Keeper } from '../../keeper/index.js';
import type { LivedOn } from '../hands/keeping.js';
import { DEVICES, lacksPower, switchOff } from '../hands/devices.js';
import { HANDS, laidOn } from '../hands/index.js';
import { stoppedIn, titleOf } from '../hands/record.js';
import type { Done, LabTank, Reach } from '../terms.js';
import { recordedDay, without } from '../run/day.js';
import { handedDays, joinDays, noDays } from '../run/days.js';
import { handedOn } from '../run/hour.js';
import { KEPT_SAMPLES } from '../run/sampling.js';

/** Entries of the engine's log a tank is carried with. Nothing is read off them but what an act or a run has just added, and all of them cross to the worker and back with every beat. */
export const KEPT_LOGS = 100;

const names = new WeakMap<LabTank, string>();
let named = 0;
/** Tells a tank as it stands from every other, and from itself at any other time. */
export function nameOf(tank: LabTank): string {
  const name = names.get(tank) ?? `${named++}`;
  names.set(tank, name);
  return name;
}

const recorded = (earlier: History, later: History): History => lastSamples(joinHistory(earlier, later), KEPT_SAMPLES);

function report(faults: readonly Fault[]): void {
  // eslint-disable-next-line no-console
  for (const fault of faults) console.error(faultText(fault));
}

/** The tank after a run of it, any fault of the engine's on the way told on the console. */
export function carried(tank: LabTank, { state, history, hour, days, hours, faults }: LivedOn): LabTank {
  report(faults);
  return {
    ...tank,
    state: { ...state, logs: state.logs.slice(-KEPT_LOGS) },
    history: recorded(tank.history, history),
    hour,
    days: joinDays(tank.days, days),
    day: recordedDay(tank.day, hours),
  };
}

/** The routine with each chore due when its own period is up, counted from a tank's first day. */
const fromDayOne = ({ schedule, ...keeper }: Keeper): Keeper => ({
  ...keeper,
  schedule: schedule.map((entry) => ('on' in entry ? entry : { ...entry, from: entry.every })),
});

/** The colonies a hand made others of: one goes by its species, and what the old one went through is not the new one's. */
const remade = (before: SimulationState, after: SimulationState): ColonySpecies[] => {
  const [was, is] = [before, after].map(({ colonies }) => new Map(colonies.map((colony) => [colony.species, colony])));
  return COLONY_SPECIES.filter((species) => was!.get(species) !== is!.get(species));
};

/** What stands switched off comes along to a new tank so, and is still the tank's to start again. */
const broughtAlong = (tank: LabTank, tick: number): Done[] => stoppedIn(tank).filter((device) => !lacksPower(tank.state, device)).map((device) => ({ tick, hand: device, settings: {}, title: switchOff(DEVICES[device].name) }));

/** The tank after a hand has been laid on it, with that on its record: the same tank where it did not take it. */
export function handled(tank: LabTank, reach: Reach): LabTank {
  const { state: before, history } = tank;
  const { state, transfers, faults } = laidOn(before, reach);
  report(faults);
  if (state === before) return tank;
  const entry: Done = { tick: state.tick, ...reach, title: titleOf(reach, tank) };
  if (HANDS[reach.hand].leavesBehind) return { ...tank, state, keeper: fromDayOne(tank.keeper), history: historyOf(state), hour: null, day: [], days: noDays(), done: [...broughtAlong(tank, state.tick), entry] };
  const now = historyOf(state, before);
  return {
    ...tank,
    state,
    history: recorded(history, now),
    hour: tank.hour && handedOn(tank.hour, state, transfers),
    day: without(tank.day, remade(before, state)),
    days: handedDays(tank.days, state.tick, transfers, reach.hand),
    done: [...tank.done, entry],
  };
}

/** Bump when the shape of a saved tank changes. What the engine keeps in one has its own version beside it. */
export const SAVE_VERSION = 15;

export interface SavedTank {
  save: number;
  engine: number;
  tank: LabTank;
}

export const toSave = (tank: LabTank): SavedTank => ({ save: SAVE_VERSION, engine: STATE_VERSION, tank });

/** The tank a save holds, or nothing where another version of the lab or the engine wrote it. */
export const fromSave = (saved: SavedTank | undefined): LabTank | null =>
  saved?.save === SAVE_VERSION && saved.engine === STATE_VERSION ? saved.tank : null;
