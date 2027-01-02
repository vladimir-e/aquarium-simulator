/**
 * The engine's public entry: what a host needs to keep a tank, and nothing it
 * is worked out by.
 */

// The tank and its hour
export { createSimulation, type SimulationConfig } from './create-simulation.js';
export { STATE_VERSION } from './state.js';
export { floorPar, tankConditions } from './conditions.js';
export { runHour, tick, type Hour } from './tick.js';
export { HOURS_PER_DAY, getHourOfDay } from './core/clock.js';

// Acts, and the checks made before them
export { applyAction } from './actions/index.js';
export { DEVICES, ROOM, TAP, type Dial } from './actions/dials.js';
export { andThen, faultText, unmoved, type Acted } from './core/effects.js';
export { isSameFault } from './core/tank-log.js';
export { canDose, MAX_DOSE_ML } from './actions/dose.js';
export { canRootTab, MAX_ROOT_TABS } from './actions/root-tab.js';
export { canAddPlant, checkPlantFootprint } from './actions/plant-management.js';
export { canAddFish, checkFishCapacity } from './actions/fish-management.js';
export { canTrimPlants } from './actions/trim-plants.js';
export { onTheGlass } from './actions/scrub-algae.js';
export { isRinseWater } from './actions/filter-media.js';
export { isPlantableSize, MIN_PLANTABLE_SIZE } from './plants/create-plant.js';
export { isStockableSize, MAX_STOCKED_SIZE, shopSize, unstockableSizeMessage } from './livestock/create-fish.js';
export { calculateHardscapeSlots } from './equipment/hardscape.js';
export { isValidSchedule } from './core/schedule.js';

// Catalogs: species
export { FISH_SPECIES_DATA, grownLength, grownMass, lifespan, maturityAge } from './livestock/species.js';
export { animalLength, COLONY_SPECIES, COLONY_SPECIES_DATA, isColonySpecies } from './livestock/colonies/species.js';
export { GROWTH_FORMS, growthFormOf, PLANT_SPECIES_DATA, plantTraits } from './plants/species.js';
export { ALGAE, ALGAE_KINDS } from './algae/traits.js';
export { NITRIFIER_TRAITS } from './systems/nitrifiers.js';

// Catalogs: devices, the bed and the scape
export { FILTER_SPECS, FILTER_SURFACE, FILTER_TYPES } from './equipment/filter.js';
export { POWERHEAD_FLOW_LPH, POWERHEAD_FLOW_RATES } from './equipment/powerhead.js';
export { HEATER_WATTAGE_OPTIONS } from './equipment/heater.js';
export { LIGHT_PAR_OPTIONS } from './equipment/light.js';
export { BUBBLE_RATE_OPTIONS } from './equipment/co2-generator.js';
export { AIR_PUMP_SPEC } from './equipment/air-pump.js';
export { DOSE_AMOUNT_OPTIONS } from './equipment/auto-doser.js';
export { MAX_FEED_G, MIN_FEED_G } from './equipment/auto-feeder.js';
export { LID_TRANSMISSION } from './systems/evaporation.js';
export {
  SUBSTRATE_HARDNESS_SITES_PER_LITER,
  SUBSTRATE_NUTRIENTS_PER_LITER,
  SUBSTRATE_ORGANIC_PER_LITER,
  SUBSTRATE_PHOSPHATE_SITES_PER_LITER,
  SUBSTRATE_SURFACE_PER_LITER,
} from './equipment/substrate.js';
export { HARDSCAPE_SURFACE, HARDSCAPE_TANNINS } from './equipment/hardscape.js';

// Catalogs: stocks and causes
export { AMMONIA_OXIDISERS, COLONY_KEYS, ORGANIC_POOLS, STOCK_KEYS, STOCKS } from './resources/index.js';
export { FORMS_OF, NUTRIENTS } from './core/nutrients.js';
export { CAUSES } from './core/causes.js';

