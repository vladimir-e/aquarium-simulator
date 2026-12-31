/**
 * Zod validation schemas for persisted state.
 * Uses .strict() to reject unknown keys.
 */

import { z } from 'zod';
import {
  COLONY_SPECIES,
  MAX_DOSE_ML,
  MAX_FEED_G,
  MAX_LIGHT_PAR,
  MAX_ROOT_TABS,
  MIN_FEED_G,
  VIGOUR_SPAN,
  clutchesWithMothers,
  mapKinds,
} from '../../simulation/index.js';
import {
  MAX_ALGAE_ABSORPTION,
  MAX_LEAF_ATTENUATION_PER_LAI,
  MAX_WATER_ATTENUATION_PER_CM,
  NUTRIENT_FORMS,
  NUTRIENTS,
  TOXINS,
  WASTE_NUTRIENTS,
} from '../../simulation/config/index.js';
import { ORGANIC_POOLS } from '../../simulation/resources/index.js';
import { VERB_IDS, type VerbId } from '../actions/verbs.js';
import { STATE_VERSION } from '../../simulation/index.js';
import { PERSISTENCE_VERSION } from './types.js';
import { PRESETS } from '../../presets/authoring.js';
import { SPEED_PRESETS, type SpeedPreset } from '../run/speed.js';

const numbersFor = <K extends string>(
  keys: readonly K[],
  leaf: z.ZodNumber = z.number()
): z.ZodObject<Record<K, z.ZodNumber>, z.core.$strict> =>
  z.object(Object.fromEntries(keys.map((k) => [k, leaf])) as Record<K, z.ZodNumber>).strict();

const NutrientVectorSchema = numbersFor(NUTRIENTS);

const OrganicsSchema = z
  .object({
    grams: z.number().min(0),
    carbon: z.number().min(0),
    nutrients: numbersFor(NUTRIENTS, z.number().min(0)),
  })
  .strict();

// ============================================================================
// Schedule Schema
// ============================================================================

const DailyScheduleSchema = z
  .object({
    startHour: z.number().int().min(0).max(23),
    duration: z.number().int().min(0).max(24),
  })
  .strict();

// ============================================================================
// Tank Schema
// ============================================================================

const TankSchema = z
  .object({
    capacity: z.number().min(1).max(10000),
    hardscapeSlots: z.number().int().min(0).max(8),
  })
  .strict();

// ============================================================================
// Resources Schema
// ============================================================================

const ResourcesSchema = z
  .object({
    water: z.number().min(0),
    temperature: z.number().min(0).max(50),
    surface: z.number().min(0),
    flow: z.number().min(0),
    light: z.number().min(0),
    lightByHour: z.array(z.number().min(0)).length(24),
    airFlow: z.number().min(0),
    food: OrganicsSchema,
    waste: OrganicsSchema,
    carrion: OrganicsSchema,
    oxygenOwed: z.number().min(0),
    ammonia: z.number().min(0),
    nitrite: z.number().min(0),
    nitrate: z.number().min(0),
    phosphate: z.number().min(0),
    potassium: z.number().min(0),
    iron: z.number().min(0),
    oxygen: z.number().min(0),
    co2: z.number().min(0),
    kh: z.number(),
    gh: z.number().min(0),
    surfaceNitrosomonas: z.number().min(0),
    surfaceComammox: z.number().min(0),
    surfaceNob: z.number().min(0),
    bedNitrosomonas: z.number().min(0),
    bedComammox: z.number().min(0),
    bedNob: z.number().min(0),
    mediaNitrosomonas: z.number().min(0),
    mediaComammox: z.number().min(0),
    mediaNob: z.number().min(0),
  })
  .strict();

// ============================================================================
// Algae Schema
// ============================================================================

const FloraStateSchema = z
  .object({
    structure: z.number().min(0),
    reserve: z.number().min(0),
    offshootBuffer: z.number().min(0),
    stores: numbersFor(NUTRIENTS, z.number().min(0)),
  })
  .strict();

const AlgaeStateSchema = z
  .object({
    budget: FloraStateSchema,
    condition: z.number().min(0).max(100),
  })
  .strict();

const BloomsSchema = z.object(mapKinds(() => AlgaeStateSchema)).strict();

