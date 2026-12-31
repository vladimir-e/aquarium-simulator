/**
 * Biofilter readout: both colonies against their ceiling, what they convert an
 * hour, and where the nitrite peak falls.
 */

import {
  calculateEvaporation,
  ammoniaIn,
  colonyHour,
  colonyQuarters,
  nitrify,
  secondStep,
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
  filterFlush,
  lostShare,
  scaleOrganics,
  type Fish,
  type Organics,
  type PoolHour,
  type PoolShares,
  type SimulationState,
} from '../../simulation/index.js';
import { calculateSoilExchange } from '../../simulation/equipment/substrate.js';
import { calculateCirculation, colonisableSurface } from '../../simulation/equipment/index.js';
import { scapeHour } from '../../simulation/equipment/hardscape.js';
import { atoRefill } from '../../simulation/equipment/ato.js';
import type { NitrogenCycleConfig, TunableConfig } from '../../simulation/config/index.js';
import type { LivestockConfig } from '../../simulation/config/livestock.js';
import {
  COLONY_KEYS,
  getPpm,
  HABITATS,
  KINDS,
  mapPools,
  NITRIFIERS,
  type Colonies,
  type Guild,
  type Habitat,
  type Nitrifier,
} from '../../simulation/resources/index.js';
import { alertLines } from '../../simulation/livestock/tolerance.js';
import { consistentHour } from '../../simulation/core/kinetics.js';
import { NO_ORGANICS, portion } from '../../simulation/core/organics.js';
import { sum } from '../../simulation/core/sum.js';
import { peckedShare } from '../../simulation/livestock/index.js';
import { appetite, digest, energyYield, filling, gutRoom, reserveYield } from '../../simulation/systems/digestion.js';
import { FISH_COMPOSITION, fishParams } from '../../simulation/systems/fish-body.js';
import { serve } from '../../simulation/systems/foraging.js';
import { getGhMass, getKhMass } from '../../simulation/resources/helpers.js';
import { getPh } from '../../simulation/core/carbonate.js';
import { alkalinityMoved, MW_NH3, PROTONS_PER_N } from '../../simulation/core/chemistry.js';
import type { OrganicPool } from '../../simulation/resources/index.js';
import { READINGS } from '../../readings/index.js';
import type { FishAhead, HourAhead } from './ahead.js';
import { grazedShare, wasteInflow } from './waste.js';
import { TICKS_PER_DAY } from '../utils/clock.js';

/** Within a tenth of the most the surfaces will hold, %, a colony counts as having no room left. */
const SURFACE_BOUND_PCT = 90;

/** How far ahead the cycle projection will look before giving up, in ticks. */
const PROJECTION_HORIZON = 24 * 180;

/**
 * The least throughput that still counts as a biofilter, ppm/h: the 0.1 ppm a
 * hobby test kit reads as zero, cleared over a day. Below it the colonies are turning over less than
 * the keeper's kit could ever show, which is the state an unfed tank fades into
 * — bed spent, both toxins at zero, and nothing left that a feeding would not
 * spike. An unfed tank falls under it as its bed's mulm rots down; a fed one
 * stays over it for as long as the ration keeps the colonies turning over.
 *
 * A ppm figure, so it is the same test at every volume for a load that scales
 * with volume, which the bed's rot does. A fixed ration does not: the pinch of
 * food that holds a nano over this floor leaves a stock tank under it.
 */
