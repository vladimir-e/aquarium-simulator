import type { SimulationState } from '../../index.js';
import { KEEPER_HOUR, lastDue, type Chore, type Keeper, type ScheduleEntry } from '../../keeper/index.js';
import { PRESETS, openPreset, type PresetId } from '../../presets/index.js';
import type { LabTank } from '../tank/tank.js';
import { DEVICE_IDS, isRunning, type DeviceId } from './devices.js';
import { HANDS, type HandId } from './index.js';

/** One thing done to a tank by hand, and the hour it was done. */
export interface Done {
  tick: number;
  hand: HandId;
  settings: object;
  title: string;
}

/** One thing done to a tank, whoever did it. */
export interface Deed {
  tick: number;
  by: 'hand' | 'keeper';
  hand: HandId;
  title: string;
}

type KeeperOnly = Exclude<Chore['type'], HandId>;

const KEEPERS_OWN: Record<KeeperOnly, { hand: HandId; title: string }> = {
  thinPlanting: { hand: 'removePlant', title: 'Pull what overgrows the floor' },
  rescape: { hand: 'placeHardscape', title: 'Rescape the tank' },
  switchOff: { hand: 'filter', title: 'Switch a device off' },
};

const handOf = (type: Chore['type']): HandId => (type in HANDS ? (type as HandId) : KEEPERS_OWN[type as KeeperOnly].hand);

/** Everything recorded as done to a tank since it was opened, by either, oldest first. */
export function deedsOf({ history, done }: LabTank): Deed[] {
  return [
    ...history.chores.map(({ tick, type }): Deed => ({
      tick,
      by: 'keeper',
      hand: handOf(type),
      title: type in HANDS ? HANDS[type as HandId].name : KEEPERS_OWN[type as KeeperOnly].title,
    })),
    ...done.map(({ tick, hand, title }): Deed => ({ tick, by: 'hand', hand, title })),
  ].sort((a, b) => a.tick - b.tick);
}

const isRebuilt = ({ done }: LabTank): boolean => done.some(({ hand }) => hand === 'size');

/** The last hour a hand was laid on a tank before it was opened, off the life it was grown by. */
function beforeOpening(id: PresetId, hand: HandId, grown: number): number | null {
  const { life } = PRESETS.find((preset) => preset.id === id)!;
  const dues = life
    .filter(({ action }) => handOf(action.type) === hand && action.type !== 'switchOff')
    .map((entry) => lastDue(entry, grown - 1, KEEPER_HOUR))
    .filter((tick) => tick !== null);
  return dues.length > 0 ? Math.max(...dues) : null;
}

const opened = new Map<PresetId, SimulationState>();
function openedAs(id: PresetId): SimulationState {
  const state = opened.get(id) ?? openPreset(id).state;
  opened.set(id, state);
  return state;
}

/** The tick a verb was last done at, by hand or by the keeper; null for one nobody has done. */
export function lastDone(id: PresetId, tank: LabTank, hand: HandId): number | null {
  const ticks = deedsOf(tank).flatMap((deed) => (deed.hand === hand ? [deed.tick] : []));
  if (ticks.length > 0) return ticks.at(-1)!;
  return isRebuilt(tank) ? null : beforeOpening(id, hand, openedAs(id).tick);
}

/**
 * The devices a tank has, running or not. The engine keeps only whether each
 * runs, so one that is off is told from one never fitted by its having run here:
 * when the tank was opened, or since by hand.
 */
export const fittedTo = (id: PresetId, { state, done }: Pick<LabTank, 'state' | 'done'>): DeviceId[] =>
  DEVICE_IDS.filter((device) => isRunning(state, device) || isRunning(openedAs(id), device) || done.some(({ hand }) => hand === device));

/** The keeper with only the chores that have not been taken over. */
export const atWork = ({ keeper, taken }: Pick<LabTank, 'keeper' | 'taken'>): Keeper => ({
  ...keeper,
  schedule: keeper.schedule.filter(({ action }) => !taken.includes(action.type)),
});

/** Hours until a chore next comes round; null for one that never does again. */
export function dueIn(entry: ScheduleEntry, tick: number, hour: number = KEEPER_HOUR): number | null {
  const furthest = 'on' in entry ? entry.on : Math.max(entry.every, (entry.from ?? 1) - tick / 24 + 1);
  for (let ahead = (hour - (tick % 24) + 24) % 24; ahead <= (furthest + 1) * 24; ahead += 24) {
    if (lastDue(entry, tick + ahead, hour) === tick + ahead) return ahead;
  }
  return null;
}