// ============================================================================
// Environment Schema
// ============================================================================

const EnvironmentSchema = z
  .object({
    roomTemperature: z.number().min(0).max(50),
    roomCo2: z.number().min(0).max(10000),
    roomHumidity: z.number().min(0).max(100),
    tapWaterTemperature: z.number().min(0).max(50),
    tapKh: z.number().min(0).max(30),
    tapGh: z.number().min(0).max(30),
  })
  .strict();

// ============================================================================
// Equipment Schemas
// ============================================================================

const HeaterSchema = z
  .object({
    enabled: z.boolean(),
    isOn: z.boolean(),
    targetTemperature: z.number().min(15).max(35),
    // A 15 A household circuit — the ceiling on anything you can plug in.
    wattage: z.number().min(10).max(1800),
  })
  .strict();

const LidSchema = z
  .object({
    type: z.enum(['none', 'mesh', 'full', 'sealed']),
  })
  .strict();

const AutoTopOffSchema = z
  .object({
    enabled: z.boolean(),
  })
  .strict();

const FilterSchema = z
  .object({
    enabled: z.boolean(),
    type: z.enum(['sponge', 'hob', 'canister', 'sump']),
    debris: OrganicsSchema,
    septic: OrganicsSchema,
  })
  .strict();

const PowerheadSchema = z
  .object({
    enabled: z.boolean(),
    flowRateGPH: z.union([z.literal(240), z.literal(400), z.literal(600), z.literal(850)]),
  })
  .strict();

const SubstrateSchema = z
  .object({
    type: z.enum(['none', 'sand', 'gravel', 'aqua_soil']),
    organicReserve: OrganicsSchema,
    khReserve: z.number(),
    nutrients: NutrientVectorSchema,
  })
  .strict();

const HardscapeItemSchema = z
  .object({
    id: z.string(),
    type: z.enum(['neutral_rock', 'calcite_rock', 'driftwood', 'plastic_decoration']),
    tannins: z.number(),
  })
  .strict();

const HardscapeSchema = z
  .object({
    items: z.array(HardscapeItemSchema),
  })
  .strict();

const LightSchema = z
  .object({
    enabled: z.boolean(),
    par: z.number().min(0).max(MAX_LIGHT_PAR),
    schedule: DailyScheduleSchema,
  })
  .strict();

const Co2GeneratorSchema = z
  .object({
    enabled: z.boolean(),
    bubbleRate: z.number().min(0.5).max(5),
    isOn: z.boolean(),
    schedule: DailyScheduleSchema,
  })
  .strict();

const AirPumpSchema = z
  .object({
    enabled: z.boolean(),
  })
  .strict();

const AutoDoserSchema = z
  .object({
    enabled: z.boolean(),
    doseAmountMl: z.number().min(0.5).max(10),
    startHour: z.number().int().min(0).max(23),
    dosedToday: z.boolean(),
  })
  .strict();

const AutoFeederSchema = z
  .object({
    enabled: z.boolean(),
    amount: z.number().min(MIN_FEED_G).max(MAX_FEED_G),
    startHour: z.number().int().min(0).max(23),
  })
  .strict();

const EquipmentSchema = z
  .object({
    heater: HeaterSchema,
    lid: LidSchema,
    ato: AutoTopOffSchema,
    filter: FilterSchema,
    powerhead: PowerheadSchema,
    substrate: SubstrateSchema,
    hardscape: HardscapeSchema,
    light: LightSchema,
    co2Generator: Co2GeneratorSchema,
    airPump: AirPumpSchema,
    autoDoser: AutoDoserSchema,
    autoFeeder: AutoFeederSchema,
  })
  .strict();

// ============================================================================
// Plants Schema
// ============================================================================

const PlantSchema = z
  .object({
    id: z.string(),
    species: z.enum(['java_fern', 'anubias', 'amazon_sword', 'dwarf_hairgrass', 'monte_carlo']),
    budget: FloraStateSchema,
    condition: z.number().min(0).max(100),
    parentId: z.string().nullable(),
    familyId: z.string(),
    age: z.number().int().min(0),
    vigour: z.number().min(-VIGOUR_SPAN).max(VIGOUR_SPAN),
  })
  .strict();

