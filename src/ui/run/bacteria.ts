/**
 * Biofilter readout: both colonies against their ceiling, what they convert an
 * hour, and where the nitrite peak falls.
 */

import {
  calculateEvaporation,
  ammoniaIn,
  colonyHour,
  colonyQuarters,
  freeAmmoniaPpm,
  nitrify,
  shear,
  sustainedColony,
  unionizedAmmoniaFraction,
  type Nitrified,
  type Quarters,
} from '../../simulation/systems/index.js';
import {
  ALGAE_KINDS,
  addOrganics,
  decompose,
  poolShares,
  scaleOrganics,
  type PoolShares,
  type SimulationState,
} from '../../simulation/index.js';
import { calculateSoilExchange } from '../../simulation/equipment/substrate.js';
import { colonisableSurface } from '../../simulation/equipment/index.js';
import { scapeHour } from '../../simulation/equipment/hardscape.js';
import { atoRefill } from '../../simulation/equipment/ato.js';
import type { NitrogenCycleConfig, TunableConfig } from '../../simulation/config/index.js';
import {
  COLONY_KEYS,
  getPpm,
  guildPopulation,
  HABITATS,
  type Colonies,
  type Guild,
  type Habitat,
} from '../../simulation/resources/index.js';
import { sum } from '../../simulation/core/sum.js';
import { getGhMass, getKhMass } from '../../simulation/resources/helpers.js';
import { getPh } from '../../simulation/core/carbonate.js';
import { alkalinityMoved, MW_NH3, NH3_TO_NO2_MASS_RATIO, PROTONS_PER_N } from '../../simulation/core/chemistry.js';
import type { OrganicResourceKey } from '../../simulation/resources/index.js';
import type { HourAhead } from './ahead.js';
import { grazedShare, wasteInflow } from './waste.js';

/** Within a tenth of the most the surfaces will hold, %, a colony counts as having no room left. */
const SURFACE_BOUND_PCT = 90;

/** How far ahead the cycle projection will look before giving up, in ticks. */
const PROJECTION_HORIZON = 24 * 180;

/** What a hobby test kit reads as zero, ppm. */
const TRACE_PPM = 0.1;

/**
 * The same trace as free NH₃, ppm: what `TRACE_PPM` of total ammonia holds at
 * pH 7.75 and 25 °C. AOB feed on the free form alone, so a colony at rest
 * leaves more total ammonia standing the more acid its water, on a free share
 * that hardly moves.
 */
const TRACE_FREE_AMMONIA_PPM = 0.003;

/**
 * The least throughput that still counts as a biofilter, ppm/h: one test-kit
 * trace cleared over a day. Below it the colonies are turning over less than
 * the keeper's kit could ever show, which is the state an unfed tank fades into
 * — bed spent, both toxins at zero, and nothing left that a feeding would not
 * spike. An unfed tank falls under it as its bed's mulm rots down; a fed one
 * stays over it for as long as the ration keeps the colonies turning over.
 *
 * A ppm figure, so it is the same test at every volume for a load that scales
 * with volume, which the bed's rot does. A fixed ration does not: the pinch of
 * food that holds a nano over this floor leaves a stock tank under it.
 */
const MIN_CLEARANCE_PPM_PER_HOUR = TRACE_PPM / 24;

/**
 * Whether a colony is big enough to matter at all rather than being a rounding
 * error, and can take what arrives at it each hour while holding its substrate
 * at `trace`.
 *
 * The second is an hour of the engine's own chain on water at trace, not the
 * colony's ceiling: uptake and the delivery to it both fall with the
 * concentration, so a colony whose ceiling covers its load can still only keep
 * up by letting the toxin climb until the curve pays for it.
 */
function clearsAtTrace(throughput: number, clearedAtTrace: number, arriving: number): boolean {
  return throughput >= MIN_CLEARANCE_PPM_PER_HOUR && clearedAtTrace >= arriving;
}

/**
 * The word every surface uses for the state of a biofilter — list row, section
 * header, inspector and CLI all read the same predicate, so they all say this.
 */
export function cycleWord(cycled: boolean): string {
  return cycled ? 'cycled' : 'uncycled';
}

