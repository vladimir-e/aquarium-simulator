/**
 * Nitrogen Cycle System - biological conversion of ammonia to nitrite to nitrate.
 * Runs in PASSIVE tier.
 *
 * Two stages, on the ammonia rot and the fish mint:
 * 1. Ammonia → Nitrite (AOB bacteria) - processes mass in mg
 * 2. Nitrite → Nitrate (NOB bacteria) - processes mass in mg
 *
 * The ammonia oxidisers are comammox, so they run the second stage on their own
 * cells as well, on their own nitrite curve: most of what they make they finish
 * themselves and never hand over, and what escapes is what their curve leaves.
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
 * the first step. The cells breathe a little more to stay alive, fed or not.
 * The colonies are as oxygen-limited as they are temperature-limited, NOB the
 * more sensitive of the two, which is why a tank short of oxygen stands nitrite
 * while its ammonia still falls. Free NH₃ holds NOB back as well, which is why
 * an overdosed cycle sticks on nitrite, and nitrous acid holds back both, NOB first.
 *
 * Each guild is three populations of one model — on the open surfaces, in the
 * bed and on the filter media — each living on what the tank's water delivers
 * to it: across a boundary layer, through the porewater, or on the filter's
 * flow.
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
  monodUptake,
  stockLeft,
  thermalPace,
  type ThermalPace,
} from '../core/kinetics.js';
import { sum } from '../core/sum.js';
import {
  alkalinityMoved,
  MW_HNO2,
  MW_NH3,
  MW_NO2,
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
import { CM3_PER_LITER, filmVelocity } from '../core/film.js';
import { calculateFloorArea } from '../core/geometry.js';
import { getFilterFlow, getFilterSurface } from '../equipment/filter.js';
import { getSubstrateSurface } from '../equipment/substrate.js';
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

/**
 * Share of nitrite standing as nitrous acid, HNO₂, at this pH and temperature:
 * tenfold more for each unit the pH falls, 0.05 % at pH 6.5 and 0.7 % at 5.5.
 *
 * Anthonisen et al. (1976): Ka = exp(−2300 / T_K), a pKa of 3.35 at 25 °C.
 */