const MIN_CLEARANCE_PPM_PER_HOUR = 0.1 / 24;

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
  /** Both toxins under the level the alerts fire at, where the tank's most sensitive animal starts to be harmed. */
  underEdge: boolean;
  /**
   * Whether each colony clears what arrives at it, a standing meal counted by its
   * mean over the day ahead, with its toxin standing at that level. Uptake and
   * delivery both rise with the concentration, so one that does settles below it,
   * and one that does not climbs past it.
   */
  holds: Record<Guild, boolean>;
  /** Whether each colony could turn over enough to count as a biofilter at all. */
  turnsOver: Record<Guild, boolean>;
  /**
   * Both toxins under the edge, on colonies that hold them there and turn over
   * enough to count as a biofilter.
   *
   * The toxins keep this off a tank at its nitrite peak, where a colony at last
   * clears as much as it is brought and a keeper stocking on it would lose the
   * fish. The turnover keeps it off a tank left unfed until its bed is spent,
   * which reads zero on colonies that have faded to nothing.
   *
   * Nothing has to be arriving: a mature colony with an empty tank in front of
   * it reads cycled, because it will take the next feeding, so no surface may
   * say from this that nitrate is climbing. Nor is it a share of the surface
   * ceiling: an ordinary stocked tank settles at a few percent of that.
   */
  cycled: boolean;
  rates: ConversionRates;
}

function readColony(
  state: SimulationState,
  guild: Guild,
  quarters: Record<Habitat, Quarters>,
  { oxygen, inhibitors }: Pick<Nitrified, 'oxygen' | 'inhibitors'>,
  config: NitrogenCycleConfig
): Colony {
  const { resources: colonies } = state;
  const count = READINGS[guild].read(state);
  const ceiling = sum(HABITATS.map((habitat) => quarters[habitat].ceiling));
  const flow = sum(HABITATS.map((habitat) => quarters[habitat].flow));
  const filled = sum(
    HABITATS.map((habitat) => {
      const { ceiling, flow } = quarters[habitat];
      const shedRate = config.detachmentRate * shear(quarters[habitat], config);
      const taken = sum(
        KINDS[guild].map((kind) => {
          const held = sustainedColony(kind, colonies.temperature, oxygen[habitat], ceiling, inhibitors[habitat], shedRate, config);
          return held > 0 ? colonies[COLONY_KEYS[habitat][kind]] / held : 0;
        })
      );
      return flow * Math.min(1, taken);
    })
  );
  return {
    count,
    onMedia: READINGS[`media_${guild}`].read(state),
    ceiling,
    pct: ceiling > 0 ? Math.min(100, (count / ceiling) * 100) : 0,
    fullness: flow > 0 ? (filled / flow) * 100 : 0,
  };
}

/** One bacteria unit, in cells — the gauge `bacteriaPerCm2` and the seeding rate are quoted in. */
const CELLS_PER_UNIT = 1e6;

const SI_PREFIXES = ['', 'k', 'M', 'G', 'T'];

/**
 * A population in cells. Colonies span six orders of magnitude between a new
 * colony and a canister at its ceiling, so the digits go to an SI prefix rather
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

/**
 * What a pool releases an hour over the day ahead, against what it releases this
 * hour, as it runs down with nothing added: a meal left standing gives up most of
 * itself in its first hours, and a colony has the day to work it down.
 */
export function meanOverDay({ shares }: PoolHour): number {
  const lost = lostShare(shares);
  return lost > 0 ? (1 - (1 - lost) ** TICKS_PER_DAY) / (lost * TICKS_PER_DAY) : 1;
}

