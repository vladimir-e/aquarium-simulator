/**
 * The engine's public entry: what a host needs to keep a tank, and nothing it
 * is worked out by.
 */

// The tank and its hour
export { createSimulation, type SimulationConfig } from './create-simulation.js';
export { STATE_VERSION } from './tank/state.js';
export { floorPar, tankConditions } from './hour/conditions.js';
export { runHour, tick, type Hour } from './hour/tick.js';
export { HOURS_PER_DAY, getHourOfDay } from './base/clock.js';

// Acts, and the checks made before them
export { applyAction } from './actions/index.js';
export { DEVICES, ROOM, TAP, type Dial } from './actions/dials.js';
export { andThen, faultText, unmoved, type Acted } from './tank/effects.js';
export { isSameFault } from './tank/tank-log.js';
export { canDose, MAX_DOSE_ML } from './actions/dose.js';
export { canRootTab, MAX_ROOT_TABS } from './actions/root-tab.js';
export { canAddPlant, checkPlantFootprint } from './actions/plant-management.js';
export { canAddFish, checkFishCapacity } from './actions/fish-management.js';
export { canTrimPlants } from './actions/trim-plants.js';
export { onTheGlass } from './actions/scrub-algae.js';
export { isRinseWater } from './actions/filter-media.js';
export { isPlantableSize, MIN_PLANTABLE_SIZE } from './flora/plants/create-plant.js';
export { isStockableSize, MAX_STOCKED_SIZE, shopSize, unstockableSizeMessage } from './livestock/create-fish.js';
export { calculateHardscapeSlots } from './equipment/hardscape.js';
export { isValidSchedule } from './base/schedule.js';

// Catalogs: species
export { FISH_SPECIES_DATA, grownLength, grownMass, lifespan, maturityAge } from './livestock/species.js';
export { animalLength, COLONY_SPECIES, COLONY_SPECIES_DATA, isColonySpecies } from './livestock/colonies/species.js';
export { GROWTH_FORMS, growthFormOf, PLANT_SPECIES_DATA, plantTraits } from './flora/plants/species.js';
export { ALGAE, ALGAE_KINDS } from './flora/algae/traits.js';
export { NITRIFIER_TRAITS } from './microbes/nitrifiers.js';

// Catalogs: devices, the bed and the scape
export { FILTER_SPECS, FILTER_SURFACE, FILTER_TYPES } from './equipment/filter.js';
export { POWERHEAD_FLOW_LPH, POWERHEAD_FLOW_RATES } from './equipment/powerhead.js';
export { HEATER_WATTAGE_OPTIONS } from './equipment/heater.js';
export { LIGHT_PAR_OPTIONS } from './equipment/light.js';
export { BUBBLE_RATE_OPTIONS } from './equipment/co2-generator.js';
export { AIR_PUMP_SPEC } from './equipment/air-pump.js';
export { DOSE_AMOUNT_OPTIONS } from './equipment/auto-doser.js';
export { MAX_FEED_G, MIN_FEED_G } from './equipment/auto-feeder.js';
export { LID_TRANSMISSION } from './water/evaporation.js';
export {
  SUBSTRATE_HARDNESS_SITES_PER_LITER,
  SUBSTRATE_NUTRIENTS_PER_LITER,
  SUBSTRATE_ORGANIC_PER_LITER,
  SUBSTRATE_PHOSPHATE_SITES_PER_LITER,
  SUBSTRATE_SURFACE_PER_LITER,
} from './equipment/substrate.js';
export { HARDSCAPE_SURFACE, HARDSCAPE_TANNINS } from './equipment/hardscape.js';

// Catalogs: stocks and causes
export { AMMONIA_OXIDISERS, COLONY_KEYS, ORGANIC_POOLS, STOCK_KEYS, STOCKS } from './tank/resources/index.js';
export { FORMS_OF, NUTRIENTS } from './base/nutrients.js';
export { CAUSES } from './tank/causes.js';

// Constants a host reads: the lines harm and alerts start at, and what a keeper puts in
export { CO2_EDGE, OXYGEN_COMFORT, OXYGEN_EDGE } from './livestock/tolerance.js';
export { WATER_LEVEL_STRESS_THRESHOLD } from './livestock/animal-health.js';
export { HEALTHY_CONDITION } from './organism/vitality.js';
export { CARE_SHEET_PHOTOPERIOD } from './flora/flora.js';
export { DROOP_EDGE } from './flora/flora-vitality.js';
export { BLOOM_COVERAGE_LINE } from './alerts/bloom.js';
export { BODY_LINE } from './alerts/dead-body.js';
export { BACTERIA_PER_CM2 } from './microbes/nitrifiers.js';
export { FOOD_RECIPE } from './base/organics.js';
export { ROOT_TAB } from './actions/root-tab.js';

// Units and conversions
export { LITERS_PER_GALLON, toCelsius, toFahrenheit } from './base/units.js';
export { MG_PER_G, MW_N, MW_NH3, MW_NO2, MW_NO3 } from './base/chemistry.js';
export { getDgh, getDkh, getGhMass, getKhMass, getMassFromPpm, getPpm, kitDkh } from './tank/resources/index.js';

// Figures off a tank: the water
export { guildIn, guildPopulation, kindPopulation, stockHeld } from './tank/resources/index.js';
export { calciteSaturation, getPh, inorganicCarbon, usableCarbon } from './base/carbonate.js';
export { freeAmmoniaPpm, unionizedAmmoniaFraction } from './base/acid-base.js';
export { nitrifyAtRest, nitrifyTank } from './microbes/index.js';
export { SECOND_STEP } from './microbes/nitrifier-pace.js';
export { lostShare, poolShares } from './microbes/decomposition.js';
export { calculateEvaporationRatePerDay } from './water/evaporation.js';
export { alertLines } from './livestock/tolerance.js';

