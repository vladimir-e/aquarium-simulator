/**
 * Session persistence for the headless CLI.
 *
 * A session is a frozen snapshot of an ongoing simulation: the engine config,
 * the current `SimulationState`, and a rolling history of per-tick snapshots.
 * It is stored as JSON at `.simstate/current.json` (gitignored).
 */

import { mkdirSync, readFileSync, writeFileSync, existsSync, renameSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { clutchesWithMothers, STATE_VERSION, type SimulationState } from '../simulation/index.js';
import { type TunableConfig, DEFAULT_CONFIG } from '../simulation/config/index.js';
import type { HistorySnapshot } from './history.js';

/**
 * A session is saved at the engine's `STATE_VERSION`, so stale
 * sessions are rejected by {@link loadSession} rather than crashing on a
 * missing field. Parallel to the UI's `PERSISTENCE_VERSION`. Pre-launch
 * rule is reject, not migrate.
 *
 * v30 starts every tank new. State drops `seed`. A v29 session opened off a
 *    preset holds a biofilter, a bed and a hardness no tank lived into.
 * v29 put a bloom's light on its tissue. `OpticsConfig` trades
 *    `algaeAttenuationPerCm` and `algaeCoatOpticalDepth` for
 *    `algaeAbsorption`, `WaterChemistryConfig` gains
 *    `calcitePrecipitationRate` and `calciteGrowthShare`, and full habitats hold 15–18 times less. A v28
 *    session parses and its light and hardness are `NaN` on the first tick.
 * v28 added colonies. State gains `colonies`, and `LivestockConfig`
 *    `shellStressSeverity`, `maxSheddingRate`, `fryHiding` and
 *    `colonyHiding`. A v27 session parses and the first tick reads a list it
 *    does not have.
 * v27 made gas exchange one rate. `Resources` trades the `aeration` flag for
 *    `airFlow`, `GasExchangeConfig` its knobs for the film's and
 *    `bubbleTransfer`, `Environment` gains `roomCo2`, `Fish.load` and
 *    `LivestockConfig.loadRate` a `co2`, and `LivestockConfig`
 *    `co2StressSeverity`. Evaporation crosses the surface: `Environment` gains
 *    `roomHumidity`, and `EvaporationConfig` is `airTransfer`. A brood buffer
 *    holds grams of egg, κ_R already taken out, and `LivestockConfig` gains
 *    `femaleBufferTurnover`. A v26 session parses and its
 *    gases are `NaN` on the first tick.
 * v26 put the nitrifiers where they sit. `Resources` trades `aob` and `nob`
 *    for a population of each on the tank's surfaces, in the bed and on the
 *    filter media, and `NitrogenCycleConfig` gains `anoxicDeathRate`,
 *    `detachmentRate`, `survivalOxygenHalfSaturation`, `bacteriaOxygenDemand`,
 *    `nobAmmoniaInhibition` and the four that set delivery. A v25 session
 *    parses and its colony is `NaN` on the first tick.
 * v25 fed the ammonia-oxidisers on free NH₃.
 *    `NitrogenCycleConfig.aobAmmoniaHalfSaturation` is ppm of it rather than of
 *    total ammonia, and `Resources.kh` is signed. A v24 session parses and its
 *    colony all but stops, half-fed only at 0.6 ppm free NH₃.
 *    `WaterChemistryConfig` trades `aquaSoilKhUptake` for
 *    `aquaSoilExchangeRate` and `aquaSoilHalfLoadHardness`, and gains
 *    `tanninPka`: a soil or driftwood tank's KH is `NaN` without them.
 * v24 quoted every rate at 20 °C. `DecompositionConfig` and
 *    `NitrogenCycleConfig` drop `referenceTemp` and `q10`, `PlantsConfig` drops
 *    `paceReferenceTemp`. Temperature harms a fish and a flora through its
 *    budget: `LivestockConfig` drops `temperatureStressSeverity`, and
 *    `PlantsConfig` that, `temperatureBenefitPeak` and `paceQ10`.
 *    `Clutch.eggs` is a whole count, at least 1. A v23 session parses and runs
 *    its 25 °C rates as 20 °C ones, everything 40–60 % too fast.
 * v23 gave organic matter its composition. `Organics` gains `carbon`;
 *    `Resources.food` and `Fish.gut` become organics; `TunableConfig` trades
 *    `decay` for `decomposition`, `NitrogenCycleConfig` drops
 *    `wasteConversionRate` and `LivestockConfig` trades `oxygenPerGramBurned`
 *    and `respiratoryQuotient` for `foodCarbonFraction`. A v22 session parses
 *    and its first tick adds organics to a number.
 * v22 gave the fish their toxin loads. `Fish` gains `load` and
 *    `LivestockConfig` gains `loadRate` and `loadAssimilationSeverity`. A v21
 *    session parses and its first tick steps a load no fish carries.
 * v21 gave the organic pools their content and the flora their energy budgets.
 *    `Resources.waste` and `Substrate.organicReserve` become
 *    `{ grams, nutrients }`; `Plant` trades `size` and `surplus`, and
 *    `AlgaeState` `mass` and `surplus`, for `budget`; `Fish.deb` becomes
 *    `Fish.budget`; and the trace's `*_mass` and `*_surplus` columns become
 *    `*_coverage` and `*_reserve`, the bloom's reserve density. A v20 session
 *    parses and its first tick adds organics to a number.
 * v20 put fish on their energy budgets. `Fish` trades `mass`, `surplus` and
 *    `ovary` for `deb`, `survival` and `survivalDraw`, and `LivestockConfig`
 *    trades its gut, bank, growth, brood and wear knobs for the budget's. A v19
 *    session parses and its first tick reads a budget no fish carries.
 * v19 made a clutch a stock that rates drain. `Clutch` trades `eggCount` and
 *    `laidTick` for `eggs` and `development`, a carried one names its
 *    `motherId`, and `LivestockConfig` gains `eggSensitivity`,
 *    `eggPredationRate`, `predationRate` and `preyVulnerabilityExponent`. Old
 *    age is wear: `ageStressSeverity` gives way to `wearAtLifespan`,
 *    `wearDoublingShare` and `healingHalvingShare`. A fish is made of what it
 *    ate: `deathDecayFactor` gives way to `bodyOrganicShare` and
 *    `growthEfficiency`, `gillNFraction` becomes `assimilatedFraction`, and
 *    `Fish` gains `ovary`. Metabolism scales with mass: `massScalingExponent`.
 *    A v18 session parses, the first tick with a clutch standing drains it by
 *    keys it does not carry, and every fish's wear, healing and growth read
 *    keys it does not carry.
 * v18 fed fish through a gut and let their banks buy their growth and broods.
 *    `Fish.satiation` becomes `Fish.gut` and `Fish.stage` goes — mass is a
 *    stock the bank grows; `LivestockConfig` trades its satiation knobs for
 *    the gut's and gains `growthDrawRate`, `growthPerSurplus` and `broodCost`,
 *    and `Equipment` gains `autoFeeder`. A v17 session parses, and the first
 *    tick digests a gut and grows a fish off keys it does not carry.
 * v17 put algae on the plants' vitality model as two kinds and fed every
 *    flora ammonia before nitrate. `state.algae` holds a bloom per kind,
 *    `AlgaeState` gains `condition`, the `algae` config section is rebuilt as
 *    `AlgaeConfig`, and `NutrientsConfig.halfSaturation` gains `ammonia`. The
 *    blooms shade through light: `OpticsConfig` gains
 *    `algaeAttenuationPerGram`, `PlantsConfig` drops the `algaeShading*` pair,
 *    and `AlertState` trades `highAlgae` for a flag per kind. The history's
 *    `algae` holds `Blooms`, so the trace's `algae_mass` and `algae_surplus`
 *    become a column per kind and figure (`green_water_mass`,
 *    `film_condition`…). A v16 session parses, and the first tick reads each
 *    kind's bloom, its allelopathy severity, every ammonia half-saturation and
 *    the blooms' attenuation off keys it does not carry.
 * v16 made the bed a nutrient store and plants of their nutrients, and let a
 *    plant die only at condition 0. `Substrate` gains `nutrients`;
 *    `NutrientsConfig` drops `uptakePerRateUnit` and gains `rootTab` and
 *    `bedLeakRate`; `PlantsConfig` drops `deathSizeThreshold` and renames
 *    `wastePerSize` to `tissuePerSize`. A v15 session parses, and the first
 *    tick leaks a bed store and draws tissue off keys it does not carry.
 * v15 sized plants against one full unit of their growth form, lit them at
 *    their own height and let a full bank buy an offshoot. `Plant.size` stops
 *    at 100, `Plant` gains `parentId`, `familyId`, `age` and `vigour`, and
 *    `OpticsConfig` gains `leafAttenuationPerLai`. Plant income runs on
 *    nutrient sufficiency: `PlantsConfig` drops `nutrientBenefitPeak`, gains
 *    `sufficiencyEdge`, and folds `wastePerShedSize` / `wastePerPlantDeath`
 *    into `wastePerSize`. A v14 session parses, and the first tick with a
 *    plant in it reads a canopy off the key it does not carry and a vigour its
 *    plants never drew: every plant's light, condition and bank are `NaN`
 *    from there on.
 * v14 put every organism on one vitality model. `Resources` gains
 *    `lightByHour`, the day of PAR the plants' daily light integral reads;
 *    `PlantsConfig` drops `upkeepCost`, `upkeepReserveHours`,
 *    `lightInsufficientSeverity` and `deathConditionThreshold`, trades the
 *    nutrient-toxicity pair for `nitrateStressSeverity` / `nitrateEdge`, and
 *    gains `lightStarvationSeverity` and `healingDrawRate`; `LivestockConfig`
 *    gains `healingDrawRate`. It also carries saturating plant nutrition and
 *    the shared tolerance edges: `NutrientsConfig` is rebuilt on Monod uptake,
 *    `PlantsConfig` drops `nutrientsPerPhotosynthesis` and `optimalNitrate`,
 *    `NitrogenCycleConfig` drops `wasteToAmmoniaRatio`, `LivestockConfig`
 *    drops `basalAmmoniaRate` and its nitrate and oxygen stress thresholds,
 *    and `AlgaeVitalityConfig` gains its reference nitrate and phosphate ppm.
 *    A v13 session parses, and the first tick writes an hour into a history it
 *    does not carry and throws.
 * v13 made the nitrifiers seed continuously and saturate on their substrate.
 *    `NitrogenCycleConfig` dropped `aobSpawnThreshold`, `nobSpawnThreshold`
 *    and `inoculumPerLiter` for `seedingRate`, and gained
 *    `aobAmmoniaHalfSaturation` / `nobNitriteHalfSaturation`; `DecayConfig`
 *    gained `wasteSettlingRate` and `settlingHalfTurnover`. A v12 session
 *    parses, and the first tick seeds and oxidises off keys it does not carry:
 *    the whole nitrogen chain is `NaN` from there on.
 * v12 made pH a reading of CO₂ against KH. `Resources` swapped `ph` for `kh`,
 *    alkalinity as mg of CaCO3, and gained `gh`; `Environment` swapped
 *    `tapWaterPH` for `tapKh` and gained `tapGh`; the `ph` config section
 *    became `waterChemistry`, and livestock and plants each gained a
 *    `ghStressSeverity`; the bed gained a `khReserve` and every hardscape
 *    piece its `tannins`; plants traded `optimalCo2` and
 *    `co2InsufficientSeverity` for three CO₂ half-saturations, and
 *    `temperature` gained `roomDailySwing` and `lightWarmingPerPar`. A v11
 *    session parses with no `kh` and no `waterChemistry`: pH reads off an
 *    `undefined` stock, every flow that touches it is `NaN` from the first
 *    tick, and the session is written back that way.
 * v11 gave the maintenance term one name and dropped the multiple that stood
 *    on top of it. `PlantsConfig`'s `maintenanceCost` became `upkeepCost` and
 *    `starvationReserveHours` became `upkeepReserveHours`, and
 *    `starvationMultiplier` went — shedding reads the unpaid share of the bill
 *    itself, so there is nothing left for a multiple to scale. A v10 session
 *    parses carrying neither new key: every plant is charged an `undefined`
 *    upkeep against an `undefined` reserve, so its condition and bank are
 *    `NaN` from the first tick, and the session is written back that way.
 * v10 put a compensation point under the plant. `PlantsConfig` gains three
 *    keys — `maintenanceCost` (v11's `upkeepCost`), the
 *    `starvationReserveHours` that says how much of the bank is held back to
 *    pay it, and the `starvationMultiplier` an empty bank cost on top — and
 *    drops two: `lightBenefitPeak`, now that the light term multiplies the
 *    other four peaks instead of standing beside them, and
 *    `sheddingConditionThreshold`, now that shedding reads an unpaid bill
 *    rather than a condition. A v9 session parses, and the first tick charges
 *    an upkeep the config does not carry: every plant's condition and bank are
 *    `NaN` from there on, and the session is written back that way.
 * v9 made growth draw a share of the bank rather than a flat ration.
 *    `PlantsConfig` swapped `plantGrowthPerTickCap` — units per tick — for
 *    `growthDrawRate`, the fraction of the reserve a plant mobilises per lit
 *    hour. A v8 session parses, and the first lit tick multiplies the bank by
 *    the key it does not carry: the plant's size and surplus are `NaN` from
 *    there on, and the session is written back that way.
 * v8 put the intensity back in the rate. `PlantsConfig` gains
 *    `saturationIrradianceFactor`, the multiple of a species' band low at which
 *    it saturates, and both light channels run through the `tanh(PAR / Ik)` it
 *    derives. A v7 session parses, and `getSaturationIrradiance` multiplies the
 *    key it does not carry by the band: every gas figure the tank reads is
 *    `NaN` from the first lit tick.
 * v7 made every oxygen consumer saturate against the oxygen it draws from.
 *    `DecayConfig` gains `oxygenHalfSaturation`, `PlantsConfig` and
 *    `LivestockConfig` gain `respirationOxygenHalfSaturation`, and
 *    `NitrogenCycleConfig` gains `aobOxygenHalfSaturation` /
 *    `nobOxygenHalfSaturation`. A v6 session parses, and every rate that reads
 *    one of the five multiplies by `undefined`: the first tick turns the tank's
 *    gases, its food and its whole nitrogen chain to `NaN`.
 * v6 collapsed the plant gas yields onto one constant and changed its unit:
 *    `PlantsConfig` lost `o2PerPhotosynthesis` / `o2PerRespiration` — oxygen
 *    derives from the carbon now — and swapped `co2PerPhotosynthesis` /
 *    `co2PerRespiration` for `co2PerRateUnit`, mg of CO2 per rate unit where
 *    the pair held mg/L, 0.5 against 30. A v5 session parses, and the first
 *    tick with a plant in it multiplies a rate by the key it does not carry:
 *    every gas figure a run reads off it is `NaN`.
 * v5 made light PAR, not watts: `Light.wattage` became `Light.par` — the
 *    fixture's rated PAR at the water surface — `Resources.light` and the
 *    history snapshots recording it hold PAR at the substrate rather than a
 *    watt count, and `TunableConfig` gained an `optics` section carrying the
 *    water column's attenuation coefficient. A v4 session parses, and runs
 *    fine while the photoperiod is off; the first lit tick reads an
 *    attenuation off the `optics` it does not have and throws.
 * v4 put the tank's randomness on the state: `SimulationState` gains
 *    `rng: { seed, counter }`, the seed and stream position every draw comes
 *    off. A v3 session parses but carries no stream, so the first fish it
 *    stocks or breeds crashes on the missing field.
 * v3 made fish flow tolerance a turnover: `FishSpeciesData.maxFlow` (L/h)
 *    became `maxTurnover` (tank volumes/h), and the `livestock` config a
 *    session carries was redenominated with it — `flowStressSeverity` is
 *    %/h per turnover-unit, 0.3, where v2 stored 0.01 %/h per L/h. The
 *    shape still parses, so nothing downstream would notice: a v2 session
 *    would go on charging a thirtieth of every flow stressor in every run.
 * v2 added `Fish.stage` + `state.clutches` (breeding) and the saturating
 *    surplus bank.
 */
export const SESSION_VERSION = STATE_VERSION;
export const DEFAULT_SESSION_PATH = resolve(process.cwd(), '.simstate/current.json');

export interface Session {
  version: number;
  createdAt: string;
  name?: string;
  config: TunableConfig;
  state: SimulationState;
  history: HistorySnapshot[];
}

export interface LoadOptions {
  path?: string;
}

export function sessionPath(path?: string): string {
  return path ?? DEFAULT_SESSION_PATH;
}

export function hasSession(path?: string): boolean {
  return existsSync(sessionPath(path));
}

export function loadSession(options: LoadOptions = {}): Session {
  const file = sessionPath(options.path);
  if (!existsSync(file)) {
    throw new Error(
      `No session found at ${file}. Run "sim new --preset=<id>" first.`
    );
  }
  const raw = readFileSync(file, 'utf8');
  const parsed = JSON.parse(raw) as Session;
  if (parsed.version !== SESSION_VERSION) {
    throw new Error(
      `Unsupported session version ${parsed.version} (expected ${SESSION_VERSION}).`
    );
  }
  return {
    ...parsed,
    state: { ...parsed.state, clutches: clutchesWithMothers(parsed.state.clutches, parsed.state.fish) },
  };
}

export function saveSession(session: Session, options: LoadOptions = {}): void {
  const file = sessionPath(options.path);
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(session, null, 2), 'utf8');
  renameSync(tmp, file);
}

export function createSession(
  state: SimulationState,
  config: TunableConfig = DEFAULT_CONFIG,
  name?: string
): Session {
  return {
    version: SESSION_VERSION,
    createdAt: new Date().toISOString(),
    name,
    config,
    state,
    history: [],
  };
}
