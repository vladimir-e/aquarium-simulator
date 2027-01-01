/**
 * Nitrogen cycle - biological conversion of ammonia to nitrite to nitrate.
 *
 * Two stages, on the ammonia rot and the fish mint, both in mg:
 * 1. Ammonia → Nitrite, by the ammonia oxidisers (AOB)
 * 2. Nitrite → Nitrate, by the nitrite oxidisers (NOB) and by the comammox themselves
 *
 * Two kinds of ammonia oxidiser share the first. Nitrosomonas grow fast on
 * plentiful ammonia and hand every milligram of nitrite on. Comammox grow slowly,
 * live on a trace, and run the second stage on their own cells as well, on their
 * own nitrite curve: most of what they make they finish themselves. Which of them
 * holds a tank is settled by those curves on the ammonia it stands at.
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
 * Each kind is three populations of one model — on the open surfaces, in the
 * bed and on the filter media — each living on what the tank's water delivers
 * to it: across a boundary layer, through the porewater, or on the filter's
 * flow, whose oxygen they share with the debris rotting among them.
 */

import type { Effect } from '../core/effects.js';
import type { Resources, SimulationState } from '../state.js';
import { DEFAULT_CONFIG, type TunableConfig } from '../config/index.js';
import {
  NITRIFIER_THERMAL,
  type NitrifierTraits,
  type NitrogenCycleConfig,
  nitrogenCycleDefaults,
} from '../config/nitrogen-cycle.js';
import {
  consistentHour,
  hourlyDraw,
  KELVIN,
  levelInside,
  monodFactor,
  monodUptakes,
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
  O2_PER_NH3_OXIDIZED,
  O2_PER_NO2_OXIDIZED,
  PROTONS_PER_N,
} from '../core/chemistry.js';
import {
  AMMONIA_OXIDISERS,
  COLONY_KEYS,
  getPpm,
  guildIn,
  GUILDS,
  HABITATS,
  KINDS,
  mapHabitats,
  mapNitrifiers,
  type AmmoniaOxidiser,
  type Colonies,
  type ColonyKey,
  type Guild,
  type Habitat,
  type Nitrifier,
  type ScalarResourceKey,
} from '../resources/index.js';
import { CM3_PER_LITER, filmVelocity } from '../core/film.js';
import { calculateFloorArea } from '../core/geometry.js';
import { filterFlow, getFilterSurface } from '../equipment/filter.js';
import { getSubstrateSurface } from '../equipment/substrate.js';
import { getPh } from '../core/carbonate.js';
import { debrisBreath } from './decomposition.js';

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
  kind: Nitrifier,
  oxygen: number,
  config: NitrogenCycleConfig = nitrogenCycleDefaults
): number {
  return monodFactor(oxygen, config[kind].oxygenHalfSaturation);
}

/**
 * Share of its pace a nitrifier keeps in water this acid — what the acid does to
 * the cells, apart from what it does to their substrate and to the nitrous acid
 * around them. A one-sided limb: no kind loses anything at the alkaline end of
 * what a tank reaches.
 */
