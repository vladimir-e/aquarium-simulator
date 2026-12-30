/**
 * Nitrogen Cycle System - biological conversion of ammonia to nitrite to nitrate.
 * Runs in PASSIVE tier.
 *
 * Two stages, on the ammonia rot and the fish mint:
 * 1. Ammonia → Nitrite (AOB bacteria) - processes mass in mg
 * 2. Nitrite → Nitrate (NOB bacteria) - processes mass in mg
 *
 * Storage model: Nitrogen compounds stored as mass (mg).
 * Concentration (ppm) derived as mass/water where a reading needs one.
 *
 * Stoichiometry: N-mass is conserved across the chain (same number of
 * nitrogen atoms before and after). Compound mass grows with molecular
 * weight: NH3 (17.03) → NO2⁻ (46.01) → NO3⁻ (62.00). So 1 mg NH3
 * oxidised yields 2.702 mg NO2⁻, and 1 mg NO2⁻ oxidised yields 1.348 mg
 * NO3⁻. Equivalently, 0.823 mg of elemental N passes through each step.
 *
 * Both oxidations are aerobic, and pay for themselves in oxygen: 4.57 mg of
 * O2 per mg of nitrogen carried the whole way, three quarters of it spent on
 * the first step. The colonies are as oxygen-limited as they are
 * temperature-limited, NOB the more sensitive of the two, which is why a tank
 * short of oxygen stands nitrite while its ammonia still falls.
 *
 * Each guild is two populations of one model: on the tank's own surfaces, which
 * stand in its water, and on the filter media, which live on what the flow
 * through them brings.
 */

import type { Effect, EffectTier } from '../core/effects.js';
import type { Resources, SimulationState } from '../state.js';
import type { System } from './types.js';
import type { TunableConfig } from '../config/index.js';
import {
  AIR_SATURATED_O2,
  NITRIFIER_THERMAL,
  type NitrogenCycleConfig,
  nitrogenCycleDefaults,
} from '../config/nitrogen-cycle.js';
import {
  hourlyDraw,
  KELVIN,
  levelInside,
  monodFactor,
  stockLeft,
  thermalPace,
  type ThermalPace,
} from '../core/kinetics.js';
import { sum } from '../core/sum.js';
import {
  alkalinityMoved,
  MW_NH3,
  NH3_TO_NO2_MASS_RATIO,
  NO2_TO_NO3_MASS_RATIO,
  NO3_TO_NH3_MASS_RATIO,
  O2_PER_NH3_OXIDIZED,
  O2_PER_NO2_OXIDIZED,
  PROTONS_PER_N,
} from '../core/chemistry.js';
import type { Organics } from '../core/organics.js';
import {
  COLONY_KEYS,
  getPpm,
  GUILDS,
  HABITATS,
  mapGuilds,
  mapHabitats,
  type Colonies,
  type ColonyKey,
  type Guild,
  type Habitat,
  type ScalarResourceKey,
} from '../resources/index.js';
import { getFilterFlow, getFilterSurface } from '../equipment/filter.js';
import { getPh } from '../core/carbonate.js';

/**
 * Fraction of total ammonia (TAN = NH3 + NH4⁺) that exists as unionized
 * NH3 at the given pH and temperature. The unionized form is what
 * actually crosses gills and poisons fish; NH4⁺ is one to two orders
 * of magnitude less toxic.
 *
 * Emerson et al. (1975): pKa = 0.09018 + 2729.92 / T_K.
 *   f_NH3 = 1 / (1 + 10^(pKa - pH))
 *
 * Physics constant, not tunable — this is chemistry. Reference values
 * at 25 °C: pH 6.5 → 0.18 %; pH 7.0 → 0.56 %; pH 7.5 → 1.77 %;
 * pH 8.0 → 5.37 %; pH 8.5 → 15.3 %. A tank running at pH 6.5 carries
 * ~30× less toxic NH3 than the same TAN at pH 8.0.
 */
export function unionizedAmmoniaFraction(ph: number, temperatureC: number): number {
  const tempK = temperatureC + KELVIN;
  const pKa = 0.09018 + 2729.92 / tempK;
  return 1 / (1 + Math.pow(10, pKa - ph));
}

