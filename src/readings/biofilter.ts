import {
  AMMONIA_OXIDISERS,
  HOURS_PER_DAY,
  alertLines,
  freeAmmoniaPpm,
  getPh,
  getPpm,
  lostShare,
  nitrifyAtRest,
  nitrifyTank,
  poolShares,
  SECOND_STEP,
  unionizedAmmoniaFraction,
  type Hour,
  type Nitrifier,
  type SimulationState,
} from '../simulation/index.js';

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

/** The 0.1 ppm a test kit reads as zero, cleared over a day: colonies turning over less are no biofilter, whatever the toxins read. */
const LEAST_TURNOVER_PPM = 0.1 / HOURS_PER_DAY;

/** What a standing meal releases an hour over the day ahead, as a share of what it releases in this one. */
function mealOverDay({ afterBreath, conditions, oxygen }: Hour): number {
  const { temperature } = afterBreath.resources;
  const lost = lostShare(poolShares('food', { temperature, oxygen }, afterBreath, conditions));
  return lost > 0 ? (1 - (1 - lost) ** HOURS_PER_DAY) / (lost * HOURS_PER_DAY) : 1;
}

/** mg of NH₃ an hour brings the nitrifiers, net of what the flora take, a standing meal counted by its mean over the day. */
function ammoniaLoad(hour: Hour): number {
  const meal = mealOverDay(hour);
  const arriving = hour.transfers.map((effect) => {
    if (effect.resource !== 'ammonia' || effect.cause === 'nitrogen-cycle-aob') return 0;
    return effect.part === 'food' ? effect.delta * meal : effect.delta;
  });
  return Math.max(0, sum(arriving));
}

/**
 * Whether a tank is cycled: both toxins under the level its alerts fire at, on
 * colonies that would clear what arrives at them with the toxins standing there,
 * and that turn over enough to count as a biofilter. `hour` is the one ahead of
 * the tank, as `runHour` has it.
 *
 * A tank at its nitrite peak fails on the toxins, and one left unfed until its
 * bed is spent on the turnover. Nothing has to be arriving.
 */
export function isCycled(state: SimulationState, hour: Hour): boolean {
  const { resources } = state;
  const lines = alertLines(state);
  if (freeAmmoniaPpm(resources) >= lines.ammonia || getPpm(resources.nitrite, resources.water) >= lines.nitrite) return false;

  const { afterBreath, conditions, oxygen } = hour;
  const { water, temperature } = afterBreath.resources;
  const { capacity } = nitrifyTank(afterBreath, conditions, oxygen);
  const turnover = (kind: Nitrifier): number => getPpm(sum(Object.values(capacity[kind])), water);
  const ofAmmonia = sum(AMMONIA_OXIDISERS.map(turnover));
  const ofNitrite = turnover('nob') + sum(AMMONIA_OXIDISERS.map((kind) => turnover(kind) * SECOND_STEP[kind]));
  if (Math.min(ofAmmonia, ofNitrite) < LEAST_TURNOVER_PPM) return false;

  const load = ammoniaLoad(hour);
  const ammoniaLine = (lines.ammonia / unionizedAmmoniaFraction(getPh(afterBreath.resources), temperature)) * water;
  const standingAt = (ammonia: number): SimulationState => ({
    ...afterBreath,
    resources: { ...afterBreath.resources, ammonia, nitrite: lines.nitrite * water },
  });
  if (nitrifyTank(standingAt(ammoniaLine + load), conditions, oxygen).ammoniaConsumed < load) return false;

  const { nitriteConsumed, nitriteProduced } = nitrifyAtRest(standingAt(0), conditions, load, oxygen);
  return nitriteConsumed >= nitriteProduced;
}