export interface Colony {
  /** Every habitat together. */
  count: number;
  /** Of those, how many live on the filter media. */
  onMedia: number;
  ceiling: number;
  /** Share of this colony's own ceiling, 0–100. */
  pct: number;
  /**
   * How near it is, 0–100, to the most its surfaces could hold of a glutted
   * colony in the oxygen and free NH₃ where it sits, against what it loses to
   * decay and shedding, each surface counted by the water reaching it. A bed's
   * grains are most of a tank's ceiling and too poorly fed to fill, so a colony
   * packed onto the glass and the media has no room left well short of `pct` 100.
   */
  fullness: number;
}

export interface ConversionRates {
  /** NH₃ ppm standing waste and the bed's mulm release as they rot this hour. */
  wasteToAmmonia: number;
  /** NH₃ ppm excreted straight through fish gills this hour. */
  gillsToAmmonia: number;
  /** NH₃ ppm rotting food releases this hour. */
  foodToAmmonia: number;
  /** NH₃ ppm the plants' stores take up from the water this hour. */
  plantAmmoniaUptake: number;
  /** NH₃ ppm the blooms' stores and spores take up from the water this hour. */
  algaeAmmoniaUptake: number;
  /** NH₃ ppm the AOB colony takes out of the water this hour. */
  ammoniaOxidised: number;
  /** Arriving minus what the flora take and the AOB oxidise — positive means ammonia is climbing. */
  netAmmonia: number;
  /** NO₂ ppm the AOB colony produces this hour. */
  ammoniaToNitrite: number;
  /** NO₂ ppm the NOB colony clears this hour. */
  nitriteToNitrate: number;
  /** Produced minus cleared — positive means nitrite is climbing. */
  netNitrite: number;
}

export interface BacteriaReadout {
  aob: Colony;
  nob: Colony;
  /** Colonisable biofilm, every habitat together, cm². */
  surface: number;
  /**
   * Share of that biofilm both colonies together have taken, 0–100. Occupancy
   * and not health: a colony grows to its load, so an ordinary cycled tank sits
   * at a couple of percent and the rest is the room it has left.
   */
  colonisation: number;
  /**
   * Both toxins at trace or under: nitrite by a keeper's kit, ammonia by the
   * free NH₃ in it, which is what harms fish and what AOB feed on. Acid water
   * can hold total ammonia a kit still shows. Half the cycle test, carried
   * separately because the surfaces that explain the word have to know which
   * half failed: uncycled while this holds is the colonies clearing less than
   * the tank asks of them.
   */
  atTrace: boolean;
  /**
   * The keeper's own test, with ammonia judged on free NH₃: both toxins at
   * trace, and colonies big enough to keep them there. A single tick cannot
   * see the one thing a run can — that a nitrite peak was passed rather than
   * never reached.
   *
   * Nitrite standing at trace is what keeps this off a tank at its nitrite
   * peak, where "produced no longer exceeds consumed" first goes true and a
   * keeper stocking on it would lose the fish. The throughput each stage has to
   * show is what keeps it off the other end: a tank left unfed until its bed is
   * spent holds both readings at zero on colonies that have faded to nothing,
   * and a single feeding would spike it.
   *
   * Nothing has to be arriving, though. A mature colony with an empty tank in
   * front of it reads cycled, because it will take the next feeding — so this
   * is not a claim that nitrate is climbing, and no surface may say it is.
   *
   * Deliberately not a share of the surface ceiling: surface is a cap for the
   * overstocked, and an ordinary stocked tank settles at a few percent of it.
   */
  cycled: boolean;
  rates: ConversionRates;
}

function readColony(
  colonies: Colonies,
  guild: Guild,
  quarters: Record<Habitat, Quarters>,
  { oxygen, freeAmmonia }: Pick<Nitrified, 'oxygen' | 'freeAmmonia'>,
  temperature: number,
  config: NitrogenCycleConfig
): Colony {
  const count = guildPopulation(colonies, guild);
  const ceiling = sum(HABITATS.map((habitat) => quarters[habitat].ceiling));
  const flow = sum(HABITATS.map((habitat) => quarters[habitat].flow));
  const filled = sum(
    HABITATS.map((habitat) => {
      const { ceiling, flow } = quarters[habitat];
      const shedRate = config.detachmentRate * shear(quarters[habitat], config);
      const held = sustainedColony(guild, temperature, oxygen[habitat], ceiling, freeAmmonia[habitat], shedRate, config);
      return held > 0 ? flow * Math.min(1, colonies[COLONY_KEYS[habitat][guild]] / held) : 0;
    })
  );
  return {
    count,
    onMedia: colonies[COLONY_KEYS.media[guild]],
    ceiling,
    pct: ceiling > 0 ? Math.min(100, (count / ceiling) * 100) : 0,
    fullness: flow > 0 ? (filled / flow) * 100 : 0,
  };
}

