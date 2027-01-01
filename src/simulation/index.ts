/**
 * Simulation module - core simulation engine exports.
 */

export type {
  SimulationState,
  SimulationConfig,
  Tank,
  Resources,
  Environment,
  Heater,
  LidType,
  Lid,
  AutoTopOff,
  Co2Generator,
  Equipment,
  AlertState,
  Plant,
  Fish,
  Colony,
  Clutch,
  AlgaeState,
  Blooms,
} from './state.js';
export {
  STATE_VERSION,
  createSimulation,
  quietAlerts,
  calculateHardscapeSlots,
  DEFAULT_HEATER,
  DEFAULT_LID,
  DEFAULT_ATO,
  DEFAULT_LIGHT,
} from './state.js';
export { calculateTankHeight, calculateFloorArea, calculateTankGlassSurface } from './core/geometry.js';

// Logging
export type { LogEntry, LogSeverity, LogEvent, LogQuantity, LogText, QuantityFormat } from './core/logging.js';

// Randomness — the stream is the state's to advance, so only its shape is public.
export type { RngState } from './core/rng.js';

// Temperature
export { thermalPace, type ThermalPace, type ThermalParams } from './core/kinetics.js';

// Species
export type {
  PlantSpecies,
  PlantSpeciesData,
  NutrientDemand,
  GrowthForm,
  GrowthFormData,
} from './plants/species.js';
export {
  PLANT_SPECIES_DATA,
  GROWTH_FORMS,
  growthFormOf,
  plantTraits,
} from './plants/species.js';
export type {
  FishSpecies,
  FishSpeciesData,
  FishSex,
  FishLifeStage,
  BreedingMode,
  FishBreedingData,
  SpeciesBudget,
} from './livestock/species.js';
export { FISH_SPECIES_DATA, debParams, grownLength, grownMass, incubation, lifespan, maturityAge } from './livestock/species.js';
export {
  alertLines,
  FREE_AMMONIA_EDGE,
  NITRITE_EDGE,
  CO2_EDGE,
  NITRATE_EDGE,
  OXYGEN_EDGE,
  OXYGEN_COMFORT,
  fishHardiness,
  toxinEdges,
} from './livestock/tolerance.js';
export { toleranceFactor } from './livestock/lethal.js';

// Configuration
export type {
  TunableConfig,
  FertilizerFormula,
  Nutrient,
  NutrientVector,
  NutrientForm,
  FormVector,
  Toxin,
  ToxinVector,
} from './config/index.js';
export { DEFAULT_CONFIG, TOXINS, mapNutrients } from './config/index.js';

// Resources
export type { Nitrifier, ResourceDefinition, ResourceKey } from './resources/index.js';
export {
  AMMONIA_OXIDISERS,
  getPpm,
  getMassFromPpm,
  guildIn,
  guildPopulation,
  kindPopulation,
  getDkh,
  kitDkh,
  getKhMass,
  getDgh,
  getGhMass,
  ResourceRegistry,
  isOrganicPool,
  AllResources,
  TemperatureResource,
  WaterResource,
  SurfaceResource,
  FlowResource,
  LightResource,
  FoodResource,
  WasteResource,
  KhResource,
  GhResource,
  PhosphateResource,
  PotassiumResource,
  IronResource,
} from './resources/index.js';

// Schedule
export type { DailySchedule } from './core/schedule.js';
export { isScheduleActive, isValidSchedule, formatSchedule } from './core/schedule.js';

// Logging
export { celsius, coverage, createLog, grams, liters, logText, measured, metricQuantity } from './core/logging.js';

// Blending
export { addTapWater, blend } from './core/blending.js';

// Molecular weights, g/mol: what turns a mass of one nitrogen compound into its nitrogen
export { MW_N, MW_NH3, MW_NO2, MW_NO3 } from './core/chemistry.js';

// Carbonate chemistry
export { calciteSaturation, carbonatePh, getPh, inorganicCarbon, usableCarbon } from './core/carbonate.js';