export function nitrifierAcidFactor(
  kind: Nitrifier,
  ph: number,
  config: NitrogenCycleConfig = nitrogenCycleDefaults
): number {
  return 1 / (1 + Math.pow(10, config.acidSlope * (config[kind].acidHalfPh - ph)));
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

const kept = (level: number, halving: number): number => 1 / (1 + level / halving);

/** Share of its oxidising a kind keeps in water this acid, on its cells and through the nitrous acid in it. */
const besideAcid = (kind: Nitrifier, { nitrousAcid, ph }: Omit<Inhibitors, 'freeAmmonia'>, config: NitrogenCycleConfig): number =>
  nitrifierAcidFactor(kind, ph, config) * kept(nitrousAcid, config[kind].nitrousAcidInhibition);

/** Share of its pace a kind keeps beside this much free NH₃. */
function besideAmmonia(kind: Nitrifier, freeAmmonia: number, config: NitrogenCycleConfig): number {
  const { ammoniaInhibition }: NitrifierTraits = config[kind];
  return ammoniaInhibition === undefined ? 1 : kept(freeAmmonia, ammoniaInhibition);
}

/**
 * Share of its oxidising a kind keeps beside these. The two toxins work
 * non-competitively, lowering the maximum and leaving the half-saturation where
 * it was: free NH₃ on NOB alone, nitrous acid on all, NOB at far less of it.
 * The acid works on the cells themselves and so on all.
 */
export function nitrifierInhibition(
  kind: Nitrifier,
  inhibitors: Inhibitors,
  config: NitrogenCycleConfig = nitrogenCycleDefaults
): number {
  return besideAcid(kind, inhibitors, config) * besideAmmonia(kind, inhibitors.freeAmmonia, config);
}

/** Share of its growth it keeps beside them, in place of the share of its oxidising: nitrous acid stops cells dividing before it stops them oxidising. */
export function nitrifierGrowthInhibition(
  kind: Nitrifier,
  { freeAmmonia, nitrousAcid, ph }: Inhibitors,
  config: NitrogenCycleConfig = nitrogenCycleDefaults
): number {
  const { nitrousAcidInhibition, nitrousAcidGrowthInhibition = nitrousAcidInhibition }: NitrifierTraits = config[kind];
  return nitrifierAcidFactor(kind, ph, config) * kept(nitrousAcid, nitrousAcidGrowthInhibition) * besideAmmonia(kind, freeAmmonia, config);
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
 * above it — a trickle of each kind that never stops, so every one is always
 * present and grows the moment it has something to oxidise.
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
  /** mg of O₂ an hour what rots beside them breathes, at this many mg/L inside. */
  rot?: (inside: number) => number;
}

/** The open surfaces are fed across their boundary layer, the bed through its porewater, the media by the filter's flow. */
export function colonyQuarters(
  state: Pick<SimulationState, 'resources' | 'equipment' | 'tank'>,
  { nitrogenCycle: config, decomposition }: Pick<TunableConfig, 'nitrogenCycle' | 'decomposition'> = DEFAULT_CONFIG
): Record<Habitat, Quarters> {
  const { resources, equipment, tank } = state;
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
      flow: filterFlow(filter, capacity),
      rot: debrisBreath(state, decomposition),
    },
  };
}

/**
 * The share of a guild's cells the water reaches: what its surface has room for.
 * Cells past that lie buried under the rest, every kind alike, where they neither
 * work nor breathe.
 */
const accessibleShare = (guild: number, ceiling: number): number => (guild > ceiling ? ceiling / guild : 1);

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
 * colony actually used this tick — and tapers to nothing as it and the `neighbours`
 * of its guild fill their surface.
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
  maxPopulation: number,
  neighbours = 0
): { growth: number; death: number } {
  const guild = population + neighbours;
  const accessible = population * accessibleShare(guild, maxPopulation);
  const room = maxPopulation > 0 ? 1 - Math.min(1, guild / maxPopulation) : 0;
  return {
    growth: accessible * growthRate * utilization * room,
    death: accessible * deathRate + (population - accessible) * anoxicDeathRate,
  };
}

/**
 * The most substrate, in mg, a colony can put through in one tick — population ×
 * the throughput of a bacterium × how fast this temperature and this oxygen let
 * it work.
 * What a colony actually oxidises is a Monod share of this, set by how much
 * substrate the water holds.
 *
 * A property of the cells and the water they sit in, not of the tank's size:
 * the same colony clears the same mass in 10 L as in 1000 L, which is what
 * makes a ppm reading fall with volume the way it does in a real tank.
 */
