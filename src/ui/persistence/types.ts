/**
 * Types for the persistence system.
 * Defines the structure of data saved to localStorage.
 */

import type {
  Tank,
  Resources,
  Environment,
  Equipment,
  Plant,
  Fish,
  Clutch,
  Colony,
  Blooms,
  AlertState,
} from '../../simulation/state.js';
import type { PresetId } from '../../presets/authoring.js';
import type { RngState } from '../../simulation/core/rng.js';
import type { VerbId, VerbSettings } from '../actions/verbs.js';
import type { SpeedPreset } from '../run/speed.js';
import type { TunableConfig } from '../../simulation/config/index.js';

/**
 * Schema version for persisted state.
 * Increment this when the structure changes in a breaking way.
 * On version mismatch, stored data is discarded.
 *
 * v45: Every tank starts new. The simulation drops the `seed` its hour-zero
 *      stocks came from, and `currentPreset` is one of the grown presets' ids.
 * v44: A bloom's tissue is the mass its light reads. `OpticsConfig` trades
 *      `algaeAttenuationPerCm` and `algaeCoatOpticalDepth` for
 *      `algaeAbsorption`, and `WaterChemistryConfig` gains
 *      `calcitePrecipitationRate` and `calciteGrowthShare`. A v43 bloom's grams read 15–18 times the
 *      coverage they were saved at.
 * v43: Snails and shrimp are colonies. State gains `colonies`, each a species'
 *      pooled budget, gut, condition and toxin loads, and `LivestockConfig`
 *      gains `shellStressSeverity`, `maxSheddingRate`, `fryHiding` and
 *      `colonyHiding`.
 * v42: Gas exchange is one rate. `Resources` trades the `aeration` flag for
 *      `airFlow`, L/h, `Environment` gains `roomCo2`, and `GasExchangeConfig`
 *      trades its saturation line, flow clamps and aeration multipliers for
 *      `stillFilm`, `briskFilm`, `briskTurnover` and `bubbleTransfer`.
 *      CO₂ is a toxin a fish loads: `Fish.load` and `LivestockConfig.loadRate`
 *      gain `co2`, and `LivestockConfig` gains `co2StressSeverity`.
 *      Evaporation is a surface flux: `Environment` gains `roomHumidity`, and
 *      `EvaporationConfig` trades both its fields for `airTransfer`.
 *      A brood buffer holds grams of egg, κ_R already taken out of them, and
 *      an egg burns its content down as `Clutch.development` rises.
 *      `LivestockConfig` gains `femaleBufferTurnover`.
 * v41: The nitrifiers live where they sit. `Resources` trades `aob` and `nob`
 *      for a pair each on the open surfaces, in the bed and on the media —
 *      `surfaceAob`, `bedAob`, `mediaAob` and their `Nob` — and `surface`
 *      counts glass and hardscape alone. `NitrogenCycleConfig` gains
 *      `anoxicDeathRate`, `detachmentRate`, `survivalOxygenHalfSaturation`,
 *      `bacteriaOxygenDemand`, `stillFilm`, `briskFilm`, `briskTurnover`,
 *      `porewaterExchange` and `nobAmmoniaInhibition`.
 * v40: The ammonia-oxidisers feed on free NH₃:
 *      `NitrogenCycleConfig.aobAmmoniaHalfSaturation` is ppm of it rather
 *      than of total ammonia. `Resources.kh` is signed.
 *      `WaterChemistryConfig` trades `aquaSoilKhUptake` for
 *      `aquaSoilExchangeRate` and `aquaSoilHalfLoadHardness`, and gains
 *      `tanninPka`.
 * v39: Every rate is quoted at 20 °C. `DecompositionConfig` and
 *      `NitrogenCycleConfig` drop `referenceTemp`, `PlantsConfig` drops
 *      `paceReferenceTemp`, and the rates each paced are its 20 °C ones; the
 *      first two drop `q10` as well.
 *      Temperature harms a fish and a flora through its budget:
 *      `LivestockConfig` drops `temperatureStressSeverity`, and `PlantsConfig`
 *      that, `temperatureBenefitPeak` and `paceQ10`.
 *      `Clutch.eggs` is a whole count, at least 1.
 * v38: Organic matter has a composition. `Organics` gains `carbon`, grams of
 *      it; `Resources.food` and `Fish.gut` become organics, food at the recipe
 *      it was fed at. `TunableConfig` trades `decay` for `decomposition`;
 *      `NitrogenCycleConfig` drops `wasteConversionRate`, and
 *      `LivestockConfig` trades `oxygenPerGramBurned` and
 *      `respiratoryQuotient` for `foodCarbonFraction`.
 * v37: A fish carries its toxin loads. `Fish` gains `load` — free NH₃,
 *      nitrite and nitrate in ppm — and `LivestockConfig` gains `loadRate`
 *      and `loadAssimilationSeverity`.
 * v36: Organic pools carry their content, and the flora run on energy budgets.
 *      `Resources.waste` and `Substrate.organicReserve` become
 *      `{ grams, nutrients }` — the grams and the mg of each nutrient inside
 *      them. `Plant` trades `size` and `surplus`, and `AlgaeState` `mass` and
 *      `surplus`, for `budget` — structure, reserve, offshoot buffer and stores
 *      — and `Fish.deb` becomes `Fish.budget`. `PlantsConfig` drops the bank's
 *      `growthDrawRate`, `healingDrawRate`, `sizePerSurplus` and `surplusCap`,
 *      and `tissuePerSize`; gains `somaShare`, `growthEfficiency`,
 *      `reserveCapacity`, `storeFillDays`, `quotaMin`, `quotaMax`,
 *      `healingRate` and `healingCost`; and `lightStarvationSeverity`,
 *      `sufficiencyEdge`, `respirationOxygenHalfSaturation`, `respirationQ10`
 *      and `respirationReferenceTemp` become `starvationSeverity`, `droopEdge`,
 *      `oxygenHalfSaturation`, `paceQ10` and `paceReferenceTemp`. The blooms
 *      shade by their coverage: `OpticsConfig` trades `algaeAttenuationPerGram`
 *      for `algaeAttenuationPerCm` and `algaeCoatOpticalDepth`.
 * v35: A fish runs on its energy budget. `Fish` trades `mass`, `surplus` and
 *      `ovary` for `deb` — structure, reserve, maturity, brood buffer, wear
 *      and hazard — `survival` and `survivalDraw`. `LivestockConfig` drops the
 *      gut, bank, growth, brood, wear and healing-taper knobs and the Q10, and
 *      gains `oxygenPerGramBurned`, `starvationSeverity`, `hazardSeverity`,
 *      `healingRate`, `healingCost` and `maleBufferTurnover`;
 *      `respirationOxygenHalfSaturation` becomes `oxygenHalfSaturation`.
 * v34: Feeding runs through a gut. `Fish.satiation` becomes `Fish.gut`,
 *      grams of food in it; `LivestockConfig` drops `baseFoodRate`,
 *      `satiationDecayRate` and the eight satiation band knobs, and gains
 *      `gutCapacity`, `digestionRate`, `metabolicQ10`,
 *      `metabolicReferenceTemp`, `maintenanceRation` and `hungerSeverity`.
 *      `Equipment` gains `autoFeeder`, and `AutoDoser.schedule` becomes
 *      `startHour`. Fish grow on their banks: `Fish.stage` goes, and
 *      `LivestockConfig` gains `growthDrawRate`, `growthPerSurplus` and
 *      `broodCost`. A `Clutch` is a stock: `eggs` and `development` replace
 *      `eggCount` and `laidTick`, a carried one names its `motherId`, and
 *      `LivestockConfig` gains `eggSensitivity`, `eggPredationRate`,
 *      `predationRate` and `preyVulnerabilityExponent`. Old age is wear:
 *      `ageStressSeverity` gives way to `wearAtLifespan`,
 *      `wearDoublingShare` and `healingHalvingShare`. A fish is made of what
 *      it ate: `deathDecayFactor` gives way to `bodyOrganicShare` and
 *      `growthEfficiency`, and `gillNFraction` becomes `assimilatedFraction`.
 *      Metabolism scales with mass: `massScalingExponent`. A female
 *      builds her eggs from her food: `Fish.ovary`.
 * v33: Algae runs on the plants' vitality model, as two kinds. `state.algae`
 *      holds a bloom per kind — `greenWater` and `film` — and `AlgaeState`
 *      gains `condition`; `AlgaeConfig` replaces `AlgaeVitalityConfig`,
 *      keeping only `allelopathySeverity` — what a bloom is lives in its
 *      kind's traits. Plants and blooms take nitrogen as ammonia before
 *      nitrate, so `NutrientsConfig.halfSaturation` gains `ammonia`. The
 *      blooms shade through light: `OpticsConfig` gains
 *      `algaeAttenuationPerGram`, `PlantsConfig` drops `algaeShadingSeverity`
 *      and `algaeShadingThreshold`, and `AlertState` trades `highAlgae` for a
 *      flag per kind. A v32 save carries one bloom with no condition and
 *      algae, nutrients, optics and plants sections the strict schema
 *      refuses.
 * v32: One plant death, at condition 0. `PlantsConfig` drops
 *      `deathSizeThreshold` and renames `wastePerSize` to `tissuePerSize`;
 *      the least a plant is planted or trimmed to is the engine's
 *      `MIN_PLANTABLE_SIZE`. `NutrientsConfig` drops
 *      `uptakePerRateUnit` and gains `rootTab` and `bedLeakRate`; `Substrate`
 *      gains `nutrients`, the bed's store; the verb settings gain `rootTab`.
 * v31: Plants are sized and lit at their own height, and propagate. `Plant.size`
 *      is the share of one full unit of its growth form, 0–100, and `Plant`
 *      gains `parentId`, `familyId`, `age` and `vigour`; `OpticsConfig` gains
 *      `leafAttenuationPerLai`, the canopy's extinction, and
 *      `deathSizeThreshold` drops to 1. Plant income runs on nutrient
 *      sufficiency: `PlantsConfig` drops `nutrientBenefitPeak`, gains
 *      `sufficiencyEdge`, and folds `wastePerShedSize` / `wastePerPlantDeath`
 *      into `wastePerSize`. `PersistedUI` gains `speed`, so the run carries on
 *      at the pace it was left at. A v30 save carries plants past 100, no
 *      lineage and no leaf attenuation for the canopy to read.
 * v30: One vitality model. `Resources` gains `lightByHour`, the 24-hour PAR
 *      history the daily light integral reads. `PlantsConfig` drops
 *      `upkeepCost`, `upkeepReserveHours`, `lightInsufficientSeverity` and
 *      `deathConditionThreshold`, swaps the nutrient-toxicity pair for
 *      `nitrateStressSeverity` / `nitrateEdge` on log dose, and gains
 *      `lightStarvationSeverity` and `healingDrawRate`; `LivestockConfig`
 *      gains `healingDrawRate`.
 * v29: Plant nutrition saturates. `NutrientsConfig` swaps the optimal ppm, the
 *      demand multipliers and `phosphatePerDecay` for `uptakePerRateUnit`,
 *      `halfSaturation`, per-tier `demand` vectors and `foodMineralContent`;
 *      `PlantsConfig` drops `nutrientsPerPhotosynthesis` and `optimalNitrate`;
 *      `NitrogenCycleConfig` drops `wasteToAmmoniaRatio`;
 *      `AlgaeVitalityConfig` gains `referenceNitratePpm` and
 *      `referencePhosphatePpm`. `LivestockConfig` drops
 *      `nitrateStressThreshold` and `oxygenStressThreshold` for the shared
 *      tolerance edges, and `basalAmmoniaRate`.
 * v28: Nitrifiers seed continuously. `NitrogenCycleConfig` drops
 *      `aobSpawnThreshold`, `nobSpawnThreshold` and `inoculumPerLiter` and
 *      gains `seedingRate` (units per litre per tick). A v27 config carries
 *      three keys the strict schema refuses, and a refused section reverts
 *      every other one to its defaults. Waste settles into the bed:
 *      `DecayConfig` gains `wasteSettlingRate` and `settlingHalfTurnover`.
 *      Nitrifiers saturate on their substrate: `NitrogenCycleConfig` gains
 *      `aobAmmoniaHalfSaturation` and `nobNitriteHalfSaturation`.
 * v27: pH is derived from CO₂ and KH, not stored. `Resources` swaps `ph` for
 *      `kh` (alkalinity as mg of CaCO3) and gains `gh` (general hardness, the
 *      same unit), `Environment` swaps `tapWaterPH` for `tapKh` and gains
 *      `tapGh`, and the `ph` tunables section becomes `waterChemistry`;
 *      livestock and plants each gain `ghStressSeverity`. The scape's buffers
 *      run down: `Substrate` gains `khReserve` and each `HardscapeItem` its
 *      `tannins`. Plant carbon saturates: `optimalCo2` and
 *      `co2InsufficientSeverity` give way to three per-need CO₂
 *      half-saturations, and `temperature` gains `roomDailySwing` and
 *      `lightWarmingPerPar`. The simulation keeps the `seed` its hour-zero
 *      stocks came from.
 *
 * v26: The spine remembers whether it was showing its tracks. `PersistedUI`
 *      gains `spineOpen`, beside the `tunablesOpen` it mirrors. A v25 save
 *      has no `spineOpen`, and the strict schema refuses the UI section
 *      without it.
 *
 * v25: The keeper's own amounts outlive a reload. `PersistedUI` gains `acts` —
 *      the amount each settable verb is standing on and the verb the Act
 *      button is named for — so a keeper who always feeds 1 g is not back at
 *      0.5 g after a refresh. A v24 save has no `acts`, and the strict schema
 *      refuses the UI section without it.
 *
 * v24: The maintenance term got one name and lost the multiple that stood on
 *      top of it. `PlantsConfig`'s `maintenanceCost` became `upkeepCost` and
 *      `starvationReserveHours` became `upkeepReserveHours`, and
 *      `starvationMultiplier` went — shedding reads the unpaid share of the
 *      bill itself, so there is nothing left for a multiple to scale. A v23
 *      save carries the two old names and the deleted key, and the strict
 *      schema would otherwise revert every tuned constant to defaults behind a
 *      console warning rather than announcing itself.
 *
 * v23: Darkness costs a plant, and it is paid in tissue. `PlantsConfig` gains
 *      three keys — the always-on `maintenanceCost` (v24's `upkeepCost`), the
 *      `starvationReserveHours` (v24's `upkeepReserveHours`) that says how much
 *      of the bank is held back to pay it, and the `starvationMultiplier` an
 *      empty bank cost on top — and drops two:
 *      `lightBenefitPeak`, because light is no longer a channel of its own but
 *      the term the other four are multiplied by (so those four move
 *      0.1 → 0.125 to hold the same 0.5 %/h budget), and
 *      `sheddingConditionThreshold`, because shedding reads the share of its
 *      upkeep a plant failed to pay and there is no threshold left to cross.
 *      `maxSheddingRate` is redenominated with it, against a bill rather than
 *      against condition 0. A v22 config carries the two dropped keys and is
 *      missing the three new ones, and the strict schema refuses that section;
 *      a refused section reverts every other one to its defaults.
 * v22: Growth draws a share of the bank instead of a flat ceiling.
 *      `PlantsConfig` swaps `plantGrowthPerTickCap` (surplus units per tick)
 *      for `growthDrawRate` (share of the bank per lit hour), and only the
 *      units that became size leave the bank. A v21 config carries a key the
 *      strict schema refuses, and a refused section reverts every other one to
 *      its defaults; read as a rate, its 2.0 would empty the bank every lit
 *      hour a plant had room to grow in.
 * v21: Photosynthesis reads the intensity. `PlantsConfig` gains
 *      `saturationIrradianceFactor`, the multiple of a species' band low at
 *      which it saturates, and both light channels — the photosynthetic rate
 *      and the vitality benefit — run through it. A v20 config is missing it,
 *      and the strict schema refuses that section; a refused section reverts
 *      every other one to its defaults.
 * v20: Every oxygen consumer saturates against the oxygen it is drawing from,
 *      and each carries the half-saturation constant it does so at:
 *      `DecayConfig` gains `oxygenHalfSaturation`, `PlantsConfig` and
 *      `LivestockConfig` gain `respirationOxygenHalfSaturation`, and
 *      `NitrogenCycleConfig` gains `aobOxygenHalfSaturation` /
 *      `nobOxygenHalfSaturation`. A v19 config is missing all five, and the
 *      strict schema refuses those sections; a refused section reverts every
 *      other one to its defaults.
 * v19: The plant gas yields collapse onto one constant, and it changes unit.
 *      `PlantsConfig` drops `o2PerPhotosynthesis` and `o2PerRespiration` —
 *      oxygen derives from the carbon at `CO2_TO_O2_MASS_RATIO` — and replaces
 *      `co2PerPhotosynthesis` / `co2PerRespiration` with a single
 *      `co2PerRateUnit` holding a mass rather than a concentration: mg of CO2
 *      per rate unit where the pair held mg/L, so the shipped value moves
 *      0.5 → 30. A v18 config carries four keys the strict schema refuses, and
 *      a refused config section reverts *every* other section to its defaults;
 *      were the stored 0.5 read as a v19 number it would be a planting fixing
 *      a sixtieth of the carbon it should.
 * v18: Light is PAR, not watts. `Light.wattage` becomes `Light.par` — the
 *      fixture's rated PAR at the water surface — and `Resources.light`
 *      holds PAR at the substrate rather than a raw watt count, so the
 *      species bands, the plant light severities and the algae excess-light
 *      threshold are all redenominated with it. `TunableConfig` gains an
 *      `optics` section carrying the water column's attenuation coefficient.
 *      A v17 tank read as v18 would take a 200 W fixture's number for
 *      200 PAR — brighter than the 150 at the top of the catalog.
 * v17: The tank carries its own randomness. `SimulationState` gains
 *      `rng: { seed, counter }` — the seed and stream position every draw
 *      comes off — and organism ids are cut from that counter rather than
 *      the clock. A v16 tank has no stream to resume, and its ids belong to
 *      a scheme the counter would start colliding with the moment the tank
 *      bred again.
 * v16: Fish flow tolerance is a turnover. `FishSpeciesData.maxFlow`
 *      (absolute L/h) becomes `maxTurnover` (tank volumes/h), and
 *      `LivestockConfig.flowStressSeverity` is redenominated with it —
 *      %/h per turnover-unit above tolerance rather than per L/h, so
 *      the shipped default moves 0.01 → 0.3. A v15 severity read as a
 *      v16 one is a 30× understatement of every flow stressor, so a
 *      saved tank would quietly stop reporting a powerhead that is
 *      drowning its fish.
 * v15: Nitrogen-cycle throughput per bacterium. `NitrogenCycleConfig`
 *      swaps `spawnAmount` for `inoculumPerLiter` (bacteria units the
 *      tank is seeded with per litre) and gains the `q10` /
 *      `referenceTemp` pair that scales nitrification with water
 *      temperature, and `Resources.aob` / `.nob` are
 *      redenominated in units of 10⁶ cells — a colony that read 192
 *      under v14 reads six figures under v15. A v14 colony loaded
 *      against v15 constants would be a biofilter roughly 1/50th the
 *      size the tank needs, so the tank would silently poison itself.
 *      Per project policy this is a breaking save format change with no
 *      migration shim — stored sessions are discarded on version
 *      mismatch.
 * v14: Substrate organic leaching. `Substrate` gains `organicReserve`
 *      (grams of organic matter left in the bed) and `DecayConfig`
 *      swaps `ambientWaste` for `substrateLeachRate`. Per project
 *      policy this is a breaking save format change with no migration
 *      shim — stored sessions are discarded on version mismatch.
 * v13: Two additions on the same version bump (unshipped, no migration):
 *      (a) every organism config gains a `surplusCap` knob (the
 *      saturation cap for the vitality surplus reserve buffer):
 *      `LivestockConfig`, `PlantsConfig`, and `AlgaeVitalityConfig` each
 *      add the required field, defaulting to `SURPLUS_CAP_DEFAULT`;
 *      (b) the fish reproduction system — `Fish` gains a `stage`
 *      ('fry' | 'adult') field, and the simulation gains a top-level
 *      `clutches: Clutch[]` array of unhatched egg batches. Per project
 *      policy this is a breaking save format change with no migration
 *      shim — stored sessions are discarded on version mismatch.
 * v12: Algae promoted from `Resources.algae: number` to a top-level
 *      `state.algae: { mass, surplus }` population. The Resources
 *      schema drops the `algae` field and the simulation gains an
 *      `AlgaeState` entry. `TunableConfig.algae` swaps the
 *      Michaelis–Menten growth knobs (`maxGrowthRate`,
 *      `halfSaturation`, `algaeCap`) for population knobs
 *      (`hardiness`, plant-suppression / weakness thresholds, the
 *      benefit peaks for excess light / nutrients / deficiency /
 *      low plant power, and the growth knobs
 *      `algaeGrowthPerTickCap`, `massPerSurplus`). Per project
 *      policy this is a breaking save format change with no migration
 *      shim — stored sessions are discarded on version mismatch.
 * v11: `Fish.hunger` (0=full, 100=starving) renamed and inverted to
 *      `Fish.satiation` (0=starving, 100=stuffed). `LivestockConfig`
 *      drops `hungerIncreaseRate` for `satiationDecayRate` (same
 *      magnitude, opposite direction). Old hunger band-edge knobs
 *      (`hungerStressThreshold`, `hungerStressSeverity`,
 *      `hungerBenefitPeak`, `hungerBenefitFullThreshold`) are replaced
 *      with the eight `satiation*` band-edge knobs that drive the
 *      five-band model. Per project policy this is a breaking save
 *      format change with no migration shim — stored sessions are
 *      discarded on version mismatch.
 * v10: `Plant` gains `surplus` field (banked vitality surplus, drives
 *      growth and future propagation). `PlantsConfig` drops the
 *      photosynthesis-driven growth knobs (`biomassPerPhotosynthesis`,
 *      `sizePerBiomass`, `overgrowthPenaltyScale`, `wastePerExcessSize`)
 *      and gains the surplus-driven growth knobs
 *      (`plantGrowthPerTickCap`, `sizePerSurplus`).
 * v9: `LivestockConfig.oldAgeDeathChance` removed (probabilistic
 *     old-age cliff replaced by a smooth vitality stressor). New
 *     `LivestockConfig.ageStressSeverity` for the smooth path.
 * v8: Plant lifecycle knobs (`sheddingConditionThreshold`,
 *     `maxSheddingRate`, `wastePerShedSize`, `deathConditionThreshold`,
 *     `deathSizeThreshold`, `wastePerPlantDeath`) move from
 *     `NutrientsConfig` to `PlantsConfig` — alongside the rest of the
 *     plant-lifecycle calibration.
 * v7: `LivestockConfig` gains stressor activation thresholds
 *     (nitrate / oxygen / hunger / water level) and vitality benefit
 *     peaks (pH / hunger / hunger-full / oxygen / plant / plant
 *     saturation point) — knobs that were previously hardcoded
 *     constants in `fish-health.ts`. (The hunger knobs listed here
 *     were superseded by the satiation band knobs in v11.)
 * v6: Fish gains `surplus` (vitality overflow store). Plant condition
 *     semantics also change (driven by stressors + benefits, not raw
 *     nutrient sufficiency) but its persisted shape is identical, so
 *     the bump is purely the new Fish field.
 */