export type { Effect, EffectPart, EffectTier } from './core/effects.js';
export { applyEffects, organicPool } from './core/effects.js';
export {
  NO_ORGANICS,
  addOrganics,
  atRecipe,
  foodRecipe,
  scaleOrganics,
  scarcest,
  type OrganicElement,
  type Organics,
  type RecipeConfig,
} from './core/organics.js';

export { raiseAlerts, runHour, tick, type Hour } from './tick.js';
export { HOURS_PER_DAY, getHourOfDay, getDayNumber } from './core/clock.js';

// Systems
export type { System } from './systems/index.js';
export {
  coreSystems,
  temperatureDriftSystem,
  evaporationSystem,
  microbialSystem,
  calculateTemperatureDrift,
  ambientTemperature,
  calculateEvaporation,
  calculateEvaporationRatePerDay,
  exchangeRates,
  gasSaturation,
  gasHours,
  hourEnd,
  surfaceExchange,
  carbonLeft,
  rotPace,
  poolShares,
  rotShare,
  lostShare,
  decompose,
  decomposePools,
  filterFlush,
  owedPaid,
  nitrifyAtRest,
  nitrifyTank,
  secondStep,
  unionizedAmmoniaFraction,
  type PoolShares,
  type PoolHour,
  type FilterFlush,
  type Nitrified,
  type CarbonHour,
  type GasHour,
  type GasHours,
  LID_TRANSMISSION,
} from './systems/index.js';

export { freeAmmoniaPpm } from './systems/nitrogen-cycle.js';

// Equipment
export {
  processEquipment,
  calculatePassiveResources,
  settlePassiveResources,
  calculateSurface,
  colonisableSurface,
  rescape,
  swapFilter,
  disturbBed,
  placeHardscape,
  liftHardscape,
  resetHardscape,
  heaterUpdate,
  applyHeaterStateChange,
  calculateHeatingRate,
  HEATER_WATTAGE_OPTIONS,
  atoUpdate,
  getFilterSurface,
  getFilterFlow,
  filterFlow,
  isFilterAirDriven,
  type FilterType,
  type Filter,
  type FilterSpec,
  DEFAULT_FILTER,
  FILTER_TYPES,
  FILTER_SURFACE,
  FILTER_SPECS,
  FILTER_AIR_DRIVEN,
  getPowerheadFlow,
  type PowerheadFlowRate,
  type Powerhead,
  DEFAULT_POWERHEAD,
  POWERHEAD_FLOW_LPH,
  POWERHEAD_FLOW_RATES,
  getSubstrateSurface,
  getSubstrateOrganicReserve,
  getSubstrateKhReserve,
  getSubstrateNutrients,
  freshSubstrate,
  replaceSubstrate,
  bedExchange,
  calculateBedLeak,
  calculateIronRusted,
  calculatePhosphateExchange,
  calculateSoilExchange,
  phosphateSites,
  substrateUpdate,
  type SubstrateType,
  type Substrate,
  DEFAULT_SUBSTRATE,
  SUBSTRATE_SURFACE_PER_LITER,
  SUBSTRATE_ORGANIC_PER_LITER,
  SUBSTRATE_KH_RESERVE_PER_LITER,
  SUBSTRATE_NUTRIENTS_PER_LITER,
  SUBSTRATE_PHOSPHATE_SITES_PER_LITER,
  BUBBLE_RATE_OPTIONS,
  type BubbleRate,
  getAirPumpOutput,
  getAirPumpFlow,
  isAirPumpUndersized,
  type AirPump,
  DEFAULT_AIR_PUMP,
  AIR_PUMP_SPEC,
  autoDoserUpdate,
  shouldDose,
  DEFAULT_AUTO_DOSER,
  DOSE_AMOUNT_OPTIONS,
  type DoseAmount,
  type AutoDoser,
  autoFeederUpdate,
  DEFAULT_AUTO_FEEDER,
  FEED_AMOUNT_OPTIONS,
  MIN_FEED_G,
  MAX_FEED_G,
  type AutoFeeder,
  getLightOutput,
  calculateParAtDepth,
  scheduledLightByHour,
  scheduledLightHistory,
  dailyLightIntegral,
  LIGHT_PAR_OPTIONS,
  MAX_LIGHT_PAR,
  type Light,
  type LightPar,
} from './equipment/index.js';