/** Unionized NH₃ in the water right now, ppm — the share of total ammonia that poisons. */
export function freeAmmoniaPpm(
  resources: Pick<Resources, 'ammonia' | 'water' | 'temperature' | 'co2' | 'kh'>
): number {
  return (
    getPpm(resources.ammonia, resources.water) *
    unionizedAmmoniaFraction(getPh(resources), resources.temperature)
  );
}

/**
 * The paces nitrifiers live at in water this warm: `supply`, what they oxidise
 * and grow at, on their thermal curve, and `tau`, what they die at, on its rise
 * alone. Past the warm edge growth falls away while death climbs, so a colony
 * shrinks; the utilization it rests at rises as the two part.
 */
export const nitrifierPace = (temperature: number): ThermalPace => thermalPace(temperature, NITRIFIER_THERMAL);

/**
 * How fast a nitrifier colony works at this oxygen level, against the
 * saturating water its rates are quoted in.
 *
 * Scales oxidation and growth alike — a colony cannot divide on a reaction it
 * cannot run. What it does to death is `colonyRates`' to say.
 */
export function nitrifierOxygenFactor(
  guild: Guild,
  oxygen: number,
  config: NitrogenCycleConfig = nitrogenCycleDefaults
): number {
  return monodFactor(
    oxygen,
    guild === 'aob' ? config.aobOxygenHalfSaturation : config.nobOxygenHalfSaturation
  );
}

/**
 * How much more compound mass a NOB cell puts through than an AOB one.
 *
 * N-mass is conserved across the chain, but compound mass is not — AOB consume
 * NH3 and produce NO2 at `NH3_TO_NO2_MASS_RATIO` ≈ 2.702. On one shared
 * per-bacterium rate NOB could clear only 1 / 2.702 ≈ 37 % of the NO2 mass AOB
 * produce, and nitrite would run away. Scaling by that ratio is what puts the
 * two steps in per-atom N balance at population parity.
 *
 * Both rates are Monod maxima, though, and `bacteriaProcessingRate` is divided
 * back up by *AOB's* factor in air-saturated water. The mass ratio alone would
 * hand NOB that correction on top of their own and leave them 8.4 % under the
 * parity it exists to hold, so the ratio is re-quoted through each guild's own
 * factor: the balance sits in the water both figures were measured in, and
 * below it the K gap opens and nitrite stands. Read off the config rather than
 * frozen at the defaults, so the balance survives a tuned half-saturation
 * constant — and so neutralising both of them reproduces an engine with no
 * oxygen term at all.
 *
 * Biologically legitimate: real NOB (Nitrobacter / Nitrospira) are faster per
 * cell than AOB (Nitrosomonas / Nitrosospira).
 */
export function nobProcessingRateMultiplier(
  config: NitrogenCycleConfig = nitrogenCycleDefaults
): number {
  return (
    (NH3_TO_NO2_MASS_RATIO * nitrifierOxygenFactor('aob', AIR_SATURATED_O2, config)) /
    nitrifierOxygenFactor('nob', AIR_SATURATED_O2, config)
  );
}

/**
 * Calculate maximum bacteria population based on surface area.
 */
export function calculateMaxBacteria(
  surface: number,
  config: NitrogenCycleConfig = nitrogenCycleDefaults
): number {
  return surface * config.bacteriaPerCm2;
}

/**
 * Nitrifiers settling into the tank each tick, out of the water and the air
 * above it — a trickle that never stops, so a guild is always present and
 * grows the moment it has something to oxidise.
 *
 * Per litre of standing water rather than per cm² of surface, which is also the
 * only form that holds the cycling clock volume-independent: glass area grows
 * with the square of a tank's linear size and filter media is a flat cm² per
 * filter type, so a seed quoted per cm² would hand a nano nearly twice the head
 * start per litre a stock tank gets.
 */
export function calculateSeeding(
  water: number,
  config: NitrogenCycleConfig = nitrogenCycleDefaults
): number {
  return Math.max(0, water) * config.seedingRate;
}

