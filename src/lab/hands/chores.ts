import { totalFishMass, type SimulationState } from '../../index.js';
import type { Chore, Schedule, ScheduleEntry } from '../../keeper/index.js';
import { DEVICES } from './devices.js';
import { HANDS } from './index.js';
import { percent } from './hand.js';
import { dueIn } from './record.js';

/** A chore as the keeper would say it. */
export function choreSays(chore: Chore, state: SimulationState): string {
  switch (chore.type) {
    case 'feed':
      return 'amount' in chore ? `Feed ${chore.amount} g` : `Feed ${(chore.shareOfStock * totalFishMass(state.fish)).toFixed(2)} g`;
    case 'waterChange':
      return `Change ${percent(chore.amount)} of the water${chore.vacuum ? ' and vacuum' : ''}`;
    case 'topOff':
      return 'Top off';
    case 'trimPlants':
      return `Trim the plants to ${chore.targetSize}%`;
    case 'thinPlanting':
      return 'Pull what overgrows the floor';
    case 'dose':
      return `Dose ${chore.amountMl} ml of fertilizer`;
    case 'rootTab':
      return `Push ${chore.count} root tabs in`;
    case 'filterClean':
      return `Rinse the filter in ${chore.water} water`;
    case 'mediaSwap':
      return 'Replace the filter media';
    case 'rescape':
      return 'Rescape the tank';
    case 'switchOff':
      return `Switch the ${DEVICES[chore.device].name.toLowerCase()} off`;
    case 'scrubAlgae':
      return 'Scrub the glass';
    default:
      return HANDS[chore.type].name;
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
  return hours < 24 ? `in ${hours} h` : `in ${Math.floor(hours / 24)} ${hours < 48 ? 'day' : 'days'}`;
}

/** Hours to the next chore of a routine. */
export function nextIn(schedule: Schedule, tick: number, hour?: number): number | null {
  const dues = schedule.map((entry) => dueIn(entry, tick, hour)).filter((due) => due !== null);
  return dues.length > 0 ? Math.min(...dues) : null;
}
