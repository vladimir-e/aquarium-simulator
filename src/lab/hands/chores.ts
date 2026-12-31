import { DEFAULT_CONFIG, type SimulationState } from '../../index.js';
import { foodIn, type Chore, type Schedule, type ScheduleEntry } from '../../keeper/index.js';
import { DAY, uncapital } from '../figures.js';
import type { HandId } from '../terms.js';
import { DEVICES, switchOff } from './devices.js';
import { HANDS } from './index.js';
import { percent } from './hand.js';
import { dueIn } from './keeping.js';

/** What only a keeper does, and the hand it is filed under. */
export const KEEPERS_OWN = {
  thinPlanting: { hand: 'removePlant', title: 'Pull what overgrows the floor' },
  rescape: { hand: 'placeHardscape', title: 'Rescape the tank' },
} as const satisfies Partial<Record<Chore['type'], { hand: HandId; title: string }>>;

export function choreSays(chore: Chore, state: SimulationState): string {
  switch (chore.type) {
    case 'feed':
      return 'amount' in chore ? `Feed ${chore.amount} g` : state.fish.length === 0 ? 'Feed the fish' : `Feed ${foodIn(chore, state, DEFAULT_CONFIG).toFixed(2)} g`;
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
      return KEEPERS_OWN.rescape.title;
    case 'switchOff':
      return switchOff(DEVICES[chore.device].name);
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