/** The room one habitat gives its nitrifiers, and the water it gives them. */
export interface Quarters {
  /** Bacteria units each guild can hold on its surface. */
  ceiling: number;
  /** L/h of the tank's water running past it. */
  flow: number;
}

/** The tank's own surfaces stand in its water; the media meet what the filter runs through them. */
export function colonyQuarters(
  { resources, equipment, tank }: Pick<SimulationState, 'resources' | 'equipment' | 'tank'>,
  config: NitrogenCycleConfig = nitrogenCycleDefaults
): Record<Habitat, Quarters> {
  const { filter } = equipment;
  return {
    surface: { ceiling: calculateMaxBacteria(resources.surface, config), flow: Infinity },
    media: {
      ceiling: calculateMaxBacteria(getFilterSurface(filter.type), config),
      flow: filter.enabled ? getFilterFlow(filter.type, tank.capacity) : 0,
    },
  };
}

/** What a colony lives and dies at per cell per tick. */
export interface ColonyRates {
  growthRate: number;
  deathRate: number;
  /** What it would die at with no oxygen at all. */
  anoxicDeathRate: number;
}

/**
 * A colony's two flows for one tick.
 *
 * Gain is the settling trickle plus growth scaled by `utilization` — the share
 * of its processing capacity the colony actually used this tick — both tapering
 * to nothing as it fills its surface.
 *
 * Utilization is dimensionless (consumed / capacity), so per-capita growth reads
 * how hard the colony is working rather than how big it or the tank is.
 *
 * Decay is unconditional. Bacteria do not starve to death the moment a meal
 * ends — they fade over weeks, which is why a tank survives a holiday. Cells
 * the surface has no room for lie buried under the rest, out of oxygen's reach.
 */
export function calculateColonyFlows(
  population: number,
  utilization: number,
  { growthRate, deathRate, anoxicDeathRate }: ColonyRates,
  maxPopulation: number,
  settling: number
): { growth: number; death: number } {
  const buried = Math.max(0, population - maxPopulation);
  const room = maxPopulation > 0 ? Math.max(0, 1 - population / maxPopulation) : 0;
  return {
    growth: (settling + population * growthRate * utilization) * room,
    death: (population - buried) * deathRate + buried * anoxicDeathRate,
  };
}

/**
 * mg of NH₃ minted from organic nitrogen — at the gills, or out of a rotting
 * pool — as effects, with the KH its proton returns.
 */
export function mintAmmonia(ammonia: number, tier: EffectTier, source: string): Effect[] {
  return [
    { tier, resource: 'ammonia', delta: ammonia, source },
    { tier, resource: 'kh', delta: alkalinityMoved(ammonia / MW_NH3, PROTONS_PER_N.mint), source },
  ];
}

/** mg of NH₃ the nitrogen in these organics mints. */
export function ammoniaIn(organics: Organics): number {
  return organics.nutrients.nitrate * NO3_TO_NH3_MASS_RATIO;
}

/**
 * The most substrate, in mg, a colony can put through in one tick — population ×
 * the throughput of a bacterium × how fast this temperature and this oxygen let
 * it work. NOB's is scaled by `nobProcessingRateMultiplier`, which keeps the two
 * stages in stoichiometric balance at population parity in air-saturated water.
 * What a colony actually oxidises is a Monod share of this, set by how much
 * substrate the water holds.
 *
 * A property of the cells and the water they sit in, not of the tank's size:
 * the same colony clears the same mass in 10 L as in 1000 L, which is what
 * makes a ppm reading fall with volume the way it does in a real tank.
 */
export function colonyCapacity(
  guild: Guild,
  population: number,
  temperature: number,
  oxygen: number,
  config: NitrogenCycleConfig = nitrogenCycleDefaults
): number {
  return (
    population *
    config.bacteriaProcessingRate *
    (guild === 'aob' ? 1 : nobProcessingRateMultiplier(config)) *
    nitrifierPace(temperature).supply *
    nitrifierOxygenFactor(guild, oxygen, config)
  );
}

/**
 * Total ammonia, ppm, at which AOB run at half rate in water this acid and this
 * warm. They take up the unionized form, so the less of the ammonia stands as
 * NH₃ the more of it has to stand to feed them as well.
 */