export function bacteriaReadout(
  state: SimulationState,
  config: TunableConfig,
  ahead: HourAhead
): BacteriaReadout {
  const r = state.resources;
  const nc = config.nitrogenCycle;
  const quarters = colonyQuarters(state, config);
  const water = r.water;

  // The AOB stage sees the ammonia the flora left and gill excretion landing
  // after them in the active tier. Rot lands in the passive pass beside it, so
  // the colony meets what the rotting pools release next hour.
  const gills = ahead.gillAmmonia;
  const rotAmmonia = (pool: OrganicPool): number => ammoniaIn(ahead.rot[pool].rotted);
  const food = rotAmmonia('food');
  const algae = ALGAE_KINDS.reduce((sum, kind) => sum + ahead.algae[kind].waterUptake.ammonia, 0);
  const flora = ahead.waterUptake.ammonia + algae;
  const ammoniaProduced = rotAmmonia('waste') + rotAmmonia('carrion') + rotAmmonia('mulm') + ammoniaIn(ahead.flushed);
  const met = { ammonia: r.ammonia - flora + gills, nitrite: r.nitrite };
  const chainOn = (stocks: typeof met): Nitrified =>
    nitrify({ ...stocks, water, temperature: r.temperature, ph: ahead.ph }, r, quarters, ahead.oxygen, nc);
  const { ammoniaConsumed, nitriteProduced, nitriteConsumed, capacity, oxygen, inhibitors } = chainOn(met);
  const throughput = (kind: Nitrifier): number => getPpm(sum(Object.values(capacity[kind])), water);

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
  const edge = alertLines(state);
  const underEdge = (READINGS.nh3.read(state) ?? 0) < edge.ammonia && (READINGS.no2.read(state) ?? 0) < edge.nitrite;
  const ammoniaLoad = Math.max(0, ammoniaProduced + food * meanOverDay(ahead.rot.food) + gills - flora);
  const arriving = (ammonia: number): Nitrified => chainOn({ ammonia: ammonia + ammoniaLoad, nitrite: edge.nitrite * water });
  const ammoniaEdge = (edge.ammonia / unionizedAmmoniaFraction(ahead.ph, r.temperature)) * water;
  const atEdge = arriving(ammoniaEdge);
  const ammoniaHeld = atEdge.ammoniaConsumed >= ammoniaLoad;
  // The nitrite is asked of a tank whose ammonia stands where the load is worked
  // and no more: a stock over that feeds the nitrite oxidisers more than ever arrives.
  const workedFrom = (ammonia: number): { hour: Nitrified; left: number } => {
    const hour = arriving(ammonia);
    return { hour, left: ammonia + ammoniaLoad - hour.ammoniaConsumed };
  };
  const atRest = ammoniaHeld
    ? consistentHour(Math.min(r.ammonia, ammoniaEdge), workedFrom, ({ left }) => left).hour
    : atEdge;
  const holds = { aob: ammoniaHeld, nob: atRest.nitriteConsumed >= atRest.nitriteProduced };
  const turnsOver = {
    aob: sum(KINDS.aob.map(throughput)) >= MIN_CLEARANCE_PPM_PER_HOUR,
    nob: sum(NITRIFIERS.map((kind) => throughput(kind) * (kind === 'nob' ? 1 : secondStep(kind, nc)))) >= MIN_CLEARANCE_PPM_PER_HOUR,
  };
  const aob = readColony(state, 'aob', quarters, { oxygen, inhibitors }, nc);
  const nob = readColony(state, 'nob', quarters, { oxygen, inhibitors }, nc);
  return {
    aob,
    nob,
    surface: colonisableSurface(state),
    colonisation: (aob.pct + nob.pct) / 2,
    underEdge,
    holds,
    turnsOver,
    cycled: underEdge && holds.aob && holds.nob && turnsOver.aob && turnsOver.nob,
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

/** A fish with today's meal in its gut, and `scavenged` of a body on top. */
const holding = ({ hour, eaten }: FishAhead, scavenged: Organics): Fish => ({
  ...hour.fish,
  gut: addOrganics(hour.fish.gut, eaten.food, scavenged),
});

/**
 * What an hour's digestion makes of what a fish `scavenged`, no faster than its
 * budget takes food up: what stays in its gut, and what it passes and excretes
 * once its reserve has kept its share.
 */
function digestScavenged(
  ahead: FishAhead,
  scavenged: Organics,
  config: LivestockConfig
): { gut: Organics; feces: Organics; excreted: Organics } {
  const { pace } = ahead.hour;
  const fish = holding(ahead, scavenged);
  const p = fishParams(fish);
  const meal = digest(fish.gut, pace.supply, config);
  const ceiling = appetite(fish, pace) * p.kappaX;
  const builds = energyYield(meal, p);
  const taken = meal.grams * builds > ceiling ? ceiling / builds : meal.grams;
  const digested = scaleOrganics(scavenged, fish.gut.grams > 0 ? taken / fish.gut.grams : 0);
  const kept = portion(FISH_COMPOSITION, digested.grams * reserveYield(digested, p));
  const feces = scaleOrganics(digested, p.kappaP);
  return {
    gut: addOrganics(scavenged, scaleOrganics(digested, -1)),
    feces,
    excreted: addOrganics(digested, scaleOrganics(feces, -1), scaleOrganics(kept, -1)),
  };
}

/**
 * Run the engine's own nitrogen chain forward to find the nitrite peak; null
 * where it is still climbing at the horizon, or never climbs.
 *
 * Waste inflow, the food standing, the fish and the meal in their guts, the
 * share the colonies graze, biofilm surface, temperature and the dissolved gases
 * are held at today's values, so this answers "if nothing else changes" —
 * feeding more, adding fish or a water change all move it. Evaporation and its
 * refill, the pools' rot and settling, what the fish eat of a body and pass of
 * it, the filter's clogging and the flow it leaves, and the KH the chain spends
 * and the bed and the scape move are not choices: they run every tick whatever
 * the keeper does, so the projection carries them.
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
  if (r.water <= 0) return null;
  const { oxygen } = ahead;

  const steadyInflow = addOrganics(...wasteInflow(ahead).sources.map((source) => source.inflow));
  const gills = ahead.gillAmmonia;
  const { met: meal } = ahead.rot.food;
  const grazed = mapPools((pool) => grazedShare(ahead, pool));

  const { environment, equipment } = state;
  const { capacity } = state.tank;
  let bed = equipment.substrate;
  let scape = equipment.hardscape.items;
  let reserve = bed.organicReserve;
  let water = r.water;
  let { waste, carrion } = r;
  let { filter } = equipment;
  const scavengers = r.carrion.grams > 0 ? ahead.fish : [];
  let guts = scavengers.map(() => NO_ORGANICS);
  let ammonia = r.ammonia;
  let { kh, gh } = r;
  let nitrite = r.nitrite;
  const colonies = Object.fromEntries(
    HABITATS.flatMap((habitat) => Object.values(COLONY_KEYS[habitat]).map((key) => [key, r[key]]))
  ) as Colonies;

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

    const running = { ...equipment, filter };
    const flow = calculateCirculation({ ...state, equipment: running });
    filter = { ...filter, debris: scaleOrganics(filter.debris, 1 - grazed.debris) };
    const tank = { ...state, resources: { ...r, water, flow }, equipment: { ...running, filter } };
    const quarters = colonyQuarters(tank, config);
    const digestion = guts.map((gut, i) => digestScavenged(scavengers[i], gut, config.livestock));
    const excreted = gills + ammoniaIn(addOrganics(...digestion.map((hour) => hour.excreted)));
    const seen = ammonia + excreted;
    kh += alkalinityMoved(excreted / MW_NH3, PROTONS_PER_N.mint);
    const ph = getPh({ co2: r.co2, kh, water });
    const meets = { ammonia: seen, nitrite, water, temperature: r.temperature, ph };
    const chain = nitrify(meets, colonies, quarters, oxygen, nc);

    const shares = (pool: OrganicPool, reached = oxygen): PoolShares =>
      poolShares(pool, { temperature: r.temperature, oxygen: reached }, tank, config.decomposition);
    waste = scaleOrganics(waste, 1 - grazed.waste);
    carrion = scaleOrganics(carrion, 1 - grazed.carrion);
    const share = peckedShare({ carrion, water }, config.livestock);
    const picks = serve(
      scavengers.map((fish, i) => ({ room: filling(gutRoom(holding(fish, digestion[i].gut), fish.hour.pace), carrion), share })),
      carrion
    );
    guts = digestion.map(({ gut }, i) => addOrganics(gut, picks[i]));
    carrion = addOrganics(carrion, scaleOrganics(addOrganics(...picks), -1));
    reserve = scaleOrganics(reserve, 1 - grazed.mulm);
    const food = decompose(meal, shares('food'));
    const wasteHour = decompose(waste, shares('waste'));
    const carrionHour = decompose(carrion, shares('carrion'));
    const mulmHour = decompose(reserve, shares('mulm'));
    const debrisHour = decompose(filter.debris, shares('debris', chain.oxygen.media));
    const { flushed, held } = filterFlush(tank, debrisHour);
    waste = addOrganics(
      waste,
      scaleOrganics(wasteHour.rotted, -1),
      scaleOrganics(wasteHour.settled, -1),
      scaleOrganics(wasteHour.trapped, -1),
      steadyInflow,
      ...digestion.map(({ feces }) => feces)
    );
    carrion = addOrganics(carrion, scaleOrganics(carrionHour.rotted, -1));
    filter = {
      ...filter,
      debris: addOrganics(filter.debris, wasteHour.trapped, food.trapped, scaleOrganics(debrisHour.rotted, -1)),
      septic: held,
    };
    reserve = addOrganics(reserve, wasteHour.settled, food.settled, ahead.bloomMulm, scaleOrganics(mulmHour.rotted, -1));

    const rotted = ammoniaIn(addOrganics(food.rotted, wasteHour.rotted, carrionHour.rotted, mulmHour.rotted, flushed));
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

  if (peakAt === 0 || peakAt === horizon) return null;
  return { hours: peakAt, ppm: peakPpm, feeders: ammoniaFeeders(state) };
}

function inDays(hours: number): string {
  if (hours < 48) return `in ${hours} h`;
  return `in ${Math.round(hours / 24)} d`;
}

function peakClause(projection: CycleProjection | null): string {
  if (!projection) return ` Nitrite does not peak within ${PROJECTION_HORIZON / 24} d: at this rate the colony is not catching up.`;
  const peak = ` The cycle alone peaks nitrite at ${projection.ppm.toFixed(2)} ppm ${inDays(projection.hours)}`;
  return projection.feeders.length > 0 ? `${peak}; the ${projection.feeders.join(' and ')} here will shift it.` : `${peak}.`;
}

/** The flora that take most of the ammonia, and so keep an AOB colony from ever amounting to a biofilter; null where none do. */
export function floraStarving({ rates, underEdge, turnsOver }: BacteriaReadout): 'plants' | 'algae' | null {
  const { plantAmmoniaUptake: plants, algaeAmmoniaUptake: algae } = rates;
  const untaken = rates.ammoniaOxidised + Math.max(0, rates.netAmmonia);
  if (!underEdge || turnsOver.aob || plants + algae <= untaken) return null;
  return plants >= algae ? 'plants' : 'algae';
}

/** What the two colonies mean together — the sentence the numbers add up to. `peak` is asked only where the sentence names it. */
export function bacteriaSummary(
  readout: BacteriaReadout,
  peak: () => CycleProjection | null
): string {
  const { aob, nob, rates, underEdge, holds, cycled } = readout;
  const occupied = `${Math.round(readout.colonisation)}\u00a0% of the biofilm this tank offers`;

  // Ahead of the growing-colony lines, which promise a colony that catches up:
  // one already on its surface has nowhere left to do it, and under a load big
  // enough to fill a biofilm nitrite is always climbing.
  //
  // No projection either, and for the same reason: a peak is where a growing
  // colony overtakes its load, so a colony with no growth left in it has none.
  if (aob.fullness >= SURFACE_BOUND_PCT && nob.fullness >= SURFACE_BOUND_PCT) {
    return 'Both colonies are as large as this tank’s surfaces will hold — until the tank offers more biofilm, more load has nowhere to go.';
  }

  if (cycled) {
    return `Cycled. Each colony holds its toxin below the level that harms, on ${occupied}.`;
  }

  const flora = floraStarving(readout);
  if (flora !== null) return `The ${flora} take the ammonia before a colony can grow on it.`;

  if (!holds.aob && rates.netAmmonia > 0) {
    return `Uncycled. Ammonia arrives faster than the young AOB colony can oxidise it, and climbs until the colony grows into it.${peakClause(peak())}`;
  }

  if (underEdge) {
    return `Neither toxin is at a level that harms, on colonies too small to hold a feeding — ${occupied}.`;
  }

  if (rates.netNitrite <= 0) {
    return `The biofilter is clearing nitrite at least as fast as it appears, on ${occupied}.`;
  }

  return `Nitrite rising at ${rates.netNitrite.toFixed(4)} ppm/h.${peakClause(peak())}`;
}
