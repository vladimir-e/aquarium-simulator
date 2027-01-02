import type { SimulationState } from '../../index.js';
import type { Chore, Schedule, ScheduleEntry } from '../../keeper/index.js';
import { DAY, uncapital } from '../figures.js';
import type { DeviceId, HandId } from '../terms.js';
import { DEVICES, cutPower, restorePower, switchOff } from './devices.js';
import { sayFeeding } from './feeding.js';
import { HANDS } from './index.js';
import { percent } from './hand.js';
import { dueIn } from './keeping.js';

/** What an act is filed under: the hand that does it, or the room and the tap, which no hand reaches. */
export type Filed = HandId | 'room' | 'tap';

/** What a keeper does that goes by no hand's name, and what it is filed under. */
export const KEEPERS_OWN = {
  thinPlanting: { hand: 'removePlant', title: 'Pull what overgrows the floor' },
  rescape: { hand: 'placeHardscape', title: 'Rescape the tank' },
  resetHardscape: { hand: 'placeHardscape', title: 'Set the stone and wood back fresh' },
  layBed: { hand: 'bed', title: 'Change the bed' },
  setRoom: { hand: 'room', title: 'Change the room' },
  setTap: { hand: 'tap', title: 'Change the tap water' },
} as const satisfies Partial<Record<Chore['type'], { hand: Filed; title: string }>>;

export const setsDevice = (device: DeviceId, isOff: boolean): string => (isOff ? switchOff : (name: string): string => `Set the ${uncapital(name)}`)(DEVICES[device].name);

export function choreSays(chore: Chore, state: SimulationState): string {
  switch (chore.type) {
    case 'feed':
      return `Feed ${sayFeeding(chore, state)}`;
    case 'waterChange':
      return `Change ${percent(chore.amount)} of the water${chore.vacuum ? ' and vacuum' : ''}`;
    case 'topOff':
      return 'Top off';
    case 'trimPlants':
      return `Trim the plants to ${chore.targetSize}%`;
    case 'thinPlanting':
      return KEEPERS_OWN.thinPlanting.title;
    case 'dose':
      return `Dose ${chore.amountMl} ml of fertilizer`;
    case 'rootTab':
      return `Push ${chore.count} root tabs in`;
    case 'filterClean':
      return `Rinse the filter in ${chore.water} water`;
    case 'mediaSwap':
      return 'Replace the filter media';
    case 'rescape':
    case 'resetHardscape':
    case 'layBed':
    case 'setRoom':
    case 'setTap':
      return KEEPERS_OWN[chore.type].title;
    case 'setLogLimit':
      return 'Set how much of its log the tank keeps';
    case 'setDevice':
      return setsDevice(chore.device, 'enabled' in chore.settings && chore.settings.enabled === false);
    case 'cutPower':
      return (chore.hours === 0 ? restorePower : cutPower)(DEVICES[chore.device].name);
    case 'scrubAlgae':
      return 'Scrub the glass';
    default:
      return HANDS[chore.type].name;
  }
}

/** The same in a few words, where a line has room for no more. */
export function choreInShort(chore: Chore, state: SimulationState): string {
  switch (chore.type) {
    case 'waterChange':
      return `${percent(chore.amount)} water change`;
    case 'dose':
      return `dose ${chore.amountMl} ml`;
    case 'thinPlanting':
      return 'thin the plants';
    case 'trimPlants':
      return 'trim the plants';
    case 'filterClean':
      return 'rinse the filter';
    case 'mediaSwap':
      return 'replace the media';
    default:
      return uncapital(choreSays(chore, state));
  }
}

export function often(entry: ScheduleEntry): string {
  if ('on' in entry) return `on day ${entry.on}`;
  if (entry.every === 1) return 'every day';
  return entry.every === 7 ? 'every week' : `every ${entry.every} days`;
}

export function untilDue(hours: number | null): string {
  if (hours === null) return 'not again';
  if (hours === 0) return 'now';
  return hours < DAY ? `in ${hours} h` : `in ${Math.floor(hours / DAY)} ${hours < 2 * DAY ? 'day' : 'days'}`;
}

export function nextIn(schedule: Schedule, tick: number, hour?: number): number | null {
  const dues = schedule.map((entry) => dueIn(entry, tick, hour)).filter((due) => due !== null);
  return dues.length > 0 ? Math.min(...dues) : null;
}
