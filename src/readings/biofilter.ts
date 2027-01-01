import {
  AMMONIA_OXIDISERS,
  HOURS_PER_DAY,
  alertLines,
  consistentHour,
  freeAmmoniaPpm,
  getPh,
  getPpm,
  lostShare,
  nitrifyTank,
  poolShares,
  secondStep,
  unionizedAmmoniaFraction,
  type Hour,
  type Nitrified,
  type Nitrifier,
  type SimulationState,
  type TunableConfig,
} from '../simulation/index.js';

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

/** The 0.1 ppm a test kit reads as zero, cleared over a day: colonies turning over less are no biofilter, whatever the toxins read. */
const LEAST_TURNOVER_PPM = 0.1 / HOURS_PER_DAY;

/** What a standing meal releases an hour over the day ahead, as a share of what it releases in this one. */
function mealOverDay({ living, oxygen }: Hour, config: TunableConfig): number {
  const { temperature } = living.resources;
  const lost = lostShare(poolShares('food', { temperature, oxygen }, living, config.decomposition));
  return lost > 0 ? (1 - (1 - lost) ** HOURS_PER_DAY) / (lost * HOURS_PER_DAY) : 1;
}

/** mg of NH₃ an hour brings the nitrifiers, net of what the flora take, a standing meal counted by its mean over the day. */
function ammoniaLoad(hour: Hour, config: TunableConfig): number {
  const meal = mealOverDay(hour, config);
  const arriving = hour.transfers.map((effect) => {
    if (effect.resource !== 'ammonia' || effect.source === 'nitrogen-cycle-aob') return 0;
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
export function isCycled({ resources, ...tank }: SimulationState, hour: Hour, config: TunableConfig): boolean {
  const lines = alertLines(tank);
  if (freeAmmoniaPpm(resources) >= lines.ammonia || getPpm(resources.nitrite, resources.water) >= lines.nitrite) return false;

  const { living, oxygen } = hour;
  const { water, temperature } = living.resources;
  const { capacity } = nitrifyTank(living, config, oxygen);
  const turnover = (kind: Nitrifier): number => getPpm(sum(Object.values(capacity[kind])), water);
  const ofAmmonia = sum(AMMONIA_OXIDISERS.map(turnover));
  const ofNitrite = turnover('nob') + sum(AMMONIA_OXIDISERS.map((kind) => turnover(kind) * secondStep(kind, config.nitrogenCycle)));
  if (Math.min(ofAmmonia, ofNitrite) < LEAST_TURNOVER_PPM) return false;

  const load = ammoniaLoad(hour, config);
  const standingAt = (ammonia: number): Nitrified =>
    nitrifyTank({ ...living, resources: { ...living.resources, ammonia: ammonia + load, nitrite: lines.nitrite * water } }, config, oxygen);
  const ammoniaLine = (lines.ammonia / unionizedAmmoniaFraction(getPh(living.resources), temperature)) * water;
  if (standingAt(ammoniaLine).ammoniaConsumed < load) return false;

  // Ammonia over the level the load is worked at would feed the nitrite oxidisers more than ever arrives.
  const { nitriteConsumed, nitriteProduced } = consistentHour(
    Math.min(resources.ammonia, ammoniaLine),
    (ammonia) => ({ ammonia, ...standingAt(ammonia) }),
    ({ ammonia, ammoniaConsumed }) => ammonia + load - ammoniaConsumed
  );
  return nitriteConsumed >= nitriteProduced;
}