// Figures off a tank: its equipment and its light
export { calculateTankHeight } from './base/geometry.js';
export { isPowered } from './equipment/power.js';
export { filterFlow, getFilterFlow } from './equipment/filter.js';
export { calculateParAtDepth, dailyLightIntegral, getLightOutput } from './equipment/light.js';
export { hardnessSites } from './equipment/substrate.js';
export { colonisableSurface } from './equipment/surface.js';

// Figures off a tank: plants and the blooms
export { floorCover, floorLight, floorShade, isOvergrown, plantHeight, sizeOf } from './flora/plants/canopy.js';
export { offshootShare } from './flora/plants/create-plant.js';
export { plantNitrateEdge } from './flora/flora-vitality.js';
export { plantParams, unitParams } from './flora/params.js';
export { dailyLightEdge, floraPace } from './flora/flora.js';
export { droopLimits, fillAtDroop, scaleFlora, storeFill, storeGap } from './flora/flora-budget.js';
export { mapNutrients } from './base/nutrients.js';
export { formShares, nutrientsIn, plantFeeder, poolDraws, tankPools } from './flora/nutrients.js';
export { plantFixer } from './flora/photosynthesis.js';
export { bloomCoverage, bloomShows } from './flora/algae/habitat.js';

// Figures off a tank: fish and colonies
export { countFry, fishLength, fishLifeStage, fishMass, fishParams, fishSize, frySize, worthInFish } from './livestock/fish-body.js';
export { totalFishMass } from './actions/fish-management.js';
export { mature } from './livestock/deb.js';
export { wellFed } from './organism/reserve.js';
export { dayOfFood, gutCapacity } from './livestock/digestion.js';
export { fishPaceIn } from './livestock/metabolism.js';
export { fishHardiness, oxygenEdge, toxinEdges } from './livestock/tolerance.js';
export { toleranceFactor } from './organism/vitality.js';
export { preyVulnerability } from './livestock/predation.js';
export { clutchesWithMothers } from './livestock/clutch.js';
export { colonyHabitat, colonyMass, habitatFill, headCount } from './livestock/colonies/body.js';
export { colonyGutCapacity } from './livestock/colonies/hour.js';
export { colonyParams } from './livestock/colonies/species.js';

// The log, read in the host's units
export { logText } from './tank/logging.js';
export type { DeviceSet, LogEntry, LogEvent, LogQuantity, LogSeverity, LogText, PowerChange, QuantityFormat } from './tank/logging.js';

// Types: the state
export type {
  AlertState,
  AlgaeState,
  Blooms,
  Clutch,
  Colony,
  DebState,
  Environment,
  Fish,
  FloraState,
  Plant,
  Resources,
  SimulationState,
  Tank,
} from './tank/state.js';
export type {
  AirPump,
  AutoDoser,
  AutoFeeder,
  AutoTopOff,
  Co2Generator,
  DeviceId,
  DeviceSettings,
  Equipment,
  Filter,
  FilterType,
  Hardscape,
  HardscapeItem,
  HardscapeItemSpec,
  HardscapeType,
  Heater,
  Lid,
  LidType,
  Light,
  Powered,
  PoweredDevice,
  Powerhead,
  PowerheadFlowRate,
  Substrate,
  SubstrateType,
} from './tank/fittings.js';
export type { FilterSpec } from './equipment/filter.js';
export type { LightPar } from './equipment/light.js';
export type { BubbleRate } from './equipment/co2-generator.js';
export type { DoseAmount } from './equipment/auto-doser.js';
export type { DailySchedule } from './base/schedule.js';
export type { Death, DeathCause, Deaths, Harm, Mortal } from './tank/deaths.js';
export type { RngState } from './base/rng.js';
export type { Organics } from './base/organics.js';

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
  DoseAction,
  DoseAmmoniaAction,
  FeedAction,
  FilterCleanAction,
  LayBedAction,
  LiftHardscapeAction,
  MediaSwapAction,
  PlaceHardscapeAction,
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
export type { PlantFootprintResult } from './actions/plant-management.js';
export type { FishCapacityResult } from './actions/fish-management.js';

// Types: species, stocks and causes
export type { AlgaeKind, ColonySpecies, FishSex, FishSpecies, PlantSpecies } from './tank/species.js';
export type { BreedingMode, FishLifeStage, FishSpeciesData } from './livestock/species.js';
export type { ColonyFood, ColonySpeciesData } from './livestock/colonies/species.js';
export type { GrowthForm, GrowthFormData, PlantSpeciesData } from './flora/plants/species.js';
export type { Nutrient, NutrientForm, NutrientVector } from './base/nutrients.js';
export type { Toxin, ToxinVector } from './tank/toxins.js';
export type { Nitrifier, OrganicPool, OrganicStock, StockKey } from './tank/resources/index.js';
export type { Cause, Caused, LoneCause, PartOf } from './tank/causes.js';
export type { Effect, Fault } from './tank/effects.js';

// Types: what an hour reads back
export type { Conditions, PlantLight, TankLight } from './tank/conditions.js';
export type { VitalityResult } from './organism/vitality.js';
export type { CarbonFixer } from './flora/photosynthesis.js';