export function colonyCapacity(
  kind: Nitrifier,
  population: number,
  temperature: number,
  oxygen: number,
  config: NitrogenCycleConfig = nitrogenCycleDefaults
): number {
  return colonyMaximum(kind, population, temperature, config) * nitrifierOxygenFactor(kind, oxygen, config);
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
function colonyMaximum(kind: Nitrifier, population: number, temperature: number, config: NitrogenCycleConfig): number {
  return population * config.bacteriaProcessingRate * config[kind].throughput * nitrifierPace(temperature).supply;
}

/** mg of NO₂⁻ a kind can carry on itself for each mg of NH₃ it can oxidise. */
export function secondStep(kind: Nitrifier, config: NitrogenCycleConfig = nitrogenCycleDefaults): number {
  const { nitriteShare = 0 }: NitrifierTraits = config[kind];
  return NH3_TO_NO2_MASS_RATIO * nitriteShare;
}

/**
 * Total ammonia, ppm, at which a kind runs at half rate in water this acid and
 * this warm. They take up the unionized form, so the less of the ammonia stands
 * as NH₃ the more of it has to stand to feed them as well.
 */
export function totalAmmoniaHalfSaturation(
  kind: AmmoniaOxidiser,
  ph: number,
  temperature: number,
  config: NitrogenCycleConfig = nitrogenCycleDefaults
): number {
  return config[kind].halfSaturation / unionizedAmmoniaFraction(ph, temperature);
}

/** ppm of what each guild oxidises: total ammonia, and nitrite. */
type Substrates = Record<Guild, number>;

/** What every habitat's hour runs in and on, whatever the tank stands at. */
interface HourWater {
  /** Share of the total ammonia standing as NH₃. */
  freeShare: number;
  /**
   * ppm of HNO₂ the hour opened on: read off the nitrite NOB leave, it would have
   * them clear more the less there was, and the hour could end on two levels.
   */
  nitrousAcid: number;
  ph: number;
}

/**
 * One habitat's colonies and the water reaching them. The ammonia oxidisers'
 * figures are in `AMMONIA_OXIDISERS`' order, the nitrite's in the same after NOB's.
 */
interface Vigour {
  /** L/h */
  flow: number;
  /** mg an hour each could oxidise in water this acid, at no shortage of oxygen. */
  oxidisers: number[];
  nob: number;
  /** mg of its substrate the flow brings an hour at which each runs at half rate. */
  ammoniaHalves: number[];
  nitriteHalves: number[];
  /** mg of O₂ an hour each guild breathes to stay alive. */
  upkeep: Record<Guild, number>;
  rot: (inside: number) => number;
}

/** What a habitat's colonies do in an hour at one level of the oxygen inside. */
interface Breath {
  /** mg each could put through on that oxygen, beside what slows it. */
  oxidisers: number[];
  nob: number;
  /** mg of NH₃ each ammonia oxidiser takes. */
  oxidised: number[];
  ammonia: number;
  /** Free NH₃ inside, ppm. */
  freeAmmonia: number;
  /** mg of NO₂⁻ NOB take, and the ammonia oxidisers carry on to nitrate themselves. */
  cleared: number;
  carried: number;
  /** mg of O₂ each guild breathes, its upkeep and its oxidation together. */
  aobBreathed: number;
  nobBreathed: number;
}

/** What one habitat's colonies do in an hour. */
interface HabitatHour extends Breath {
  /** mg/L of O₂ inside. */
  oxygen: number;
  inhibitors: Inhibitors;
}

/** mg of NO₂⁻ a habitat's hour clears, both the cells that finish their own and the ones that live on it. */
const nitriteCleared = ({ cleared, carried }: Breath): number => cleared + carried;

/** One kind's figure out of the ammonia oxidisers' and NOB's. */
const ofKind = (kind: Nitrifier, oxidisers: number[], nob: number): number =>
  kind === 'nob' ? nob : oxidisers[AMMONIA_OXIDISERS.indexOf(kind)]!;

const NONE = AMMONIA_OXIDISERS.map(() => 0);
const STILL: Breath = {
  oxidisers: NONE,
  nob: 0,
  oxidised: NONE,
  ammonia: 0,
  freeAmmonia: 0,
  cleared: 0,
  carried: 0,
  aobBreathed: 0,
  nobBreathed: 0,
};

/**
 * The colonies at one level of oxygen inside, `inside` mg/L. The ammonia oxidisers
 * share the ammonia on the level they leave together, and NOB meet the nitrite made
 * beside them before it washes out.
 */
function breathe(
  { flow, oxidisers: maxima, nob: nobMaximum, ammoniaHalves, nitriteHalves, upkeep }: Vigour,
  tank: Substrates,
  inside: number,
  freeShare: number,
  config: NitrogenCycleConfig
): Breath {
  const oxidisers = maxima.map((maximum, i) => maximum * nitrifierOxygenFactor(AMMONIA_OXIDISERS[i]!, inside, config));
  const oxidised = monodUptakes(tank.aob * flow, oxidisers, ammoniaHalves);
  const ammonia = sum(oxidised);
  const freeAmmonia = (tank.aob - ammonia / flow) * freeShare;
  const nob = nobMaximum * nitrifierOxygenFactor('nob', inside, config) * besideAmmonia('nob', freeAmmonia, config);
  // The second step of a kind that finishes its own runs on the same cells and so at the same pace.
  const carriers = oxidisers.map((capacity, i) => capacity * secondStep(AMMONIA_OXIDISERS[i]!, config));
  const taken = monodUptakes(tank.nob * flow + ammonia * NH3_TO_NO2_MASS_RATIO, [nob, ...carriers], nitriteHalves);
  const cleared = taken[0]!;
  const carried = sum(taken) - cleared;
  const alive = survivalOxygenFactor(inside, config);
  return {
    oxidisers,
    nob,
    oxidised,
    ammonia,
    freeAmmonia,
    cleared,
    carried,
    aobBreathed: ammonia * O2_PER_NH3_OXIDIZED + carried * O2_PER_NO2_OXIDIZED + upkeep.aob * alive,
    nobBreathed: cleared * O2_PER_NO2_OXIDIZED + upkeep.nob * alive,
  };
}

/**
 * A habitat's hour in a tank standing at these levels. Oxygen, ammonia and
 * nitrite each settle inside where the flow pays what the colonies take, and of
 * the oxygen what rots beside them. The colonies' upkeep draws on the oxygen
 * whatever they are fed, so the level inside runs down to none with the flow, and
 * a habitat no water reaches is the end of that. The search for that level opens
 * at `from`.
 */
function habitatHour(
  vigour: Vigour,
  tank: Substrates,
  oxygen: number,
  { freeShare, nitrousAcid, ph }: HourWater,
  config: NitrogenCycleConfig,
  from: number
): HabitatHour {
  if (vigour.flow <= 0) return { ...STILL, oxygen: 0, inhibitors: { freeAmmonia: 0, nitrousAcid, ph } };
  const inside = levelInside(
    oxygen,
    vigour.flow,
    (level) => {
      const { aobBreathed, nobBreathed } = breathe(vigour, tank, level, freeShare, config);
      return aobBreathed + nobBreathed + vigour.rot(level);
    },
    from
  );
  const breath = breathe(vigour, tank, inside, freeShare, config);
  return { ...breath, oxygen: inside, inhibitors: { freeAmmonia: breath.freeAmmonia, nitrousAcid, ph } };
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
  /** mg NO₂⁻ the comammox carried on themselves, where they sit */
  carried: Record<Habitat, number>;
  /** mg NO₃⁻ */
  nitrateProduced: number;
  /** mg of O₂ each guild breathed, its upkeep and its oxidation together. */
  oxygenConsumed: Record<Guild, number>;
  /** The colonies of each habitat apart: mg of NH₃, of NO₂⁻ and of each guild's O₂ they took. */
  taken: Record<Habitat, { ammonia: number; nitrite: number; oxygen: Record<Guild, number> }>;
  /** mg of KH, as CaCO₃ */
  alkalinityMoved: number;
  /** mg/L of O₂ where each colony sits, and what rots beside it. */
  oxygen: Record<Habitat, number>;
  /** What slowed each colony where it sits. */
  inhibitors: Record<Habitat, Inhibitors>;
  /** mg each colony could have put through on the oxygen it had, beside those inhibitors. */
  capacity: Record<Nitrifier, Record<Habitat, number>>;
  /** Share of that capacity each colony used. */
  utilization: Record<Nitrifier, Record<Habitat, number>>;
}

const restful = (): number => 0;

/** What every habitat's hour comes to together. */
const acrossHabitats = (hour: Record<Habitat, HabitatHour>, of: (hour: HabitatHour) => number): number =>
  of(hour.surface) + of(hour.bed) + of(hour.media);

/**
 * The habitats' hour at the ammonia and the nitrite it leaves in the tank, so
 * together they never take more than the water holds. The two are solved as
 * one: the guilds share each habitat's oxygen, and NOB feed on what the ammonia
 * oxidisers make.
 * Each search opens where the last one ended.
 */
function settledHour(
  ammonia: number,
  nitrite: number,
  water: number,
  hourAt: (tank: Substrates) => Record<Habitat, HabitatHour>
): Record<Habitat, HabitatHour> {
  let ammoniaLeft = ammonia;
  const atNitrite = (nob: number): Record<Habitat, HabitatHour> => {
    ammoniaLeft = stockLeft(ammonia, (left) => acrossHabitats(hourAt({ aob: left / water, nob }), ({ ammonia }) => ammonia), ammoniaLeft);
    return hourAt({ aob: ammoniaLeft / water, nob });
  };
  const everyAtom = ammonia * NH3_TO_NO2_MASS_RATIO;
  const nitriteLeft = stockLeft(nitrite + everyAtom, (left) => {
    const hour = atNitrite(left / water);
    return everyAtom - acrossHabitats(hour, ({ ammonia }) => ammonia) * NH3_TO_NO2_MASS_RATIO + acrossHabitats(hour, nitriteCleared);
  });
  return atNitrite(nitriteLeft / water);
}

/**
 * The hour's two oxidations on water the hour leaves at `oxygen` mg/L: the
 * ammonia oxidisers on the ammonia there is, NOB on the nitrite there is and what
 * they make of it.
 *
 * Capacity is a Monod maximum on substrate as well as on oxygen, so a mature
 * colony holds a trace rather than none, and a pulse stands until the colony
 * has worked it down. Ammonia oxidisers take free NH₃, but the ammonium around it refills it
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
  const hourWater: HourWater = {
    freeShare: unionizedAmmoniaFraction(ph, temperature),
    nitrousAcid: nitrousAcidPpm({ nitrite, water, temperature, ph }),
    ph,
  };
  const ammoniaHalves = AMMONIA_OXIDISERS.map((kind) => totalAmmoniaHalfSaturation(kind, ph, temperature, config));
  const nitriteHalves = [
    config.nob.halfSaturation,
    ...AMMONIA_OXIDISERS.map((kind) => (config[kind] as NitrifierTraits).nitriteHalfSaturation ?? 0),
  ];
  const vigour = mapHabitats((habitat): Vigour => {
    const { ceiling, flow, rot = restful } = quarters[habitat];
    const working = (kind: Nitrifier, guild: Guild): number =>
      colonies[COLONY_KEYS[habitat][kind]] * accessibleShare(guildIn(colonies, guild, habitat), ceiling);
    const maximum = (kind: Nitrifier, guild: Guild): number =>
      colonyMaximum(kind, working(kind, guild), temperature, config) * besideAcid(kind, hourWater, config);
    const upkeep = (guild: Guild): number => colonyUpkeep(sum(KINDS[guild].map((kind) => working(kind, guild))), temperature, config);
    return {
      flow,
      oxidisers: AMMONIA_OXIDISERS.map((kind) => maximum(kind, 'aob')),
      nob: maximum('nob', 'nob'),
      ammoniaHalves: ammoniaHalves.map((half) => half * flow),
      nitriteHalves: nitriteHalves.map((half) => half * flow),
      upkeep: { aob: upkeep('aob'), nob: upkeep('nob') },
      rot,
    };
  });
  return (oxygen) => {
    const inside = mapHabitats(() => oxygen);
    const hourIn = (habitat: Habitat, tank: Substrates): HabitatHour => {
      const hour = habitatHour(vigour[habitat], tank, oxygen, hourWater, config, inside[habitat]);
      inside[habitat] = hour.oxygen;
      return hour;
    };
    const hourAt = (tank: Substrates): Record<Habitat, HabitatHour> => mapHabitats((habitat) => hourIn(habitat, tank));
    const hour = water > 0 ? settledHour(ammonia, nitrite, water, hourAt) : hourAt({ aob: 0, nob: 0 });

    const ammoniaConsumed = acrossHabitats(hour, ({ ammonia }) => ammonia);
    const nitriteProduced = ammoniaConsumed * NH3_TO_NO2_MASS_RATIO;
    const nitriteConsumed = acrossHabitats(hour, nitriteCleared);

    return {
      ammoniaConsumed,
      nitriteProduced,
      nitriteConsumed,
      carried: mapHabitats((habitat) => hour[habitat].carried),
      nitrateProduced: nitriteConsumed * NO2_TO_NO3_MASS_RATIO,
      oxygenConsumed: {
        aob: acrossHabitats(hour, ({ aobBreathed }) => aobBreathed),
        nob: acrossHabitats(hour, ({ nobBreathed }) => nobBreathed),
      },
      taken: mapHabitats((habitat) => ({
        ammonia: hour[habitat].ammonia,
        nitrite: nitriteCleared(hour[habitat]),
        oxygen: { aob: hour[habitat].aobBreathed, nob: hour[habitat].nobBreathed },
      })),
      alkalinityMoved: alkalinityMoved(ammoniaConsumed / MW_NH3, PROTONS_PER_N.nitrify),
      oxygen: mapHabitats((habitat) => hour[habitat].oxygen),
      inhibitors: mapHabitats((habitat) => hour[habitat].inhibitors),
      capacity: mapNitrifiers((kind) => mapHabitats((habitat) => ofKind(kind, hour[habitat].oxidisers, hour[habitat].nob))),
      utilization: mapNitrifiers((kind) =>
        mapHabitats((habitat) => {
          const { oxidisers, nob, oxidised, cleared } = hour[habitat];
          const capacity = ofKind(kind, oxidisers, nob);
          return capacity > 0 ? ofKind(kind, oxidised, cleared) / capacity : 0;
        })
      ),
    };
  };
}

/**
 * A colony's per-cell rates at this temperature and oxygen, beside these
 * inhibitors. Death slides from maintenance decay to its anoxic pace as the oxygen
 * goes, the two-process form activated-sludge models give decay.
 */
export function colonyRates(
  kind: Nitrifier,
  temperature: number,
  oxygen: number,
  inhibitors: Inhibitors = UNINHIBITED,
  config: NitrogenCycleConfig = nitrogenCycleDefaults
): ColonyRates {
  const { tau, supply } = nitrifierPace(temperature);
  const alive = survivalOxygenFactor(oxygen, config);
  return {
    growthRate:
      config[kind].growthRate *
      supply *
      nitrifierOxygenFactor(kind, oxygen, config) *
      nitrifierGrowthInhibition(kind, inhibitors, config),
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
  kind: Nitrifier,
  temperature: number,
  oxygen: number,
  maxPopulation: number,
  inhibitors: Inhibitors = UNINHIBITED,
  shedRate = 0,
  config: NitrogenCycleConfig = nitrogenCycleDefaults
): number {
  const { growthRate, deathRate } = colonyRates(kind, temperature, oxygen, inhibitors, config);
  const lossRate = deathRate + shedRate;
  return growthRate > lossRate ? maxPopulation * (1 - lossRate / growthRate) : 0;
}

/**
 * Cells of one guild, whatever their kinds, landing in each habitat out of `adrift` in the water: by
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
 * ones seeding it and settle wherever in the tank its guild has room, each kind
 * its share of what is adrift.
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
    const kinds = KINDS[guild];
    const held = mapHabitats((habitat) => guildIn(colonies, guild, habitat));
    const share = mapHabitats((habitat) => accessibleShare(held[habitat], quarters[habitat].ceiling));
    const room = mapHabitats((habitat) => quarters[habitat].ceiling - held[habitat] * share[habitat]);
    const shed = kinds.map((kind) =>
      mapHabitats(
        (habitat) =>
          colonies[COLONY_KEYS[habitat][kind]] * share[habitat] * config.detachmentRate * shear(quarters[habitat], config)
      )
    );
    const adrift = shed.map((each) => seeding + sum(Object.values(each)));
    const everyKind = sum(adrift);
    const settled = settleCells(everyKind, room, quarters, water);
    return kinds.flatMap((kind, i) =>
      HABITATS.map((habitat) => {
        const key = COLONY_KEYS[habitat][kind];
        const landed = everyKind > 0 ? (settled[habitat] * adrift[i]!) / everyKind : 0;
        return {
          key,
          drift: landed - shed[i]![habitat],
          ...calculateColonyFlows(
            colonies[key],
            utilization[kind][habitat],
            colonyRates(kind, temperature, oxygen[habitat], inhibitors[habitat], config),
            quarters[habitat].ceiling,
            held[habitat] - colonies[key]
          ),
        };
      })
    );
  });
}

const nitrifierWater = (resources: Resources): NitrifierWater => ({
  ammonia: resources.ammonia,
  nitrite: resources.nitrite,
  water: resources.water,
  temperature: resources.temperature,
  ph: getPh(resources),
});

/** `nitrify` on a whole tank as it stands. */
export const nitrifyTank = (
  state: SimulationState,
  config: TunableConfig,
  oxygen: number,
  quarters = colonyQuarters(state, config)
): Nitrified => nitrify(nitrifierWater(state.resources), state.resources, quarters, oxygen, config.nitrogenCycle);

/**
 * The hour of the tank's nitrifiers once its ammonia has come to rest: `load` mg
 * of it arriving each hour, and standing at the level where they take just that.
 * They have to be able to, or it never does.
 */
export function nitrifyAtRest(state: SimulationState, load: number, config: TunableConfig, oxygen: number): Nitrified {
  const quarters = colonyQuarters(state, config);
  return consistentHour(
    0,
    (standing) => ({
      standing,
      ...nitrifyTank({ ...state, resources: { ...state.resources, ammonia: standing + load } }, config, oxygen, quarters),
    }),
    ({ standing, ammoniaConsumed }) => standing + load - ammoniaConsumed
  );
}

/** What the tank's nitrifiers do to it over this `hour` of theirs, in these `quarters`. */
export function nitrification(
  state: SimulationState,
  config: TunableConfig,
  hour: Nitrified,
  quarters: Record<Habitat, Quarters>
): Effect[] {
  const { resources } = state;
  const effects: Effect[] = [];
  const push = (source: string, resource: ScalarResourceKey, delta: number, part?: Habitat): void => {
    if (delta !== 0) effects.push({ tier: 'passive', resource, delta, source, part });
  };

  for (const habitat of HABITATS) {
    const { ammonia, nitrite, oxygen } = hour.taken[habitat];
    push('nitrogen-cycle-aob', 'ammonia', -ammonia, habitat);
    push('nitrogen-cycle-aob', 'nitrite', ammonia * NH3_TO_NO2_MASS_RATIO, habitat);
    push('nitrogen-cycle-aob', 'oxygen', -getPpm(oxygen.aob, resources.water), habitat);
    push('nitrogen-cycle-aob', 'kh', alkalinityMoved(ammonia / MW_NH3, PROTONS_PER_N.nitrify), habitat);
    push('nitrogen-cycle-nob', 'nitrite', -nitrite, habitat);
    push('nitrogen-cycle-nob', 'nitrate', nitrite * NO2_TO_NO3_MASS_RATIO, habitat);
    push('nitrogen-cycle-nob', 'oxygen', -getPpm(oxygen.nob, resources.water), habitat);
  }

  for (const { key, growth, death, drift } of colonyHour(hour, resources, quarters, resources, config.nitrogenCycle)) {
    push('nitrogen-cycle-growth', key, growth);
    push('nitrogen-cycle-death', key, -death);
    push('nitrogen-cycle-drift', key, drift);
  }
  return effects;
}