// ============================================================================
// Fish Schema
// ============================================================================

const FISH_SPECIES = ['neon_tetra', 'betta', 'guppy', 'angelfish', 'corydoras'] as const;

const DebStateSchema = z
  .object({
    structure: z.number().min(0),
    reserve: z.number().min(0),
    maturity: z.number().min(0),
    broodBuffer: z.number().min(0),
    wearLoad: z.number().min(0),
    hazard: z.number().min(0),
  })
  .strict();

const FishSchema = z
  .object({
    id: z.string(),
    species: z.enum(FISH_SPECIES),
    health: z.number().min(0).max(100),
    age: z.number().int().min(0),
    gut: OrganicsSchema,
    sex: z.enum(['male', 'female']),
    hardinessOffset: z.number(),
    budget: DebStateSchema,
    survival: z.number().min(0).max(1),
    survivalDraw: z.number().min(0).max(1),
    load: numbersFor(TOXINS, z.number().min(0)),
  })
  .strict();

// ============================================================================
// Colony Schema
// ============================================================================

const ColonySchema = z
  .object({
    species: z.enum(COLONY_SPECIES),
    budget: z.object({ structure: z.number().positive(), reserve: z.number().min(0) }).strict(),
    gut: OrganicsSchema,
    condition: z.number().min(0).max(100),
    load: numbersFor(TOXINS, z.number().min(0)),
  })
  .strict();

const ColoniesSchema = z
  .array(ColonySchema)
  .refine((colonies) => new Set(colonies.map(({ species }) => species)).size === colonies.length);

// ============================================================================
// Clutch Schema
// ============================================================================

const ClutchSchema = z
  .object({
    id: z.string(),
    species: z.enum(FISH_SPECIES),
    eggs: z.number().int().min(1),
    development: z.number().min(0),
    motherId: z.string().optional(),
    guardIds: z.array(z.string()).optional(),
  })
  .strict();

// ============================================================================
// Rng Schema
// ============================================================================

const RngStateSchema = z
  .object({
    seed: z.number().int(),
    counter: z.number().int().min(0),
  })
  .strict();

// ============================================================================
// Alert State Schema
// ============================================================================

const AlertStateSchema = z
  .object({
    waterLevelCritical: z.boolean(),
    ...mapKinds(() => z.boolean()),
    highAmmonia: z.boolean(),
    highNitrite: z.boolean(),
    highNitrate: z.boolean(),
    lowOxygen: z.boolean(),
    highCo2: z.boolean(),
    deadBody: z.boolean(),
  })
  .strict();

// ============================================================================
// Simulation Schema
// ============================================================================

export const PersistedSimulationSchema = z
  .object({
    tick: z.number().int().min(0),
    tank: TankSchema,
    resources: ResourcesSchema,
    environment: EnvironmentSchema,
    equipment: EquipmentSchema,
    plants: z.array(PlantSchema),
    fish: z.array(FishSchema),
    colonies: ColoniesSchema,
    clutches: z.array(ClutchSchema),
    algae: BloomsSchema,
    rng: RngStateSchema,
    alertState: AlertStateSchema,
    currentPreset: z.enum(PRESETS.map(({ id }) => id)),
  })
  .strict()
  .transform((simulation) => ({ ...simulation, clutches: clutchesWithMothers(simulation.clutches, simulation.fish) }));

// ============================================================================
// Tunable Config Schemas
// ============================================================================

const DecompositionConfigSchema = z
  .object({
    rate: numbersFor(ORGANIC_POOLS, z.number().min(0)),
    oxygenHalfSaturation: z.number(),
    anaerobicShare: z.number().min(0),
    settlingRate: z.number().min(0),
    settlingHalfTurnover: z.number(),
    trappedShare: z.number().min(0),
  })
  .strict();

const NITRIFIER_TRAITS = ['growthRate', 'halfSaturation', 'throughput', 'oxygenHalfSaturation', 'acidHalfPh', 'nitrousAcidInhibition'] as const;