export function aobTotalAmmoniaHalfSaturation(
  ph: number,
  temperature: number,
  config: NitrogenCycleConfig = nitrogenCycleDefaults
): number {
  return config.aobAmmoniaHalfSaturation / unionizedAmmoniaFraction(ph, temperature);
}

const O2_PER_OXIDIZED: Record<Guild, number> = { aob: O2_PER_NH3_OXIDIZED, nob: O2_PER_NO2_OXIDIZED };

/**
 * The oxygen, mg/L, a habitat's colony breathes: the tank's, less what the
 * colony takes out of the water running past it when both guilds work flat out.
 */
export function oxygenInside(
  colony: Record<Guild, number>,
  flow: number,
  temperature: number,
  oxygen: number,
  config: NitrogenCycleConfig = nitrogenCycleDefaults
): number {
  const saturated = mapGuilds(
    (guild) =>
      (colonyCapacity(guild, colony[guild], temperature, AIR_SATURATED_O2, config) * O2_PER_OXIDIZED[guild]) /
      nitrifierOxygenFactor(guild, AIR_SATURATED_O2, config)
  );
  return levelInside(oxygen, flow, (inside) =>
    sum(GUILDS.map((guild) => saturated[guild] * nitrifierOxygenFactor(guild, inside, config)))
  );
}

/**
 * mg one guild's colonies draw from a stock over one tick, each a Monod share
 * of its capacity at the concentration the tick leaves where it sits, so
 * together they never take more than the water holds.
 */
function oxidise(
  stock: number,
  water: number,
  halfSaturation: number,
  capacity: Record<Habitat, number>,
  quarters: Record<Habitat, Quarters>
): Record<Habitat, number> {
  if (water <= 0) return mapHabitats(() => 0);
  const drawn = (left: number): Record<Habitat, number> =>
    mapHabitats((habitat) => {
      const draw = (ppm: number): number => capacity[habitat] * monodFactor(ppm, halfSaturation);
      return draw(levelInside(left / water, quarters[habitat].flow, draw));
    });
  return drawn(stockLeft(stock, (left) => sum(Object.values(drawn(left)))));
}

export interface NitrifierWater {
  /** mg */
  ammonia: number;
  /** mg */
  nitrite: number;
  /** L */
  water: number;
  temperature: number;
  ph: number;
}

export interface Nitrified {
  /** mg NH₃ */
  ammoniaConsumed: number;
  /** mg NO₂⁻ */
  nitriteProduced: number;
  /** mg NO₂⁻ */
  nitriteConsumed: number;
  /** mg NO₃⁻ */
  nitrateProduced: number;
  /** mg of O₂ each guild spent. */
  oxygenConsumed: Record<Guild, number>;
  /** mg of KH, as CaCO₃ */
  alkalinityMoved: number;
  /** mg/L of O₂ where each colony sits. */
  oxygen: Record<Habitat, number>;
  /** mg each colony could have put through on the oxygen it had. */
  capacity: Record<Guild, Record<Habitat, number>>;
  /** Share of that capacity each colony used. */
  utilization: Record<Guild, Record<Habitat, number>>;
}

/**
 * The hour's two oxidations on water the hour leaves at `oxygen` mg/L: AOB on
 * the ammonia there is, NOB on the nitrite there is and what AOB make of it.
 *
 * Capacity is a Monod maximum on substrate as well as on oxygen, so a mature
 * colony holds a trace rather than none, and a pulse stands until the colony
 * has worked it down. AOB take free NH₃, but the ammonium around it refills it
 * as fast as it is drawn, so they draw on the whole pool. Nothing is oxidised
 * in a tank with no water.
 */