export function nitrousAcidFraction(ph: number, temperatureC: number): number {
  const pKa = 2300 / (temperatureC + KELVIN) / Math.LN10;
  return 1 / (1 + Math.pow(10, ph - pKa));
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
 * How steeply a guild loses its pace below its half-pace pH: a tenth of it left
 * a unit under, which is how fast the measured growth of both aquarium comammox
 * enrichments falls away between pH 7 and 6.
 */
const ACID_SLOPE = 2;

/**
 * Share of its pace a guild keeps in water this acid — what the acid does to the
 * cells, apart from what it does to their substrate and to the nitrous acid
 * around them. A one-sided limb: neither guild loses anything at the alkaline
 * end of what a tank reaches.
 */
export function nitrifierAcidFactor(
  guild: Guild,
  ph: number,
  config: NitrogenCycleConfig = nitrogenCycleDefaults
): number {
  const halfPh = guild === 'aob' ? config.aobAcidHalfPh : config.nobAcidHalfPh;
  return 1 / (1 + Math.pow(10, ACID_SLOPE * (halfPh - ph)));
}

/** What slows a colony that has food and air, where it sits. */
export interface Inhibitors {
  /** Free NH₃, ppm. */
  freeAmmonia: number;
  /** HNO₂, ppm. */
  nitrousAcid: number;
  /** The pH the cells answer to; `Infinity` is water no acid reaches. */
  ph: number;
}

const UNINHIBITED: Inhibitors = { freeAmmonia: 0, nitrousAcid: 0, ph: Infinity };

/**
 * Share of its pace a guild keeps beside these. The two toxins work
 * non-competitively, lowering the maximum and leaving the half-saturation where
 * it was: free NH₃ on NOB alone, nitrous acid on both, NOB at far less of it.
 * The acid works on the cells themselves and so on both.
 */
export function nitrifierInhibition(
  guild: Guild,
  { freeAmmonia, nitrousAcid, ph }: Inhibitors,
  config: NitrogenCycleConfig = nitrogenCycleDefaults
): number {
  const kept = (level: number, halving: number): number => 1 / (1 + level / halving);
  const acid = nitrifierAcidFactor(guild, ph, config);
  return guild === 'aob'
    ? acid * kept(nitrousAcid, config.aobNitrousAcidInhibition)
    : acid * kept(freeAmmonia, config.nobAmmoniaInhibition) * kept(nitrousAcid, config.nobNitrousAcidInhibition);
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
 * hand NOB that correction on top of their own and leave them 11 % under the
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
 * Nitrifiers reaching the tank each tick, in the water and from the air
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
  /** cm² */
  surface: number;
  /** Bacteria units each guild can hold on its surface. */
  ceiling: number;
  /** L/h of the tank's water it trades with. */
  flow: number;
}

/** The open surfaces are fed across their boundary layer, the bed through its porewater, the media by the filter's flow. */
export function colonyQuarters(
  { resources, equipment, tank }: Pick<SimulationState, 'resources' | 'equipment' | 'tank'>,
  config: NitrogenCycleConfig = nitrogenCycleDefaults
): Record<Habitat, Quarters> {
  const { filter, substrate } = equipment;
  const { capacity } = tank;
  const turnover = resources.flow / capacity;
  const grains = getSubstrateSurface(substrate.type, capacity);
  const media = getFilterSurface(filter.type);
  return {
    surface: {
      surface: resources.surface,
      ceiling: calculateMaxBacteria(resources.surface, config),
      flow: (filmVelocity(turnover, config) * resources.surface) / CM3_PER_LITER,
    },
    bed: {
      surface: grains,
      ceiling: calculateMaxBacteria(grains, config),
      flow: substrate.type === 'none' ? 0 : (config.porewaterExchange * calculateFloorArea(capacity)) / CM3_PER_LITER,
    },
    media: {
      surface: media,
      ceiling: calculateMaxBacteria(media, config),
      flow: filter.enabled ? getFilterFlow(filter.type, capacity) : 0,
    },
  };
}

/**
 * The part of a colony the water reaches: what its surface has room for. Cells
 * past that lie buried under the rest, where they neither work nor breathe.
 */
const accessibleCells = (population: number, ceiling: number): number => Math.min(population, ceiling);

/**
 * How hard the water shears a habitat's cells loose, 0 to 1: by what each cm²
 * of surface is delivered, half at what a brisk current brings to glass. On the
 * open surfaces that is the film's transfer velocity, which diffusion holds
 * above zero, so glass in still water goes on shedding a little.
 */
export function shear({ surface, flow }: Quarters, config: NitrogenCycleConfig = nitrogenCycleDefaults): number {
  if (surface <= 0) return 0;
  const velocity = (flow * CM3_PER_LITER) / surface;
  return monodFactor(velocity, filmVelocity(config.briskTurnover, config));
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
 * Growth is scaled by `utilization` — the share of its processing capacity the
 * colony actually used this tick — and tapers to nothing as it fills its surface.
 *
 * Utilization is dimensionless (consumed / capacity), so per-capita growth reads
 * how hard the colony is working rather than how big it or the tank is.
 *
 * Decay is unconditional. Bacteria do not starve to death the moment a meal
 * ends — they fade over days, halving in under a week at 25 °C. Buried cells die
 * at the anoxic pace.
 */
export function calculateColonyFlows(
  population: number,
  utilization: number,
  { growthRate, deathRate, anoxicDeathRate }: ColonyRates,
  maxPopulation: number
): { growth: number; death: number } {
  const accessible = accessibleCells(population, maxPopulation);
  const room = maxPopulation > 0 ? 1 - accessible / maxPopulation : 0;
  return {
    growth: accessible * growthRate * utilization * room,
    death: accessible * deathRate + (population - accessible) * anoxicDeathRate,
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
  return colonyMaximum(guild, population, temperature, config) * nitrifierOxygenFactor(guild, oxygen, config);
}

/** Share of its aerobic pace a colony's upkeep runs at on this oxygen, mg/L; the rest of it dies at the anoxic pace. */
const survivalOxygenFactor = (oxygen: number, config: NitrogenCycleConfig): number =>
  monodFactor(oxygen, config.survivalOxygenHalfSaturation);

/**
 * mg of O₂ an hour a colony breathes to stay alive, at no shortage of it: the
 * cells its maintenance decay costs it, burned.
 */
function colonyUpkeep(population: number, temperature: number, config: NitrogenCycleConfig): number {
  return population * config.bacteriaDeathRate * nitrifierPace(temperature).tau * config.bacteriaOxygenDemand;
}

/** `colonyCapacity` at no shortage of oxygen. */
function colonyMaximum(guild: Guild, population: number, temperature: number, config: NitrogenCycleConfig): number {
  return (
    population *
    config.bacteriaProcessingRate *
    (guild === 'aob' ? 1 : nobProcessingRateMultiplier(config)) *
    nitrifierPace(temperature).supply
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

/** ppm of what each guild oxidises: total ammonia, and nitrite. */
type Substrates = Record<Guild, number>;

const substrateHalfSaturation = (
  { temperature, ph }: Pick<NitrifierWater, 'temperature' | 'ph'>,
  config: NitrogenCycleConfig
): Substrates => ({
  aob: aobTotalAmmoniaHalfSaturation(ph, temperature, config),
  nob: config.nobNitriteHalfSaturation,
});

/** What one habitat's colony is good for at no shortage of oxygen, mg an hour. */
interface Vigour {
  /** What each guild could oxidise. */
  maximum: Record<Guild, number>;
  /** O₂ each guild breathes to stay alive. */
  upkeep: Record<Guild, number>;
}

/** What one habitat's colony does in an hour. */
interface HabitatHour {
  /** mg/L of O₂ inside. */
  oxygen: number;
  inhibitors: Inhibitors;
  /** mg each guild could put through on that oxygen, beside those inhibitors. */
  capacity: Record<Guild, number>;
  /** mg each guild oxidises of what it starts on: ammonia, and nitrite. */
  drawn: Record<Guild, number>;
  /** mg of NO₂⁻ the ammonia oxidisers carry on to nitrate themselves. */
  carried: number;
  /** mg of O₂ each guild breathes, its upkeep and its oxidation together. */
  breathed: Record<Guild, number>;
}

/** mg of NO₂⁻ a habitat's hour clears, both the cells that finish their own and the ones that live on it. */
const nitriteCleared = ({ drawn, carried }: HabitatHour): number => drawn.nob + carried;

const IDLE: Record<Guild, number> = { aob: 0, nob: 0 };

/**
 * A habitat's hour in a tank standing at these levels. Oxygen, ammonia and
 * nitrite each settle inside where the flow pays what the colony takes, and NOB
 * meet the nitrite AOB make beside them before it washes out. The colony's
 * upkeep draws on the oxygen whatever it is fed, so the level inside runs down
 * to none with the flow, and a habitat no water reaches is the end of that.
 *
 * `freeShare` is how much of the total ammonia stands as NH₃. `nitrousAcid` is
 * the level the hour opened on: read off the nitrite NOB leave, it would have
 * them clear more the less there was, and the hour could end on two levels.
 */
function habitatHour(
  { maximum, upkeep }: Vigour,
  flow: number,
  tank: Substrates,
  oxygen: number,
  halfSaturation: Substrates,
  freeShare: number,
  nitrousAcid: number,
  ph: number,
  config: NitrogenCycleConfig
): HabitatHour {
  if (flow <= 0)
    return { oxygen: 0, inhibitors: { freeAmmonia: 0, nitrousAcid, ph }, capacity: IDLE, drawn: IDLE, carried: 0, breathed: IDLE };
  const breathing = (inside: number): HabitatHour => {
    const capacityBeside = (guild: Guild, inhibitors: Inhibitors): number =>
      maximum[guild] * nitrifierOxygenFactor(guild, inside, config) * nitrifierInhibition(guild, inhibitors, config);
    const aobCapacity = capacityBeside('aob', { freeAmmonia: 0, nitrousAcid, ph });
    const aob = flow * monodUptake(tank.aob, aobCapacity / flow, halfSaturation.aob);
    const inhibitors = { freeAmmonia: (tank.aob - aob / flow) * freeShare, nitrousAcid, ph };
    const capacity = { aob: aobCapacity, nob: capacityBeside('nob', inhibitors) };
    // The ammonia oxidisers' own second step, on the same cells and so at the
    // same pace, in the nitrite mass their first step is quoted in.
    const finishing = (aobCapacity * NH3_TO_NO2_MASS_RATIO * config.aobNitriteShare) / flow;
    const nitrite = tank.nob + (aob * NH3_TO_NO2_MASS_RATIO) / flow;
    const paces: [number, number][] = [
      [capacity.nob / flow, halfSaturation.nob],
      [finishing, config.aobNitriteHalfSaturation],
    ];
    const standing = stockLeft(nitrite, (left) => sum(paces.map(([pace, half]) => pace * monodFactor(left, half))));
    const [nob, carried] = paces.map(([pace, half]) => flow * pace * monodFactor(standing, half)) as [number, number];
    const alive = survivalOxygenFactor(inside, config);
    const breathed = {
      aob: aob * O2_PER_NH3_OXIDIZED + carried * O2_PER_NO2_OXIDIZED + upkeep.aob * alive,
      nob: nob * O2_PER_NO2_OXIDIZED + upkeep.nob * alive,
    };
    return { oxygen: inside, inhibitors, capacity, drawn: { aob, nob }, carried, breathed };
  };
  return breathing(
    levelInside(oxygen, flow, (inside) => {
      const { aob, nob } = breathing(inside).breathed;
      return aob + nob;
    })
  );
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

/** The part of the nitrite standing as nitrous acid, ppm of HNO₂. */
export function nitrousAcidPpm({ nitrite, water, temperature, ph }: Omit<NitrifierWater, 'ammonia'>): number {
  return getPpm(nitrite, water) * (MW_HNO2 / MW_NO2) * nitrousAcidFraction(ph, temperature);
}

export interface Nitrified {
  /** mg NH₃ */
  ammoniaConsumed: number;
  /** mg NO₂⁻ */
  nitriteProduced: number;
  /** mg NO₂⁻, what both the ammonia oxidisers and the nitrite oxidisers took */
  nitriteConsumed: number;
  /** mg NO₂⁻ the ammonia oxidisers carried on themselves, where they sit */
  carried: Record<Habitat, number>;
  /** mg NO₃⁻ */
  nitrateProduced: number;
  /** mg of O₂ each guild breathed, its upkeep and its oxidation together. */
  oxygenConsumed: Record<Guild, number>;
  /** mg of KH, as CaCO₃ */
  alkalinityMoved: number;
  /** mg/L of O₂ where each colony sits. */
  oxygen: Record<Habitat, number>;
  /** What slowed each colony where it sits. */
  inhibitors: Record<Habitat, Inhibitors>;
  /** mg each colony could have put through on the oxygen it had, beside those inhibitors. */
  capacity: Record<Guild, Record<Habitat, number>>;
  /** Share of that capacity each colony used. */
  utilization: Record<Guild, Record<Habitat, number>>;
}

const total = (of: 'drawn' | 'breathed', guild: Guild, { surface, bed, media }: Record<Habitat, HabitatHour>): number =>
  surface[of][guild] + bed[of][guild] + media[of][guild];

/** mg of NO₂⁻ the whole tank's hour clears. */
const totalNitriteCleared = (hour: Record<Habitat, HabitatHour>): number =>
  sum(HABITATS.map((habitat) => nitriteCleared(hour[habitat])));

/**
 * The habitats' hour at the ammonia and the nitrite it leaves in the tank, so
 * together they never take more than the water holds. The two are solved as
 * one: the guilds share each habitat's oxygen, and NOB feed on what AOB make.
 * Each search for the ammonia opens where the last one ended.
 */
function settledHour(
  ammonia: number,
  nitrite: number,
  water: number,
  hourAt: (tank: Substrates) => Record<Habitat, HabitatHour>
): Record<Habitat, HabitatHour> {
  let ammoniaLeft = ammonia;
  const atNitrite = (nob: number): Record<Habitat, HabitatHour> => {
    ammoniaLeft = stockLeft(ammonia, (left) => total('drawn', 'aob', hourAt({ aob: left / water, nob })), ammoniaLeft);
    return hourAt({ aob: ammoniaLeft / water, nob });
  };
  const everyAtom = ammonia * NH3_TO_NO2_MASS_RATIO;
  const nitriteLeft = stockLeft(nitrite + everyAtom, (left) => {
    const hour = atNitrite(left / water);
    return everyAtom - total('drawn', 'aob', hour) * NH3_TO_NO2_MASS_RATIO + totalNitriteCleared(hour);
  });
  return atNitrite(nitriteLeft / water);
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
  water: NitrifierWater,
  colonies: Colonies,
  quarters: Record<Habitat, Quarters>,
  oxygen: number,
  config: NitrogenCycleConfig = nitrogenCycleDefaults
): Nitrified {
  return nitrifying(water, colonies, quarters, config)(oxygen);
}

/** `nitrify` on this water and these colonies, for each oxygen the hour might leave. */
function nitrifying(
  { ammonia, nitrite, water, temperature, ph }: NitrifierWater,
  colonies: Colonies,
  quarters: Record<Habitat, Quarters>,
  config: NitrogenCycleConfig
): (oxygen: number) => Nitrified {
  const halfSaturation = substrateHalfSaturation({ temperature, ph }, config);
  const freeShare = unionizedAmmoniaFraction(ph, temperature);
  const nitrousAcid = nitrousAcidPpm({ nitrite, water, temperature, ph });
  const perCell: Vigour = {
    maximum: mapGuilds((guild) => colonyMaximum(guild, 1, temperature, config)),
    upkeep: mapGuilds(() => colonyUpkeep(1, temperature, config)),
  };
  const vigour = mapHabitats((habitat): Vigour => {
    const scaled = (rate: Record<Guild, number>): Record<Guild, number> =>
      mapGuilds((guild) => rate[guild] * accessibleCells(colonies[COLONY_KEYS[habitat][guild]], quarters[habitat].ceiling));
    return { maximum: scaled(perCell.maximum), upkeep: scaled(perCell.upkeep) };
  });
  return (oxygen) => {
    const hourAt = (tank: Substrates): Record<Habitat, HabitatHour> =>
      mapHabitats((habitat) =>
        habitatHour(vigour[habitat], quarters[habitat].flow, tank, oxygen, halfSaturation, freeShare, nitrousAcid, ph, config)
      );
    const hour = water > 0 ? settledHour(ammonia, nitrite, water, hourAt) : hourAt({ aob: 0, nob: 0 });

    const ammoniaConsumed = total('drawn', 'aob', hour);
    const nitriteProduced = ammoniaConsumed * NH3_TO_NO2_MASS_RATIO;
    const nitriteConsumed = totalNitriteCleared(hour);

    return {
      ammoniaConsumed,
      nitriteProduced,
      nitriteConsumed,
      carried: mapHabitats((habitat) => hour[habitat].carried),
      nitrateProduced: nitriteConsumed * NO2_TO_NO3_MASS_RATIO,
      oxygenConsumed: mapGuilds((guild) => total('breathed', guild, hour)),
      alkalinityMoved: alkalinityMoved(ammoniaConsumed / MW_NH3, PROTONS_PER_N.nitrify),
      oxygen: mapHabitats((habitat) => hour[habitat].oxygen),
      inhibitors: mapHabitats((habitat) => hour[habitat].inhibitors),
      capacity: mapGuilds((guild) => mapHabitats((habitat) => hour[habitat].capacity[guild])),
      utilization: mapGuilds((guild) =>
        mapHabitats((habitat) => {
          const { capacity, drawn } = hour[habitat];
          return capacity[guild] > 0 ? drawn[guild] / capacity[guild] : 0;
        })
      ),
    };
  };
}

// ============================================================================
// System Implementation
// ============================================================================

/**
 * A colony's per-cell rates at this temperature and oxygen, beside these
 * inhibitors. Death slides from maintenance decay to its anoxic pace as the oxygen
 * goes, the two-process form activated-sludge models give decay.
 */
export function colonyRates(
  guild: Guild,
  temperature: number,
  oxygen: number,
  inhibitors: Inhibitors = UNINHIBITED,
  config: NitrogenCycleConfig = nitrogenCycleDefaults
): ColonyRates {
  const { tau, supply } = nitrifierPace(temperature);
  const alive = survivalOxygenFactor(oxygen, config);
  return {
    growthRate:
      (guild === 'aob' ? config.aobGrowthRate : config.nobGrowthRate) *
      supply *
      nitrifierOxygenFactor(guild, oxygen, config) *
      nitrifierInhibition(guild, inhibitors, config),
    deathRate: (config.bacteriaDeathRate * alive + config.anoxicDeathRate * (1 - alive)) * tau,
    anoxicDeathRate: config.anoxicDeathRate * tau,
  };
}

/**
 * The most a colony holds in water this warm and this airy however much it is
 * fed: where its growth at full utilization, slowed by these inhibitors,
 * meets its death and the share it sheds, and none where they outrun it.
 */
export function sustainedColony(
  guild: Guild,
  temperature: number,
  oxygen: number,
  maxPopulation: number,
  inhibitors: Inhibitors = UNINHIBITED,
  shedRate = 0,
  config: NitrogenCycleConfig = nitrogenCycleDefaults
): number {
  const { growthRate, deathRate } = colonyRates(guild, temperature, oxygen, inhibitors, config);
  const lossRate = deathRate + shedRate;
  return growthRate > lossRate ? maxPopulation * (1 - lossRate / growthRate) : 0;
}

/**
 * Cells of one guild landing in each habitat out of `adrift` in the water: by
 * the room each has free and by how much of the water reaches it in the hour.
 * They fill that room as they land, so ever fewer hold where little is left,
 * and those that find none are lost.
 */
export function settleCells(
  adrift: number,
  room: Record<Habitat, number>,
  quarters: Record<Habitat, Quarters>,
  water: number
): Record<Habitat, number> {
  const reach = mapHabitats((habitat) => (water > 0 ? hourlyDraw(quarters[habitat].flow / water) : 0));
  const open = sum(HABITATS.map((habitat) => room[habitat] * reach[habitat]));
  return mapHabitats((habitat) => (open > 0 ? room[habitat] * hourlyDraw((adrift * reach[habitat]) / open) : 0));
}

/** One colony's hour, in bacteria units. */
export interface ColonyHour {
  key: ColonyKey;
  growth: number;
  death: number;
  /** Cells that settled on it out of the water, less those it shed into it. */
  drift: number;
}

/**
 * What every colony gains and loses over an hour that nitrified this much. Each
 * sheds what the current shears off it into the water, where the cells join the
 * ones seeding it and settle wherever in the tank there is room.
 */
export function colonyHour(
  { oxygen, inhibitors, utilization }: Pick<Nitrified, 'oxygen' | 'inhibitors' | 'utilization'>,
  colonies: Colonies,
  quarters: Record<Habitat, Quarters>,
  { water, temperature }: Pick<NitrifierWater, 'water' | 'temperature'>,
  config: NitrogenCycleConfig = nitrogenCycleDefaults
): ColonyHour[] {
  const seeding = calculateSeeding(water, config);
  return GUILDS.flatMap((guild) => {
    const population = mapHabitats((habitat) => colonies[COLONY_KEYS[habitat][guild]]);
    const accessible = mapHabitats((habitat) => accessibleCells(population[habitat], quarters[habitat].ceiling));
    const shed = mapHabitats((habitat) => accessible[habitat] * config.detachmentRate * shear(quarters[habitat], config));
    const room = mapHabitats((habitat) => quarters[habitat].ceiling - accessible[habitat]);
    const settled = settleCells(seeding + sum(Object.values(shed)), room, quarters, water);
    return HABITATS.map((habitat) => ({
      key: COLONY_KEYS[habitat][guild],
      drift: settled[habitat] - shed[habitat],
      ...calculateColonyFlows(
        population[habitat],
        utilization[guild][habitat],
        colonyRates(guild, temperature, oxygen[habitat], inhibitors[habitat], config),
        quarters[habitat].ceiling
      ),
    }));
  });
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

    for (const { key, growth, death, drift } of colonyHour(hour, resources, quarters, water, config.nitrogenCycle)) {
      push('nitrogen-cycle-growth', key, growth);
      push('nitrogen-cycle-death', key, -death);
      push('nitrogen-cycle-drift', key, drift);
    }
    return effects;
  },
} satisfies System;