const NitrogenCycleConfigSchema = z
  .object({
    bacteriaProcessingRate: z.number(),
    seedingRate: z.number(),
    bacteriaPerCm2: z.number(),
    bacteriaDeathRate: z.number(),
    anoxicDeathRate: z.number(),
    detachmentRate: z.number(),
    stillFilm: z.number(),
    briskFilm: z.number(),
    briskTurnover: z.number(),
    porewaterExchange: z.number(),
    survivalOxygenHalfSaturation: z.number(),
    bacteriaOxygenDemand: z.number(),
    acidSlope: z.number(),
    nitrosomonas: numbersFor([...NITRIFIER_TRAITS, 'nitrousAcidGrowthInhibition']),
    comammox: numbersFor([...NITRIFIER_TRAITS, 'nitrousAcidGrowthInhibition', 'nitriteHalfSaturation', 'nitriteShare']),
    nob: numbersFor([...NITRIFIER_TRAITS, 'ammoniaInhibition']),
  })
  .strict();

const GasExchangeConfigSchema = z
  .object({
    stillFilm: z.number(),
    briskFilm: z.number(),
    briskTurnover: z.number(),
    bubbleTransfer: z.number(),
  })
  .strict();

const TemperatureConfigSchema = z
  .object({
    coolingCoefficient: z.number(),
    referenceVolume: z.number(),
    volumeExponent: z.number(),
    roomDailySwing: z.number(),
    lightWarmingPerPar: z.number(),
  })
  .strict();

const EvaporationConfigSchema = z
  .object({
    airTransfer: z.number(),
  })
  .strict();

const AlgaeConfigSchema = z
  .object({
    allelopathySeverity: z.number(),
  })
  .strict();

const OpticsConfigSchema = z
  .object({
    waterAttenuationPerCm: z.number().min(0).max(MAX_WATER_ATTENUATION_PER_CM),
    leafAttenuationPerLai: z.number().min(0).max(MAX_LEAF_ATTENUATION_PER_LAI),
    algaeAbsorption: z.number().min(0).max(MAX_ALGAE_ABSORPTION),
  })
  .strict();

const WaterChemistryConfigSchema = z
  .object({
    calciteDissolutionRate: z.number().min(0),
    calcitePrecipitationRate: z.number().min(0),
    calciteGrowthShare: z.number().min(0),
    tanninLeachRate: z.number().min(0),
    tanninPka: z.number(),
    bedExchangeRate: z.number().min(0),
    aquaSoilHalfLoadHardness: z.number().min(0),
    phosphateHalfLoad: z.number().min(0),
    phosphatePerIron: z.number().min(0),
    ironOxidationRate: z.number().min(0),
    ironReductionRate: z.number().min(0),
    ironOxygenHalfSaturation: z.number().min(0),
  })
  .strict();

const PlantsConfigSchema = z
  .object({
    basePhotosynthesisRate: z.number(),
    lowCo2HalfSaturation: z.number(),
    mediumCo2HalfSaturation: z.number(),
    highCo2HalfSaturation: z.number(),
    saturationIrradianceFactor: z.number(),
    baseRespirationRate: z.number(),
    upkeepExponent: z.number(),
    oxygenHalfSaturation: z.number(),
    co2PerRateUnit: z.number(),
    // Vitality stressor severities
    starvationSeverity: z.number(),
    lightExcessiveSeverity: z.number(),
    phStressSeverity: z.number(),
    ghStressSeverity: z.number(),
    nutrientDeficiencySeverity: z.number(),
    droopEdge: z.number().min(0).max(1),
    nitrateStressSeverity: z.number(),
    nitrateEdge: z.number(),
    // Vitality benefit peaks
    co2BenefitPeak: z.number(),
    phBenefitPeak: z.number(),
    maxSheddingRate: z.number(),
    somaShare: z.number().min(0).max(1),
    growthEfficiency: z.number().positive().max(1),
    reserveCapacity: z.number().positive(),
    storeFillDays: z.number().positive(),
    healingRate: z.number().min(0),
    healingCost: z.number().positive(),
    quotaMin: numbersFor(NUTRIENTS, z.number().positive()),
    quotaMax: numbersFor(NUTRIENTS, z.number().positive()),
  })
  .strict();

const DemandVectorSchema = numbersFor(NUTRIENTS, z.number().min(0.01));