// Constants a host reads: the lines harm and alerts start at, and what a keeper puts in
export { CO2_EDGE, OXYGEN_COMFORT, OXYGEN_EDGE } from './livestock/tolerance.js';
export { WATER_LEVEL_STRESS_THRESHOLD } from './systems/animal-health.js';
export { HEALTHY_CONDITION } from './systems/vitality.js';
export { CARE_SHEET_PHOTOPERIOD } from './systems/flora.js';
export { DROOP_EDGE } from './systems/flora-vitality.js';
export { BLOOM_COVERAGE_LINE } from './alerts/bloom.js';
export { BODY_LINE } from './alerts/dead-body.js';
export { BACTERIA_PER_CM2 } from './systems/nitrifiers.js';
export { FOOD_RECIPE } from './core/organics.js';
export { ROOT_TAB } from './actions/root-tab.js';

// Units and conversions
export { LITERS_PER_GALLON, toCelsius, toFahrenheit } from './core/units.js';
export { MG_PER_G, MW_N, MW_NH3, MW_NO2, MW_NO3 } from './core/chemistry.js';
export { getDgh, getDkh, getGhMass, getKhMass, getMassFromPpm, getPpm, kitDkh } from './resources/index.js';

// Figures off a tank: the water
export { guildIn, guildPopulation, kindPopulation, stockHeld } from './resources/index.js';
export { calciteSaturation, getPh, inorganicCarbon, usableCarbon } from './core/carbonate.js';
export { freeAmmoniaPpm, unionizedAmmoniaFraction } from './core/acid-base.js';
export { nitrifyAtRest, nitrifyTank } from './systems/microbes.js';
export { SECOND_STEP } from './systems/nitrifier-pace.js';
export { lostShare, poolShares } from './systems/decomposition.js';
export { calculateEvaporationRatePerDay } from './systems/evaporation.js';
export { alertLines } from './livestock/tolerance.js';

// Figures off a tank: its equipment and its light
export { calculateTankHeight } from './core/geometry.js';
export { isPowered } from './equipment/power.js';
export { filterFlow, getFilterFlow } from './equipment/filter.js';
export { calculateParAtDepth, dailyLightIntegral, getLightOutput } from './equipment/light.js';
export { hardnessSites } from './equipment/substrate.js';
export { colonisableSurface } from './equipment/surface.js';

// Figures off a tank: plants and the blooms
export { floorCover, floorLight, floorShade, isOvergrown, plantHeight, sizeOf } from './plants/canopy.js';
export { offshootShare } from './plants/create-plant.js';
export { plantNitrateEdge } from './systems/flora-vitality.js';
export { plantParams, unitParams } from './flora/params.js';
export { dailyLightEdge, floraPace } from './systems/flora.js';
export { droopLimits, fillAtDroop, scaleFlora, storeFill, storeGap } from './systems/flora-budget.js';
export { mapNutrients } from './core/nutrients.js';
export { formShares, nutrientsIn, plantFeeder, poolDraws, tankPools } from './systems/nutrients.js';
export { plantFixer } from './systems/photosynthesis.js';
export { bloomCoverage, bloomShows } from './algae/habitat.js';

// Figures off a tank: fish and colonies
export { countFry, fishLength, fishLifeStage, fishMass, fishParams, fishSize, frySize, worthInFish } from './systems/fish-body.js';
export { totalFishMass } from './actions/fish-management.js';
export { mature } from './systems/deb.js';
export { wellFed } from './systems/reserve.js';
export { dayOfFood, gutCapacity } from './systems/digestion.js';
export { fishPaceIn } from './systems/metabolism.js';
export { fishHardiness, oxygenEdge, toxinEdges } from './livestock/tolerance.js';
export { toleranceFactor } from './systems/vitality.js';
export { preyVulnerability } from './systems/predation.js';
export { clutchesWithMothers } from './systems/clutch.js';
export { colonyHabitat, colonyMass, habitatFill, headCount } from './livestock/colonies/body.js';
export { colonyGutCapacity } from './livestock/colonies/hour.js';
export { colonyParams } from './livestock/colonies/species.js';