// Hardscape
export {
  getHardscapeSurface,
  calculateHardscapeTotalSurface,
  getHardscapeName,
  getHardscapeHardnessEffect,
  checkHardscapeCapacity,
  createHardscapeItem,
  scapeHour,
  type ScapeHour,
  tanninDissociation,
  hardscapeUpdate,
  DEFAULT_HARDSCAPE,
  HARDSCAPE_SURFACE,
  HARDSCAPE_TANNINS,
  type HardscapeType,
  type HardscapeItem,
  type HardscapeItemSpec,
  type Hardscape,
} from './equipment/hardscape.js';

// Alerts
export type { Alert, AlertResult, BloomLevel, CheckAlertsResult } from './alerts/index.js';
export {
  alerts,
  checkAlerts,
  waterLevelAlert,
  bloomAlert,
  bloomAlerts,
  bloomLevel,
  bloomShows,
  waterLevelAlertLine,
  BLOOM_COVERAGE_LINE,
  BLOOM_VISIBLE_LINE,
  PLANT_LIGHT_LINE,
  BODY_LINE,
} from './alerts/index.js';

// Actions
export type {
  ActionType,
  Action,
  BaseAction,
  TopOffAction,
  FeedAction,
  ScrubAlgaeAction,
  WaterChangeAction,
  TrimPlantsAction,
  AddPlantAction,
  RemovePlantAction,
  DoseAction,
  DoseAmmoniaAction,
  RootTabAction,
  RinseWater,
  FilterCleanAction,
  MediaSwapAction,
  AddFishAction,
  RemoveFishAction,
  SellFryAction,
  AddColonyAction,
  RemoveColonyAction,
  ActionResult,
} from './actions/index.js';
export {
  applyAction,
  topOff,
  feed,
  scrubAlgae,
  onTheGlass,
  waterChange,
  WATER_CHANGE_AMOUNTS,
  trimPlants,
  canTrimPlants,
  getPlantsToTrimCount,
  addPlant,
  removePlant,
  canAddPlant,
  checkPlantFootprint,
  dose,
  canDose,
  getDosePreview,
  calculateDoseNutrients,
  MAX_DOSE_ML,
  doseAmmonia,
  rootTab,
  canRootTab,
  MAX_ROOT_TABS,
  filterClean,
  mediaSwap,
  RINSE_KEEPS,
  isRinseWater,
  addFish,
  removeFish,
  sellFry,
  removeBodies,
  addColony,
  removeColony,
  canAddFish,
  checkFishCapacity,
  getMaxFishMass,
  livestockMass,
  totalFishMass,
  stockedMass,
} from './actions/index.js';
export type { WaterChangeAmount, TrimTargetSize } from './actions/index.js';

// Flora — plants and the blooms in one pass, on one law
export { processFlora } from './flora/index.js';
export type { FloraProcessingResult, BloomHour } from './flora/index.js';
export { plantParams, unitParams, bloomParams } from './flora/params.js';
export {
  CARE_SHEET_PHOTOPERIOD,
  saturationIrradiance,
  dailyLightEdge,
  floraPace,
  TISSUE_PER_RATE_UNIT,
  shedShare,
} from './systems/flora.js';
export type { FloraTraits, FloraLoss } from './systems/flora.js';
export {
  droopFactor,
  droopLimits,
  fullDroopFactor,
  fillAtDroop,
  storeFill,
  storeGap,
  floraOrganics,
  offshootReady,
  stocked,
  scaleFlora,
} from './systems/flora-budget.js';
export type { FloraState, FloraParams, FloraFluxes } from './systems/flora-budget.js';