export function nitrify(
  { ammonia, nitrite, water, temperature, ph }: NitrifierWater,
  colonies: Colonies,
  quarters: Record<Habitat, Quarters>,
  oxygen: number,
  config: NitrogenCycleConfig = nitrogenCycleDefaults
): Nitrified {
  const breathed = mapHabitats((habitat) =>
    oxygenInside(
      mapGuilds((guild) => colonies[COLONY_KEYS[habitat][guild]]),
      quarters[habitat].flow,
      temperature,
      oxygen,
      config
    )
  );
  const capacity = mapGuilds((guild) =>
    mapHabitats((habitat) =>
      colonyCapacity(guild, colonies[COLONY_KEYS[habitat][guild]], temperature, breathed[habitat], config)
    )
  );
  const halfSaturation = {
    aob: aobTotalAmmoniaHalfSaturation(ph, temperature, config),
    nob: config.nobNitriteHalfSaturation,
  };
  const run = (guild: Guild, stock: number): Record<Habitat, number> =>
    oxidise(stock, water, halfSaturation[guild], capacity[guild], quarters);

  const aob = run('aob', ammonia);
  const ammoniaConsumed = aob.surface + aob.media;
  const nitriteProduced = ammoniaConsumed * NH3_TO_NO2_MASS_RATIO;
  const nob = run('nob', nitrite + nitriteProduced);
  const nitriteConsumed = nob.surface + nob.media;
  const drawn = { aob, nob };

  return {
    ammoniaConsumed,
    nitriteProduced,
    nitriteConsumed,
    nitrateProduced: nitriteConsumed * NO2_TO_NO3_MASS_RATIO,
    oxygenConsumed: {
      aob: ammoniaConsumed * O2_PER_NH3_OXIDIZED,
      nob: nitriteConsumed * O2_PER_NO2_OXIDIZED,
    },
    alkalinityMoved: alkalinityMoved(ammoniaConsumed / MW_NH3, PROTONS_PER_N.nitrify),
    oxygen: breathed,
    capacity,
    utilization: mapGuilds((guild) =>
      mapHabitats((habitat) => (capacity[guild][habitat] > 0 ? drawn[guild][habitat] / capacity[guild][habitat] : 0))
    ),
  };
}

// ============================================================================
// System Implementation
// ============================================================================

/**
 * A colony's per-cell rates at this temperature and oxygen. Death slides from
 * maintenance decay to its anoxic pace as the oxygen goes, the two-process form
 * activated-sludge models give decay.
 */
export function colonyRates(
  guild: Guild,
  temperature: number,
  oxygen: number,
  config: NitrogenCycleConfig = nitrogenCycleDefaults
): ColonyRates {
  const { tau, supply } = nitrifierPace(temperature);
  const breathing = monodFactor(oxygen, config.survivalOxygenHalfSaturation);
  return {
    growthRate:
      (guild === 'aob' ? config.aobGrowthRate : config.nobGrowthRate) *
      supply *
      nitrifierOxygenFactor(guild, oxygen, config),
    deathRate: (config.bacteriaDeathRate * breathing + config.anoxicDeathRate * (1 - breathing)) * tau,
    anoxicDeathRate: config.anoxicDeathRate * tau,
  };
}

/**
 * The most a colony holds in water this warm and this airy however much it is
 * fed: where its growth at full utilization meets its death, and none where
 * death outruns it.
 */
export function sustainedColony(
  guild: Guild,
  temperature: number,
  oxygen: number,
  maxPopulation: number,
  config: NitrogenCycleConfig = nitrogenCycleDefaults
): number {
  const { growthRate, deathRate } = colonyRates(guild, temperature, oxygen, config);
  return growthRate > deathRate ? maxPopulation * (1 - deathRate / growthRate) : 0;
}

/**
 * The population a colony settles at on a steady supply of its substrate, mg a
 * tick: where the logistic growth that supply's utilization drives meets its
 * death, or all the water sustains where the supply is more than that colony
 * can use. The settling trickle is left out — it is orders of magnitude under
 * either flow at any colony that is doing work.
 *
 * The supply sets the colony and the pH what it holds: the ammonia climbs until
 * its free share feeds this population, in acid water as in alkaline. Oxygen
 * and the supply pace scale growth and throughput alike, so they cancel out of
 * the balance and move it by the death rate alone.
 */