// The log, read in the host's units
export { logText } from './core/logging.js';
export type { LogEntry, LogEvent, LogQuantity, LogSeverity, LogText, QuantityFormat } from './core/logging.js';

// Types: the state
export type {
  AlertState,
  AlgaeState,
  AutoTopOff,
  Blooms,
  Clutch,
  Co2Generator,
  Colony,
  Environment,
  Equipment,
  Fish,
  Heater,
  Lid,
  LidType,
  Plant,
  Resources,
  SimulationState,
  Tank,
} from './state.js';
export type { Powered, PoweredDevice } from './equipment/power.js';
export type { Filter, FilterSpec, FilterType } from './equipment/filter.js';
export type { Powerhead, PowerheadFlowRate } from './equipment/powerhead.js';
export type { Light, LightPar } from './equipment/light.js';
export type { BubbleRate } from './equipment/co2-generator.js';
export type { AirPump } from './equipment/air-pump.js';
export type { AutoDoser, DoseAmount } from './equipment/auto-doser.js';
export type { AutoFeeder } from './equipment/auto-feeder.js';
export type { Substrate, SubstrateType } from './equipment/substrate.js';
export type { Hardscape, HardscapeItem, HardscapeItemSpec, HardscapeType } from './equipment/hardscape.js';
export type { DailySchedule } from './core/schedule.js';
export type { Death, DeathCause, Deaths, Harm, Mortal } from './core/deaths.js';
export type { RngState } from './core/rng.js';
export type { Organics } from './core/organics.js';
export type { DebState } from './systems/deb.js';
export type { FloraState } from './systems/flora-budget.js';

// Types: acts
export type {
  Action,
  ActionOutcome,
  ActionResult,
  ActionType,
  AddColonyAction,
  AddFishAction,
  AddPlantAction,
  CutPowerAction,
  DeviceSet,
  DoseAction,
  DoseAmmoniaAction,
  FeedAction,
  FilterCleanAction,
  LayBedAction,
  LiftHardscapeAction,
  MediaSwapAction,
  PlaceHardscapeAction,
  PowerChange,
  RemoveBodiesAction,
  RemoveColonyAction,
  RemoveFishAction,
  RemovePlantAction,
  ResetHardscapeAction,
  RinseWater,
  RootTabAction,
  ScrubAlgaeAction,
  SellFryAction,
  SetDeviceAction,
  SetLogLimitAction,
  SetRoomAction,
  SetTapAction,
  TopOffAction,
  TrimPlantsAction,
  WaterChangeAction,
} from './actions/types.js';
export type { DeviceId, DeviceSettings } from './actions/dials.js';
export type { PlantFootprintResult } from './actions/plant-management.js';
export type { FishCapacityResult } from './actions/fish-management.js';

// Types: species, stocks and causes
export type { BreedingMode, FishLifeStage, FishSex, FishSpecies, FishSpeciesData } from './livestock/species.js';
export type { ColonyFood, ColonySpecies, ColonySpeciesData } from './livestock/colonies/species.js';
export type { GrowthForm, GrowthFormData, PlantSpecies, PlantSpeciesData } from './plants/species.js';
export type { AlgaeKind } from './algae/traits.js';
export type { Nutrient, NutrientForm, NutrientVector } from './core/nutrients.js';
export type { Toxin, ToxinVector } from './livestock/toxins.js';
export type { Nitrifier, OrganicPool, OrganicStock, StockKey } from './resources/index.js';
export type { Cause, Caused, LoneCause, PartOf } from './core/causes.js';
export type { Effect, Fault } from './core/effects.js';

// Types: what an hour reads back
export type { Conditions, TankLight } from './conditions.js';
export type { VitalityResult } from './systems/vitality.js';
export type { PlantLight } from './plants/canopy.js';
export type { CarbonFixer } from './systems/photosynthesis.js';