const NutrientsConfigSchema = z
  .object({
    fertilizerFormula: NutrientVectorSchema,
    rootTab: NutrientVectorSchema,
    bedLeakRate: z.number(),
    halfSaturation: numbersFor(NUTRIENT_FORMS),
    demand: z
      .object({ low: DemandVectorSchema, medium: DemandVectorSchema, high: DemandVectorSchema })
      .strict(),
    foodMineralContent: numbersFor(WASTE_NUTRIENTS),
  })
  .strict();

const LivestockConfigSchema = z
  .object({
    shopAgeDays: z.number().positive(),
    digestionRate: z.number(),
    oxygenHalfSaturation: z.number(),
    foodNitrogenFraction: z.number(),
    foodCarbonFraction: z.number(),
    phStressSeverity: z.number(),
    ghStressSeverity: z.number(),
    coldStressSeverity: z.number(),
    heatStressSeverity: z.number(),
    shellStressSeverity: z.number(),
    ammoniaStressSeverity: z.number(),
    nitriteStressSeverity: z.number(),
    nitrateStressSeverity: z.number(),
    co2StressSeverity: z.number(),
    oxygenStressSeverity: z.number(),
    waterLevelStressSeverity: z.number(),
    flowStressSeverity: z.number(),
    waterLevelStressThreshold: z.number(),
    starvationSeverity: z.number().min(0),
    hazardSeverity: z.number().min(0),
    loadRate: numbersFor(TOXINS, z.number().min(0)),
    loadAssimilationSeverity: z.number().min(0),
    phBenefitPeak: z.number(),
    oxygenBenefitPeak: z.number(),
    plantBenefitPeak: z.number(),
    plantBenefitSaturationPoint: z.number(),
    healingRate: z.number().min(0),
    healingCost: z.number().positive(),
    maleBufferTurnover: z.number().min(0),
    femaleBufferTurnover: z.number().min(0),
    eggSensitivity: z.number().min(0),
    eggFinding: z.number().min(0),
    carrionHalfSaturation: z.number().min(0),
    searchRate: z.number().min(0),
    preyVulnerabilityExponent: z.number().positive(),
    fryHiding: z.number().min(0),
    colonyHiding: z.number().min(0),
    maxSheddingRate: z.number(),
  })
  .strict();

export const TunableConfigSchema = z
  .object({
    decomposition: DecompositionConfigSchema,
    nitrogenCycle: NitrogenCycleConfigSchema,
    gasExchange: GasExchangeConfigSchema,
    temperature: TemperatureConfigSchema,
    evaporation: EvaporationConfigSchema,
    algae: AlgaeConfigSchema,
    optics: OpticsConfigSchema,
    waterChemistry: WaterChemistryConfigSchema,
    plants: PlantsConfigSchema,
    nutrients: NutrientsConfigSchema,
    livestock: LivestockConfigSchema,
  })
  .strict();

// ============================================================================
// UI Schema
// ============================================================================

const VerbSettingsSchema = z
  .object({
    feed: z.number().min(0),
    waterChange: z.number().min(0).max(1),
    dose: z.number().min(0).max(MAX_DOSE_ML),
    rootTab: z.number().int().min(1).max(MAX_ROOT_TABS),
    trimPlants: z.number().min(0).max(100),
  })
  .strict();

const ActsSchema = z
  .object({
    settings: VerbSettingsSchema,
    promoted: z.enum(VERB_IDS as [VerbId, ...VerbId[]]).nullable(),
  })
  .strict();

export const PersistedUISchema = z
  .object({
    units: z.enum(['metric', 'imperial']),
    tunablesOpen: z.boolean(),
    spineOpen: z.boolean(),
    acts: ActsSchema,
    speed: z.enum(SPEED_PRESETS as [SpeedPreset, ...SpeedPreset[]]),
  })
  .strict();

// ============================================================================
// Complete Persisted State Schema
// ============================================================================

export const PersistedStateSchema = z
  .object({
    version: z.literal(PERSISTENCE_VERSION),
    stateVersion: z.literal(STATE_VERSION),
    simulation: PersistedSimulationSchema,
    tunableConfig: TunableConfigSchema,
    ui: PersistedUISchema,
  })
  .strict();