// Algae
export {
  ALGAE,
  ALGAE_KINDS,
  EMPTY_BLOOM,
  emptyBlooms,
  isAlgaeKind,
  mapKinds,
  bloomLight,
  bloomCoverage,
  coverageOf,
  columnGain,
  lightLoss,
  waterExtinction,
  columnPass,
  bloomPass,
  habitatSize,
  habitatGain,
  placeShare,
  REMOVED_BY,
  bloomTissue,
  bloomRateUnits,
  bloomFeeder,
  bloomFixer,
  sporesBuilt,
  landSpores,
  coverageAt,
  clearPlace,
  computeAlgaeVitality,
  buildAlgaeStressors,
  buildAlgaeBenefits,
  thrivingPlantDensity,
  allelopathy,
} from './algae/index.js';
export type {
  AlgaeKind,
  AlgaeHabitat,
  AlgaeTraits,
  BloomLight,
  HabitatPlace,
  HabitatTank,
  BloomLightLoss,
  LightLoss,
  BloomRemoval,
  BloomTank,
  AlgaeVitalityContext,
} from './algae/index.js';

// Plants
export {
  offerCarbon,
  plantFixer,
  speciesDemand,
  formHalfSaturations,
  formShares,
  bedPool,
  tankPools,
  plantFeeder,
  poolDraws,
  nutrientsIn,
  tissueMass,
  sizeOf,
  unitOf,
  VIGOUR_SPAN,
  MIN_PLANTABLE_SIZE,
  isPlantableSize,
  computePlantVitality,
  plantNitrateEdge,
  buildPlantStressors,
  buildPlantBenefits,
  readPlantLight,
  LEAF_AREA_PER_RATE_UNIT,
  plantHeight,
  leafArea,
  rateUnits,
  canopyLight,
  floorCover,
  floorShade,
  floorLight,
  plantLightTaken,
  isOvergrown,
} from './plants/index.js';
export type {
  PlantLight,
  CanopyLight,
  LightPath,
  Planted,
  Unit,
  CarbonFixer,
  Feeder,
  NutrientPool,
  TankPools,
  PoolDraw,
} from './plants/index.js';
export { offshootShare, offshootStructure } from './plants/create-plant.js';

// Livestock
export { processLivestock, tankPaces } from './livestock/index.js';
export { processBodies } from './livestock/bodies.js';
export type { ColonyHour, ColonyLosses } from './livestock/colonies/index.js';
export { COLONY_SPECIES, COLONY_SPECIES_DATA, animalLength, colonyParams, colonyThermalPace, isColonySpecies } from './livestock/colonies/species.js';
export type { ColonyFood, ColonySpecies, ColonySpeciesData } from './livestock/colonies/species.js';
export {
  colonyHabitat,
  colonyMass,
  colonyOrganics,
  habitatFill,
  headCount,
  meanAnimal,
  stockColony,
} from './livestock/colonies/body.js';
export { isStockableSize, MAX_STOCKED_SIZE, shopSize } from './livestock/create-fish.js';
export { computeFishVitality } from './systems/fish-health.js';
export {
  clearance,
  clearances,
  coverSurface,
  gapeShare,
  huntedRate,
  hunterOf,
  openFish,
  openShare,
  preyVulnerability,
  type Hunter,
  type Prey,
} from './systems/predation.js';
export {
  fishLength,
  fishMass,
  fishParams,
  fishSize,
  fishOrganics,
  FISH_COMPOSITION,
  worthInFish,
  frySize,
  eggMass,
  fishLifeStage,
  countFry,
} from './systems/fish-body.js';
export { readyToBrood, paysTowardBrood } from './systems/brood.js';
export { clutchMass, clutchesWithMothers } from './systems/clutch.js';
export { appetite, dayOfFood, energyYield, fullPaceLine, gutCapacity, reserveYield, roomPast, upkeepFood, type Pace } from './systems/digestion.js';
export { loadStress } from './systems/metabolism.js';
export type { FishHour } from './systems/metabolism.js';
export { waterToxins } from './systems/toxicokinetics.js';
export { mature, type DebState, type DebParams } from './systems/deb.js';

// Energy budget — the reserve core every organism's budget runs on
export { reserveDensity, wellFed, starvation, oxygenPace, NO_STRESS, type DebStress } from './systems/reserve.js';

// Vitality
export {
  computeVitality,
  hardened,
  HEALTHY_CONDITION,
  type VitalityFactor,
  type VitalityInput,
  type VitalityResult,
  type VitalityBreakdown,
} from './systems/index.js';
