import type { AddColonyAction, AddFishAction, AddPlantAction } from '../simulation/index.js';
import type { Chore, Schedule, ScheduleEntry } from '../keeper/index.js';

export const DAILY = 1;
export const WEEKLY = 7;
export const MONTHLY = 30;

/** Size a trim cuts plants back to, % of a full unit. */
export const TRIM_TARGET = 85;

/** Share of the bed's mulm a gravel vac pulls at a water change. */
export const VACUUM_SHARE = 0.15;

/** The day's food as a share of the stock's mass that keeps fish fed without fouling the water. */
export const RATION = 0.01;

/** The size a plant comes from the shop at, % of a full unit. */
export const PLANTING_SIZE = 50;

export const daily = (action: Chore): ScheduleEntry => ({ every: DAILY, action });
export const weekly = (action: Chore): ScheduleEntry => ({ every: WEEKLY, action });
export const monthly = (action: Chore): ScheduleEntry => ({ every: MONTHLY, action });

/** A water change with the gravel vac run over the bed. */
export const change = (amount: number, vacuum = VACUUM_SHARE): Chore => ({ type: 'waterChange', amount, vacuum });
export const ration = (shareOfStock = RATION): ScheduleEntry => daily({ type: 'feed', shareOfStock });
export const topOff = daily({ type: 'topOff' });
export const scrub = weekly({ type: 'scrubAlgae' });
export const trim: Schedule = [weekly({ type: 'trimPlants', targetSize: TRIM_TARGET }), weekly({ type: 'thinPlanting' })];
export const dose = (amountMl: number): ScheduleEntry => weekly({ type: 'dose', amountMl });
export const rootTabs = (count: number): ScheduleEntry => monthly({ type: 'rootTab', count });

const times = (count: number, entry: ScheduleEntry): Schedule => Array.from({ length: count }, () => entry);

export const fish = (
  on: number,
  species: AddFishAction['species'],
  count: number,
  bought: Pick<AddFishAction, 'sex' | 'size'> = {}
): Schedule => times(count, { on, action: { type: 'addFish', species, ...bought } });

export const plant = (on: number, species: AddPlantAction['species'], count: number, initialSize = PLANTING_SIZE): Schedule =>
  times(count, { on, action: { type: 'addPlant', species, initialSize } });

export const colony = (on: number, species: AddColonyAction['species'], count: number): ScheduleEntry => ({
  on,
  action: { type: 'addColony', species, count },
});

/** A routine taken up on one day of a life and kept until another where it is given, each chore first done when its own period is up. */
export const over = (from: number, until: number | undefined, routine: Schedule): Schedule =>
  routine.map((entry) =>
    'on' in entry ? entry : { ...entry, from: from + entry.every - 1, ...(until === undefined ? {} : { until }) }
  );

const FEEDING_UP = 14;
const BOTTLED_AMMONIA: Chore = { type: 'doseAmmonia', ppm: 1 };

/**
 * A fishless cycle: bottled ammonia every week, after half the water is changed
 * to thin the nitrite and bring back the KH the cycle spends. The last two weeks
 * it is dosed daily, to grow the colony on something like a stocked tank's load and
 * keep it fed until the fish come, and most of the water is changed on the last day
 * for what that made.
 */
export const fishlessCycle = (days: number): Schedule => [
  { on: 1, action: BOTTLED_AMMONIA },
  ...over(1, days - 1, [weekly(change(0.5, 0))]),
  ...over(1, days - FEEDING_UP, [weekly(BOTTLED_AMMONIA)]),
  ...over(days - FEEDING_UP + 1, days - 1, [daily(BOTTLED_AMMONIA)]),
  { on: days, action: change(0.8) },
];