export const PERSISTENCE_VERSION = 45;

/**
 * Storage key for the unified persisted state.
 */
export const STORAGE_KEY = 'aquarium-state';

/**
 * Simulation state subset that gets persisted.
 * Logs are NOT persisted - they start fresh each session.
 */
export interface PersistedSimulation {
  tick: number;
  tank: Tank;
  resources: Resources;
  environment: Environment;
  equipment: Equipment;
  plants: Plant[];
  fish: Fish[];
  colonies: Colony[];
  clutches: Clutch[];
  algae: Blooms;
  rng: RngState;
  alertState: AlertState;
  /** The preset it was opened from, whose keeper runs it forward */
  currentPreset: PresetId;
}

/**
 * UI preferences that get persisted.
 */
export interface PersistedUI {
  units: 'metric' | 'imperial';
  tunablesOpen: boolean;
  /** Whether the timeline spine is expanded to its tracks. */
  spineOpen: boolean;
  /** What the keeper has chosen but not yet done, and the verb Act is named for. */
  acts: { settings: VerbSettings; promoted: VerbId | null };
  speed: SpeedPreset;
}

/**
 * Complete persisted state structure.
 */
export interface PersistedState {
  version: number;
  simulation: PersistedSimulation;
  tunableConfig: TunableConfig;
  ui: PersistedUI;
}