/** One bacteria unit, in cells — the gauge `bacteriaPerCm2` and the seed are quoted in. */
const CELLS_PER_UNIT = 1e6;

const SI_PREFIXES = ['', 'k', 'M', 'G', 'T'];

/**
 * A population in cells. Colonies span six orders of magnitude between a fresh
 * seed and a canister at its ceiling, so the digits go to an SI prefix rather
 * than to a comma-grouped wall of them.
 */
export function colonyCount(units: number): string {
  let cells = units * CELLS_PER_UNIT;
  let step = 0;
  // Rounded before compared, so a figure that prints as 1000.0 takes the next
  // prefix rather than overflowing this one.
  while (step < SI_PREFIXES.length - 1 && Number(cells.toFixed(1)) >= 1000) {
    cells /= 1000;
    step++;
  }
  return step === 0 ? Math.round(cells).toString() : `${cells.toFixed(1)} ${SI_PREFIXES[step]}`;
}

export function bacteriaReadout(
  state: SimulationState,
  config: TunableConfig,
  ahead: HourAhead
): BacteriaReadout {
  const r = state.resources;
  const nc = config.nitrogenCycle;
  const quarters = colonyQuarters(state, nc);
  const water = r.water;

  // The AOB stage sees the ammonia the flora left and gill excretion landing
  // after them in the active tier. Rot lands in the passive pass beside it, so
  // the colony meets what the rotting pools release next hour.
  const gills = ahead.gillAmmonia;
  const rotAmmonia = (pool: OrganicResourceKey): number => ammoniaIn(ahead.rot[pool].rotted);
  const food = rotAmmonia('food');
  const algae = ALGAE_KINDS.reduce((sum, kind) => sum + ahead.algae[kind].waterUptake.ammonia, 0);
  const flora = ahead.waterUptake.ammonia + algae;
  const ammoniaProduced = rotAmmonia('waste') + rotAmmonia('mulm');
  const met = { ammonia: r.ammonia - flora + gills, nitrite: r.nitrite };
  const chainOn = (stocks: typeof met): Nitrified =>
    nitrify({ ...stocks, water, temperature: r.temperature, ph: ahead.ph }, r, quarters, ahead.oxygen, nc);
  const { ammoniaConsumed, nitriteProduced, nitriteConsumed, capacity, oxygen, freeAmmonia } = chainOn(met);
  const throughput = (guild: Guild): number => getPpm(sum(Object.values(capacity[guild])), water);

  const rates: ConversionRates = {
    wasteToAmmonia: getPpm(ammoniaProduced, water),
    gillsToAmmonia: getPpm(gills, water),
    foodToAmmonia: getPpm(food, water),
    plantAmmoniaUptake: getPpm(ahead.waterUptake.ammonia, water),
    algaeAmmoniaUptake: getPpm(algae, water),
    ammoniaOxidised: getPpm(ammoniaConsumed, water),
    netAmmonia: getPpm(gills + ammoniaProduced + food - flora - ammoniaConsumed, water),
    ammoniaToNitrite: getPpm(nitriteProduced, water),
    nitriteToNitrate: getPpm(nitriteConsumed, water),
    netNitrite: getPpm(nitriteProduced - nitriteConsumed, water),
  };
  const atTrace = freeAmmoniaPpm(r) < TRACE_FREE_AMMONIA_PPM && getPpm(r.nitrite, water) < TRACE_PPM;
  const ammoniaLoad = Math.max(0, ammoniaProduced + food + gills - flora);
  const nitriteLoad = ammoniaLoad * NH3_TO_NO2_MASS_RATIO;
  const ammoniaTrace = (TRACE_FREE_AMMONIA_PPM / unionizedAmmoniaFraction(ahead.ph, r.temperature)) * water;
  const ammoniaCleared = chainOn({ ...met, ammonia: ammoniaTrace + ammoniaLoad }).ammoniaConsumed;
  const nitriteToCome = Math.max(0, nitriteLoad - nitriteProduced);
  const nitriteCleared = chainOn({ ...met, nitrite: TRACE_PPM * water + nitriteToCome }).nitriteConsumed;
  const aob = readColony(r, 'aob', quarters, { oxygen, freeAmmonia }, r.temperature, nc);
  const nob = readColony(r, 'nob', quarters, { oxygen, freeAmmonia }, r.temperature, nc);
  return {
    aob,
    nob,
    surface: colonisableSurface(state),
    colonisation: (aob.pct + nob.pct) / 2,
    atTrace,
    cycled:
      atTrace &&
      clearsAtTrace(throughput('aob'), ammoniaCleared, ammoniaLoad) &&
      clearsAtTrace(throughput('nob'), nitriteCleared, nitriteLoad),
    rates,
  };
}