export function restingColony(
  guild: Guild,
  supply: number,
  temperature: number,
  oxygen: number,
  maxPopulation: number,
  config: NitrogenCycleConfig = nitrogenCycleDefaults
): number {
  if (supply <= 0 || maxPopulation <= 0) return 0;
  const capacityPerCell = colonyCapacity(guild, 1, temperature, oxygen, config);
  const { growthRate, deathRate } = colonyRates(guild, temperature, oxygen, config);
  const unbounded = (supply * growthRate) / (capacityPerCell * deathRate);
  return Math.min(
    unbounded / (1 + unbounded / maxPopulation),
    sustainedColony(guild, temperature, oxygen, maxPopulation, config)
  );
}

/** Each habitat's share of the cells settling out of the water: by its surface, and by how much of the water reaches it in the hour. */
function settlingShares(quarters: Record<Habitat, Quarters>, water: number): Record<Habitat, number> {
  const met = mapHabitats((habitat) =>
    water > 0 ? quarters[habitat].ceiling * hourlyDraw(quarters[habitat].flow / water) : 0
  );
  const total = sum(Object.values(met));
  return mapHabitats((habitat) => (total > 0 ? met[habitat] / total : 0));
}

/** What every colony gains and loses over an hour that nitrified this much. */
export function colonyHour(
  { oxygen, utilization }: Pick<Nitrified, 'oxygen' | 'utilization'>,
  colonies: Colonies,
  quarters: Record<Habitat, Quarters>,
  { water, temperature }: Pick<NitrifierWater, 'water' | 'temperature'>,
  config: NitrogenCycleConfig = nitrogenCycleDefaults
): { key: ColonyKey; growth: number; death: number }[] {
  const seeding = calculateSeeding(water, config);
  const shares = settlingShares(quarters, water);
  return HABITATS.flatMap((habitat) =>
    GUILDS.map((guild) => {
      const key = COLONY_KEYS[habitat][guild];
      const flows = calculateColonyFlows(
        colonies[key],
        utilization[guild][habitat],
        colonyRates(guild, temperature, oxygen[habitat], config),
        quarters[habitat].ceiling,
        seeding * shares[habitat]
      );
      return { key, ...flows };
    })
  );
}

const nitrifierWater = (resources: Resources): NitrifierWater => ({
  ammonia: resources.ammonia,
  nitrite: resources.nitrite,
  water: resources.water,
  temperature: resources.temperature,
  ph: getPh(resources),
});

export const nitrogenCycleSystem = {
  id: 'nitrogen-cycle',
  tier: 'passive',

  oxygenDraw(state: SimulationState, oxygen: number, config: TunableConfig): number {
    const { resources } = state;
    const quarters = colonyQuarters(state, config.nitrogenCycle);
    const { oxygenConsumed } = nitrify(nitrifierWater(resources), resources, quarters, oxygen, config.nitrogenCycle);
    return getPpm(oxygenConsumed.aob + oxygenConsumed.nob, resources.water);
  },

  update(state: SimulationState, config: TunableConfig, oxygen: number): Effect[] {
    const { resources } = state;
    const quarters = colonyQuarters(state, config.nitrogenCycle);
    const water = nitrifierWater(resources);
    const hour = nitrify(water, resources, quarters, oxygen, config.nitrogenCycle);
    const effects: Effect[] = [];
    const push = (source: string, resource: ScalarResourceKey, delta: number): void => {
      if (delta !== 0) effects.push({ tier: 'passive', resource, delta, source });
    };

    push('nitrogen-cycle-aob', 'ammonia', -hour.ammoniaConsumed);
    push('nitrogen-cycle-aob', 'nitrite', hour.nitriteProduced);
    push('nitrogen-cycle-aob', 'oxygen', -getPpm(hour.oxygenConsumed.aob, resources.water));
    push('nitrogen-cycle-aob', 'kh', hour.alkalinityMoved);
    push('nitrogen-cycle-nob', 'nitrite', -hour.nitriteConsumed);
    push('nitrogen-cycle-nob', 'nitrate', hour.nitrateProduced);
    push('nitrogen-cycle-nob', 'oxygen', -getPpm(hour.oxygenConsumed.nob, resources.water));

    for (const { key, growth, death } of colonyHour(hour, resources, quarters, water, config.nitrogenCycle)) {
      push('nitrogen-cycle-growth', key, growth);
      push('nitrogen-cycle-death', key, -death);
    }
    return effects;
  },
} satisfies System;