export interface CycleProjection {
  /** Ticks from now until nitrite tops out. */
  hours: number;
  /** Nitrite at the peak, ppm. */
  ppm: number;
  /** Flora the chain alone never sees: what they draw and what they shed both move the peak off `ppm`. */
  feeders: ('plants' | 'algae')[];
}

/** Plants, and blooms the lamp can light or whose reserve can grow them in the dark. */
function ammoniaFeeders(state: SimulationState): CycleProjection['feeders'] {
  const { light } = state.equipment;
  const feeders: CycleProjection['feeders'] = [];
  if (state.plants.length > 0) feeders.push('plants');
  if ((light.enabled && light.par > 0) || ALGAE_KINDS.some((kind) => state.algae[kind].budget.reserve > 0)) feeders.push('algae');
  return feeders;
}

/**
 * Run the engine's own nitrogen chain forward to find the nitrite peak.
 *
 * Waste inflow, rotting food, the share the colonies graze, biofilm surface, temperature and the dissolved
 * gases are held at today's values, so this answers "if nothing else changes"
 * — feeding more, adding fish or a water change all move it. Evaporation and
 * its refill, the pools' rot and settling, and the KH the chain spends and the
 * bed and the scape move are not choices: they run every tick whatever the
 * keeper does, so the projection carries them.
 *
 * The chain runs alone. Plants and the blooms move the peak either way — growth
 * draws ammonia, shedding and die-back rot back into it — and which way turns
 * on the whole flora pass rather than a rate to hold, so the figure is the
 * cycle's alone and names the flora that will shift it.
 */
export function projectNitritePeak(
  state: SimulationState,
  config: TunableConfig,
  ahead: HourAhead,
  horizon: number = PROJECTION_HORIZON
): CycleProjection | null {
  const r = state.resources;
  const nc = config.nitrogenCycle;
  const quarters = colonyQuarters(state, nc);
  if (r.water <= 0) return null;
  const { oxygen } = ahead;

  const steadyInflow = addOrganics(...wasteInflow(ahead).sources.map((source) => source.inflow));
  const gills = ahead.gillAmmonia;
  const food = ahead.rot.food;
  const grazed = { waste: grazedShare(ahead, 'waste'), mulm: grazedShare(ahead, 'mulm') };

  const { environment, equipment } = state;
  const { capacity } = state.tank;
  let bed = equipment.substrate;
  let scape = equipment.hardscape.items;
  let reserve = bed.organicReserve;
  let water = r.water;
  let waste = r.waste;
  let ammonia = r.ammonia;
  let { kh, gh } = r;
  let nitrite = r.nitrite;
  const colonies: Colonies = {
    surfaceAob: r.surfaceAob,
    surfaceNob: r.surfaceNob,
    bedAob: r.bedAob,
    bedNob: r.bedNob,
    mediaAob: r.mediaAob,
    mediaNob: r.mediaNob,
  };

  let peakPpm = getPpm(nitrite, water);
  let peakAt = 0;

  for (let hour = 1; hour <= horizon; hour++) {
    water -= calculateEvaporation({ ...state, resources: { ...r, water } }, config.evaporation);
    const refill = atoRefill(equipment.ato, water, capacity);
    water += refill;
    kh += getKhMass(environment.tapKh, refill);
    gh += getGhMass(environment.tapGh, refill);
    const taken = calculateSoilExchange({ kh, gh, water }, bed, capacity, config.waterChemistry);
    const { dissolved, acid, leached } = scapeHour({ co2: r.co2, kh, gh, water }, scape, config.waterChemistry);
    bed = { ...bed, khReserve: bed.khReserve - taken };
    if (leached > 0) scape = scape.map((item) => ({ ...item, tannins: item.tannins * (1 - leached) }));
    kh += dissolved - taken - acid;
    gh += dissolved - taken;

    const tank = { ...state, resources: { ...r, water } };
    const shares = (pool: OrganicResourceKey): PoolShares =>
      poolShares(pool, { temperature: r.temperature, oxygen }, tank, config.decomposition);

    waste = scaleOrganics(waste, 1 - grazed.waste);
    reserve = scaleOrganics(reserve, 1 - grazed.mulm);
    const wasteHour = decompose(waste, shares('waste'));
    const mulmHour = decompose(reserve, shares('mulm'));
    waste = addOrganics(waste, scaleOrganics(wasteHour.rotted, -1), scaleOrganics(wasteHour.settled, -1), steadyInflow);
    reserve = addOrganics(reserve, wasteHour.settled, food.settled, ahead.bloomMulm, scaleOrganics(mulmHour.rotted, -1));

    const seen = ammonia + gills;
    const rotted = ammoniaIn(addOrganics(food.rotted, wasteHour.rotted, mulmHour.rotted));
    kh += alkalinityMoved(gills / MW_NH3, PROTONS_PER_N.mint);
    const ph = getPh({ co2: r.co2, kh, water });
    const meets = { ammonia: seen, nitrite, water, temperature: r.temperature, ph };
    const chain = nitrify(meets, colonies, quarters, oxygen, nc);
    ammonia = seen + rotted - chain.ammoniaConsumed;
    kh += alkalinityMoved(rotted / MW_NH3, PROTONS_PER_N.mint) + chain.alkalinityMoved;
    nitrite += chain.nitriteProduced - chain.nitriteConsumed;
    for (const { key, growth, death, drift } of colonyHour(chain, colonies, quarters, meets, nc)) {
      colonies[key] += growth - death + drift;
    }

    const nitritePpm = getPpm(nitrite, water);

    if (nitritePpm > peakPpm) {
      peakPpm = nitritePpm;
      peakAt = hour;
    } else if (peakAt > 0 && nitritePpm < peakPpm * 0.9) {
      break;
    }
  }

  if (peakAt === 0) return null;
  return { hours: peakAt, ppm: peakPpm, feeders: ammoniaFeeders(state) };
}

function inDays(hours: number): string {
  if (hours < 48) return `in ${hours} h`;
  return `in ${Math.round(hours / 24)} d`;
}

function peakClause(projection: CycleProjection | null): string {
  if (!projection) return ` No nitrite peak within ${PROJECTION_HORIZON / 24} d at this production rate.`;
  const peak = ` The cycle alone peaks nitrite at ${projection.ppm.toFixed(2)} ppm ${inDays(projection.hours)}`;
  return projection.feeders.length > 0 ? `${peak}; the ${projection.feeders.join(' and ')} here will shift it.` : `${peak}.`;
}

/** What the two colonies mean together — the sentence the numbers add up to. */
export function bacteriaSummary(
  readout: BacteriaReadout,
  projection: CycleProjection | null
): string {
  const { aob, nob, rates, atTrace, cycled } = readout;

  // Ahead of the growing-colony lines, which promise a colony that catches up:
  // one already on its surface has nowhere left to do it, and under a load big
  // enough to fill a biofilm nitrite is always climbing.
  //
  // No projection either, and for the same reason: a peak is where a growing
  // colony overtakes its load, so a colony with no growth left in it has none.
  // On a tank fed hard enough to reach this state the projector returns the
  // 180-day horizon rather than a peak the tank passes through.
  if (aob.fullness >= SURFACE_BOUND_PCT && nob.fullness >= SURFACE_BOUND_PCT) {
    return 'Both colonies are as large as this tank’s surfaces will hold — until the tank offers more biofilm, more load has nowhere to go.';
  }

  if (!cycled && rates.netAmmonia > 0) {
    return `Uncycled. Ammonia arrives faster than the young AOB colony can oxidise it, and climbs until the colony grows into it.${peakClause(projection)}`;
  }

  if (nob.count < aob.count && rates.netNitrite > 0) {
    const behind = Math.round((1 - nob.count / aob.count) * 100);
    return `NOB trail AOB by ${behind}\u00a0% — nitrite accumulates until the colony catches up.${peakClause(projection)}`;
  }

  if (atTrace && !cycled) {
    return `Both toxins are at trace, on colonies too small to hold a feeding — ${Math.round(readout.colonisation)}\u00a0% of the biofilm this tank offers.`;
  }

  if (rates.netNitrite <= 0) {
    return `The biofilter is clearing nitrite at least as fast as it appears, on ${Math.round(readout.colonisation)}\u00a0% of the biofilm this tank offers.`;
  }

  return `Nitrite rising at ${rates.netNitrite.toFixed(4)} ppm/h.${peakClause(projection)}`;
}
