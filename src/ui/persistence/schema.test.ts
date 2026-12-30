import { describe, it, expect } from 'vitest';
import {
  PersistedStateSchema,
  PersistedSimulationSchema,
  TunableConfigSchema,
  PersistedUISchema,
} from './schema.js';
import { PERSISTENCE_VERSION } from './types.js';
import {
  DEFAULT_CONFIG,
  MAX_ALGAE_ATTENUATION_PER_CM,
  MAX_ALGAE_COAT_OPTICAL_DEPTH,
  MAX_LEAF_ATTENUATION_PER_LAI,
  MAX_WATER_ATTENUATION_PER_CM,
} from '../../simulation/config/index.js';
import {
  createSimulation,
  emptyBlooms,
  BUBBLE_RATE_OPTIONS,
  DOSE_AMOUNT_OPTIONS,
  FEED_AMOUNT_OPTIONS,
  FILTER_TYPES,
  FISH_SPECIES_DATA,
  HEATER_WATTAGE_OPTIONS,
  LIGHT_PAR_OPTIONS,
  MAX_DOSE_ML,
  MAX_ROOT_TABS,
  PLANT_SPECIES_DATA,
  POWERHEAD_FLOW_RATES,
  VIGOUR_SPAN,
  type FishSpecies,
  type PlantSpecies,
  type SimulationConfig,
  type SimulationState,
} from '../../simulation/index.js';
import { DEFAULT_SETTINGS } from '../actions/verbs.js';
import { fishRecord } from '../../simulation/tests/fish.js';
import { HARDSCAPE_TYPES, SUBSTRATE_TYPES } from '../build/scape.js';
import { LID_TYPES } from '../build/setup.js';
import { getTankSizeOptions } from '../utils/units.js';

const founder = (id: string): Record<string, unknown> => ({ parentId: null, familyId: id, age: 0, vigour: 0 });

describe('PersistedUISchema', () => {
  it('validates valid UI state', () => {
    const validUI = {
      units: 'metric',
      tunablesOpen: false,
      spineOpen: false,
      acts: { settings: DEFAULT_SETTINGS, promoted: null },
      speed: '1h',
    };
    expect(PersistedUISchema.safeParse(validUI).success).toBe(true);
  });

  it('validates imperial units', () => {
    const validUI = {
      units: 'imperial',
      tunablesOpen: true,
      spineOpen: true,
      acts: { settings: DEFAULT_SETTINGS, promoted: null },
      speed: '1h',
    };
    expect(PersistedUISchema.safeParse(validUI).success).toBe(true);
  });

  it('rejects invalid unit system', () => {
    const invalidUI = {
      units: 'invalid',
      tunablesOpen: false,
      spineOpen: false,
      acts: { settings: DEFAULT_SETTINGS, promoted: null },
      speed: '1h',
    };
    expect(PersistedUISchema.safeParse(invalidUI).success).toBe(false);
  });

  it('rejects a speed the transport does not offer', () => {
    const fast = {
      units: 'metric',
      tunablesOpen: false,
      spineOpen: false,
      acts: { settings: DEFAULT_SETTINGS, promoted: null },
      speed: '1w',
    };
    expect(PersistedUISchema.safeParse(fast).success).toBe(false);
  });

  it('takes a dose and a root tab setting only as amounts the engine would take', () => {
    const ui = (settings: Partial<typeof DEFAULT_SETTINGS>): unknown => ({
      units: 'metric',
      tunablesOpen: false,
      spineOpen: false,
      acts: { settings: { ...DEFAULT_SETTINGS, ...settings }, promoted: null },
      speed: '1h',
    });
    expect(PersistedUISchema.safeParse(ui({ rootTab: MAX_ROOT_TABS, dose: MAX_DOSE_ML })).success).toBe(true);
    expect(PersistedUISchema.safeParse(ui({ rootTab: MAX_ROOT_TABS + 1 })).success).toBe(false);
    expect(PersistedUISchema.safeParse(ui({ dose: MAX_DOSE_ML + 1 })).success).toBe(false);
  });

  it('rejects extra keys (strict mode)', () => {
    const withExtra = {
      units: 'metric',
      tunablesOpen: false,
      spineOpen: false,
      acts: { settings: DEFAULT_SETTINGS, promoted: null },
      speed: '1h',
      extraKey: 'value',
    };
    expect(PersistedUISchema.safeParse(withExtra).success).toBe(false);
  });

  it('rejects missing required fields', () => {
    const missing = { units: 'metric' };
    expect(PersistedUISchema.safeParse(missing).success).toBe(false);
  });
});

describe('TunableConfigSchema', () => {
  it('validates DEFAULT_CONFIG', () => {
    const result = TunableConfigSchema.safeParse(DEFAULT_CONFIG);
    expect(result.success).toBe(true);
  });

  it('rejects missing sections', () => {
    const partial = { decomposition: DEFAULT_CONFIG.decomposition };
    expect(TunableConfigSchema.safeParse(partial).success).toBe(false);
  });

  it('rejects the v37 config, decay in place of decomposition', () => {
    const decay = { q10: 2, referenceTemp: 25, baseDecayRate: 0.05, wasteConversionRatio: 0.4 };
    const v37 = Object.fromEntries(
      Object.entries(DEFAULT_CONFIG).map(([key, section]) => (key === 'decomposition' ? ['decay', decay] : [key, section]))
    );
    expect(TunableConfigSchema.safeParse(v37).success).toBe(false);
  });

  it('rejects extra keys in sections', () => {
    const withExtra = {
      ...DEFAULT_CONFIG,
      decomposition: {
        ...DEFAULT_CONFIG.decomposition,
        unknownField: 42,
      },
    };
    expect(TunableConfigSchema.safeParse(withExtra).success).toBe(false);
  });

  it.each([-100, -0.001, MAX_WATER_ATTENUATION_PER_CM + 1])(
    'rejects an attenuation of %s, which is not a water column',
    (waterAttenuationPerCm) => {
      const config = { ...DEFAULT_CONFIG, optics: { ...DEFAULT_CONFIG.optics, waterAttenuationPerCm } };
      expect(TunableConfigSchema.safeParse(config).success).toBe(false);
    }
  );

  it('takes an attenuation of zero — water that costs the light nothing', () => {
    const config = { ...DEFAULT_CONFIG, optics: { ...DEFAULT_CONFIG.optics, waterAttenuationPerCm: 0 } };
    expect(TunableConfigSchema.safeParse(config).success).toBe(true);
  });

  it('takes leaves that shade nothing, and refuses leaves that make light or take past the ceiling', () => {
    const leaves = (leafAttenuationPerLai: number): boolean =>
      TunableConfigSchema.safeParse({
        ...DEFAULT_CONFIG,
        optics: { ...DEFAULT_CONFIG.optics, leafAttenuationPerLai },
      }).success;
    expect(leaves(0)).toBe(true);
    expect(leaves(MAX_LEAF_ATTENUATION_PER_LAI)).toBe(true);
    expect(leaves(-0.1)).toBe(false);
    expect(leaves(MAX_LEAF_ATTENUATION_PER_LAI + 1)).toBe(false);
  });

  it('takes blooms that shade nothing, and refuses blooms that make light or take past the ceiling', () => {
    const blooms = (key: 'algaeAttenuationPerCm' | 'algaeCoatOpticalDepth', value: number): boolean =>
      TunableConfigSchema.safeParse({
        ...DEFAULT_CONFIG,
        optics: { ...DEFAULT_CONFIG.optics, [key]: value },
      }).success;
    for (const [key, max] of [
      ['algaeAttenuationPerCm', MAX_ALGAE_ATTENUATION_PER_CM],
      ['algaeCoatOpticalDepth', MAX_ALGAE_COAT_OPTICAL_DEPTH],
    ] as const) {
      expect(blooms(key, 0)).toBe(true);
      expect(blooms(key, max)).toBe(true);
      expect(blooms(key, -0.1)).toBe(false);
      expect(blooms(key, max + 1)).toBe(false);
    }
  });

  it('takes a Droop edge as a share of the limit full stores reach, and refuses one past them', () => {
    const edge = (droopEdge: number): boolean =>
      TunableConfigSchema.safeParse({
        ...DEFAULT_CONFIG,
        plants: { ...DEFAULT_CONFIG.plants, droopEdge },
      }).success;
    expect(edge(0)).toBe(true);
    expect(edge(1)).toBe(true);
    expect(edge(1.01)).toBe(false);
    expect(edge(-0.1)).toBe(false);
  });

  const plants = (overrides: Partial<typeof DEFAULT_CONFIG.plants>): boolean =>
    TunableConfigSchema.safeParse({ ...DEFAULT_CONFIG, plants: { ...DEFAULT_CONFIG.plants, ...overrides } }).success;
  const livestock = (overrides: Partial<typeof DEFAULT_CONFIG.livestock>): boolean =>
    TunableConfigSchema.safeParse({ ...DEFAULT_CONFIG, livestock: { ...DEFAULT_CONFIG.livestock, ...overrides } }).success;

  it('takes any healing rate from 0, since a first-order draw never repairs past the deficit', () => {
    expect(plants({ healingRate: 0 })).toBe(true);
    expect(plants({ healingRate: 50 })).toBe(true);
    expect(livestock({ healingRate: 0, maleBufferTurnover: 0 })).toBe(true);
  });

  it('refuses a negative healing rate, which drains condition to fill the reserve', () => {
    expect(plants({ healingRate: -0.01 })).toBe(false);
    expect(livestock({ healingRate: -0.01 })).toBe(false);
    expect(livestock({ maleBufferTurnover: -0.01 })).toBe(false);
  });

  it('refuses a healing cost of nothing, since a fish or a flora pays every point of repair from its reserve', () => {
    expect(plants({ healingCost: 0 })).toBe(false);
    expect(livestock({ healingCost: 0.05 })).toBe(true);
    expect(livestock({ healingCost: 0 })).toBe(false);
  });

  it('refuses a species demand of nothing, which no plant has', () => {
    const { nutrients } = DEFAULT_CONFIG;
    const config = {
      ...DEFAULT_CONFIG,
      nutrients: {
        ...nutrients,
        demand: { ...nutrients.demand, low: { ...nutrients.demand.low, iron: 0 } },
      },
    };
    expect(TunableConfigSchema.safeParse(config).success).toBe(false);
  });

  it('rejects the old v34 config shape (livestock carrying a bank cap)', () => {
    const oldShape = { ...DEFAULT_CONFIG, livestock: { ...DEFAULT_CONFIG.livestock, surplusCap: 50 } };
    expect(TunableConfigSchema.safeParse(oldShape).success).toBe(false);
  });
});

describe('PersistedSimulationSchema', () => {
  const validSimulation = {
    tick: 100,
    tank: { capacity: 40, hardscapeSlots: 4 },
    resources: {
      water: 40,
      temperature: 25,
      surface: 1000,
      flow: 100,
      light: 0,
      lightByHour: new Array(24).fill(0),
      airFlow: 0,
      food: { grams: 0, carbon: 0, nutrients: { nitrate: 0, phosphate: 0, potassium: 0, iron: 0 } },
      waste: { grams: 0, carbon: 0, nutrients: { nitrate: 0, phosphate: 0, potassium: 0, iron: 0 } },
      ammonia: 0,
      nitrite: 0,
      nitrate: 0,
      phosphate: 0,
      potassium: 0,
      iron: 0,
      oxygen: 8,
      co2: 5,
      kh: 3000,
      gh: 4000,
      surfaceAob: 0,
      surfaceNob: 0,
      bedAob: 0,
      bedNob: 0,
      mediaAob: 0,
      mediaNob: 0,
    },
    environment: {
      roomTemperature: 22,
      roomCo2: 800,
      roomHumidity: 50,
      tapWaterTemperature: 18,
      tapKh: 4,
      tapGh: 6,
    },
    equipment: {
      heater: { enabled: true, isOn: false, targetTemperature: 25, wattage: 50 },
      lid: { type: 'none' },
      ato: { enabled: false },
      filter: { enabled: true, type: 'hob' },
      powerhead: { enabled: false, flowRateGPH: 240 },
      substrate: {
        type: 'gravel',
        organicReserve: { grams: 0.5, carbon: 0.225, nutrients: { nitrate: 110, phosphate: 10, potassium: 4, iron: 0.1 } },
        khReserve: 0,
        nutrients: { nitrate: 400, phosphate: 60, potassium: 200, iron: 10 },
      },
      hardscape: { items: [] },
      light: { enabled: true, par: 50, schedule: { startHour: 8, duration: 8 } },
      co2Generator: { enabled: false, bubbleRate: 1, isOn: false, schedule: { startHour: 8, duration: 8 } },
      airPump: { enabled: false },
      autoDoser: { enabled: false, doseAmountMl: 2, startHour: 8, dosedToday: false },
      autoFeeder: { enabled: false, amount: 0.1, startHour: 9 },
    },
    plants: [],
    fish: [],
    colonies: [],
    clutches: [],
    algae: emptyBlooms(),
    rng: { seed: 1, counter: 0 },
    alertState: {
      waterLevelCritical: false,
      greenWater: false,
      film: false,
      highAmmonia: false,
      highNitrite: false,
      highNitrate: false,
      lowOxygen: false,
      highCo2: false,
    },
    currentPreset: 'planted',
  };

  it('validates valid simulation state', () => {
    expect(PersistedSimulationSchema.safeParse(validSimulation).success).toBe(true);
  });

  it('rejects the v35 shape, the waste and the mulm as bare grams', () => {
    const { resources, equipment } = validSimulation;
    const bareWaste = { ...validSimulation, resources: { ...resources, waste: 0 } };
    const bareMulm = {
      ...validSimulation,
      equipment: { ...equipment, substrate: { ...equipment.substrate, organicReserve: 0.5 } },
    };
    expect(PersistedSimulationSchema.safeParse(bareWaste).success).toBe(false);
    expect(PersistedSimulationSchema.safeParse(bareMulm).success).toBe(false);
  });

  it('rejects the v37 shape, food as bare grams and organics without their carbon', () => {
    const { resources } = validSimulation;
    const carbonless = { grams: resources.waste.grams, nutrients: resources.waste.nutrients };
    expect(PersistedSimulationSchema.safeParse({ ...validSimulation, resources: { ...resources, food: 0 } }).success).toBe(false);
    expect(
      PersistedSimulationSchema.safeParse({ ...validSimulation, resources: { ...resources, waste: carbonless } }).success
    ).toBe(false);
  });

  it('rejects organics holding less than nothing of a nutrient', () => {
    const { resources } = validSimulation;
    const negative = {
      ...validSimulation,
      resources: { ...resources, waste: { grams: 1, carbon: 0.4, nutrients: { ...resources.waste.nutrients, iron: -0.1 } } },
    };
    expect(PersistedSimulationSchema.safeParse(negative).success).toBe(false);
  });

  it('keeps the seed a tank started from, and refuses one that names a stock it cannot seed', () => {
    const seeded = {
      ...validSimulation,
      seed: {
        bacteria: 'cycled',
        resources: { nitrate: 20 },
        substrate: { nutrients: { nitrate: 400, phosphate: 60, potassium: 200, iron: 10 } },
      },
    };
    const colony = { ...validSimulation, seed: { bacteria: { aob: 5000 } } };
    const water = { ...validSimulation, seed: { resources: { water: 10 } } };

    expect(PersistedSimulationSchema.parse(seeded).seed).toEqual(seeded.seed);
    expect(PersistedSimulationSchema.safeParse(colony).success).toBe(true);
    expect(PersistedSimulationSchema.safeParse(water).success).toBe(false);
  });

  it('drops a brood whose mother is not in the tank, and keeps laid clutches and mothered broods', () => {
    const mother = fishRecord({ id: 'mother', species: 'guppy', sex: 'female' });
    const loaded = PersistedSimulationSchema.parse({
      ...validSimulation,
      fish: [mother],
      clutches: [
        { id: 'laid', species: 'neon_tetra', eggs: 20, development: 0.2 },
        { id: 'hers', species: 'guppy', eggs: 8, development: 0.5, motherId: 'mother' },
        { id: 'orphan', species: 'guppy', eggs: 8, development: 0.5, motherId: 'gone' },
      ],
    });
    expect(loaded.clutches.map((c) => c.id)).toEqual(['laid', 'hers']);
  });

  it('validates simulation with plants', () => {
    const withPlants = {
      ...validSimulation,
      plants: [
        { id: 'plant-1', species: 'java_fern', budget: { structure: 1, reserve: 0.2, offshootBuffer: 0, stores: { nitrate: 1, phosphate: 0.1, potassium: 1, iron: 0.01 } }, condition: 100, ...founder('plant-1'), age: 240, vigour: -VIGOUR_SPAN },
        { id: 'plant-2', species: 'anubias', budget: { structure: 1, reserve: 0.2, offshootBuffer: 0, stores: { nitrate: 1, phosphate: 0.1, potassium: 1, iron: 0.01 } }, condition: 85, ...founder('plant-2') },
        {
          id: 'plant-3',
          species: 'java_fern',
          budget: { structure: 1, reserve: 0.2, offshootBuffer: 0, stores: { nitrate: 1, phosphate: 0.1, potassium: 1, iron: 0.01 } },
          condition: 100,
          parentId: 'plant-1',
          familyId: 'plant-1',
          age: 0,
          vigour: VIGOUR_SPAN,
        },
      ],
    };
    expect(PersistedSimulationSchema.safeParse(withPlants).success).toBe(true);
  });

  it('rejects a vigour past its span', () => {
    const vigorous = {
      ...validSimulation,
      plants: [{ id: 'p1', species: 'java_fern', budget: { structure: 1, reserve: 0.2, offshootBuffer: 0, stores: { nitrate: 1, phosphate: 0.1, potassium: 1, iron: 0.01 } }, condition: 100, ...founder('p1'), vigour: VIGOUR_SPAN + 0.01 }],
    };
    expect(PersistedSimulationSchema.safeParse(vigorous).success).toBe(false);
  });

  it('rejects a plant without its lineage', () => {
    const orphan = {
      ...validSimulation,
      plants: [{ id: 'p1', species: 'java_fern', budget: { structure: 1, reserve: 0.2, offshootBuffer: 0, stores: { nitrate: 1, phosphate: 0.1, potassium: 1, iron: 0.01 } }, condition: 100 }],
    };
    expect(PersistedSimulationSchema.safeParse(orphan).success).toBe(false);
  });

  it('validates simulation with hardscape', () => {
    const withHardscape = {
      ...validSimulation,
      equipment: {
        ...validSimulation.equipment,
        hardscape: {
          items: [
            { id: 'rock-1', type: 'neutral_rock', tannins: 0 },
            { id: 'wood-1', type: 'driftwood', tannins: 2400 },
          ],
        },
      },
    };
    expect(PersistedSimulationSchema.safeParse(withHardscape).success).toBe(true);
  });

  it('rejects a plant whose budget holds less than nothing', () => {
    const overdrawn = {
      ...validSimulation,
      plants: [{ id: 'p1', species: 'java_fern', budget: { structure: 1, reserve: -0.1, offshootBuffer: 0, stores: { nitrate: 1, phosphate: 0.1, potassium: 1, iron: 0.01 } }, condition: 100, ...founder('p1') }],
    };
    expect(PersistedSimulationSchema.safeParse(overdrawn).success).toBe(false);
  });

  it('rejects invalid plant species', () => {
    const invalidPlant = {
      ...validSimulation,
      plants: [{ id: 'p1', species: 'invalid_species', budget: { structure: 1, reserve: 0.2, offshootBuffer: 0, stores: { nitrate: 1, phosphate: 0.1, potassium: 1, iron: 0.01 } }, condition: 100, ...founder('p1') }],
    };
    expect(PersistedSimulationSchema.safeParse(invalidPlant).success).toBe(false);
  });

  it('rejects negative tick', () => {
    const negativeTick = { ...validSimulation, tick: -1 };
    expect(PersistedSimulationSchema.safeParse(negativeTick).success).toBe(false);
  });

  it('rejects invalid filter type', () => {
    const invalidFilter = {
      ...validSimulation,
      equipment: {
        ...validSimulation.equipment,
        filter: { enabled: true, type: 'invalid' },
      },
    };
    expect(PersistedSimulationSchema.safeParse(invalidFilter).success).toBe(false);
  });

  it('rejects schedule with invalid hours', () => {
    const invalidSchedule = {
      ...validSimulation,
      equipment: {
        ...validSimulation.equipment,
        light: { enabled: true, par: 50, schedule: { startHour: 25, duration: 8 } },
      },
    };
    expect(PersistedSimulationSchema.safeParse(invalidSchedule).success).toBe(false);
  });

  it('rejects invalid powerhead flow rate', () => {
    const invalidFlow = {
      ...validSimulation,
      equipment: {
        ...validSimulation.equipment,
        powerhead: { enabled: true, flowRateGPH: 500 },
      },
    };
    expect(PersistedSimulationSchema.safeParse(invalidFlow).success).toBe(false);
  });

  const withFish = (fish: object): object => ({ ...validSimulation, fish: [fish] });
  const without = (key: string): object => Object.fromEntries(Object.entries(fishRecord()).filter(([k]) => k !== key));

  it('validates a fish and its energy budget', () => {
    expect(PersistedSimulationSchema.safeParse(withFish(fishRecord({ hardinessOffset: 0.05 }))).success).toBe(true);
  });

  it('accepts negative hardinessOffset', () => {
    expect(PersistedSimulationSchema.safeParse(withFish(fishRecord({ hardinessOffset: -0.07, health: 50 }))).success).toBe(true);
  });

  it('round-trips a fry fish alongside an unhatched clutch', () => {
    const withOffspring = {
      ...withFish(fishRecord({ id: 'fry1', species: 'guppy', size: 20, age: 12, health: 98 })),
      clutches: [{ id: 'c1', species: 'neon_tetra', eggs: 24, development: 0.6 }],
    };
    expect(PersistedSimulationSchema.safeParse(withOffspring).success).toBe(true);
  });

  it('rejects an invalid clutch species', () => {
    const badClutch = {
      ...validSimulation,
      clutches: [{ id: 'c1', species: 'not_a_fish', eggs: 10, development: 0 }],
    };
    expect(PersistedSimulationSchema.safeParse(badClutch).success).toBe(false);
  });

  it.each([0, 24.3])('rejects a clutch of %s eggs', (eggs) => {
    const badClutch = { ...validSimulation, clutches: [{ id: 'c1', species: 'neon_tetra', eggs, development: 0 }] };
    expect(PersistedSimulationSchema.safeParse(badClutch).success).toBe(false);
  });

  it('rejects a fish carrying a key it does not have (strict mode)', () => {
    expect(PersistedSimulationSchema.safeParse(withFish({ ...fishRecord(), mass: 0.5 })).success).toBe(false);
  });

  it('rejects a fish missing hardinessOffset or its budget (strict mode)', () => {
    expect(PersistedSimulationSchema.safeParse(withFish(without('hardinessOffset'))).success).toBe(false);
    expect(PersistedSimulationSchema.safeParse(withFish(without('budget'))).success).toBe(false);
  });

  it('refuses a survival or threshold outside 0–1', () => {
    expect(PersistedSimulationSchema.safeParse(withFish(fishRecord({ survival: 1.1 }))).success).toBe(false);
    expect(PersistedSimulationSchema.safeParse(withFish(fishRecord({ survivalDraw: -0.1 }))).success).toBe(false);
  });

  it('refuses a fish without a load, or with a negative one', () => {
    expect(PersistedSimulationSchema.safeParse(withFish(without('load'))).success).toBe(false);
    const negative = fishRecord({ load: { ammonia: 0, nitrite: -0.1, nitrate: 0, co2: 0 } });
    expect(PersistedSimulationSchema.safeParse(withFish(negative)).success).toBe(false);
  });
});

describe('PersistedStateSchema', () => {
  const validSimulation = {
    tick: 0,
    tank: { capacity: 40, hardscapeSlots: 4 },
    resources: {
      water: 40,
      temperature: 25,
      surface: 1000,
      flow: 100,
      light: 0,
      lightByHour: new Array(24).fill(0),
      airFlow: 0,
      food: { grams: 0, carbon: 0, nutrients: { nitrate: 0, phosphate: 0, potassium: 0, iron: 0 } },
      waste: { grams: 0, carbon: 0, nutrients: { nitrate: 0, phosphate: 0, potassium: 0, iron: 0 } },
      ammonia: 0,
      nitrite: 0,
      nitrate: 0,
      phosphate: 0,
      potassium: 0,
      iron: 0,
      oxygen: 8,
      co2: 5,
      kh: 3000,
      gh: 4000,
      surfaceAob: 0,
      surfaceNob: 0,
      bedAob: 0,
      bedNob: 0,
      mediaAob: 0,
      mediaNob: 0,
    },
    environment: {
      roomTemperature: 22,
      roomCo2: 800,
      roomHumidity: 50,
      tapWaterTemperature: 18,
      tapKh: 4,
      tapGh: 6,
    },
    equipment: {
      heater: { enabled: true, isOn: false, targetTemperature: 25, wattage: 50 },
      lid: { type: 'none' },
      ato: { enabled: false },
      filter: { enabled: true, type: 'hob' },
      powerhead: { enabled: false, flowRateGPH: 240 },
      substrate: {
        type: 'gravel',
        organicReserve: { grams: 0.5, carbon: 0.225, nutrients: { nitrate: 110, phosphate: 10, potassium: 4, iron: 0.1 } },
        khReserve: 0,
        nutrients: { nitrate: 400, phosphate: 60, potassium: 200, iron: 10 },
      },
      hardscape: { items: [] },
      light: { enabled: true, par: 50, schedule: { startHour: 8, duration: 8 } },
      co2Generator: { enabled: false, bubbleRate: 1, isOn: false, schedule: { startHour: 8, duration: 8 } },
      airPump: { enabled: false },
      autoDoser: { enabled: false, doseAmountMl: 2, startHour: 8, dosedToday: false },
      autoFeeder: { enabled: false, amount: 0.1, startHour: 9 },
    },
    plants: [],
    fish: [],
    colonies: [],
    clutches: [],
    algae: emptyBlooms(),
    rng: { seed: 1, counter: 0 },
    alertState: {
      waterLevelCritical: false,
      greenWater: false,
      film: false,
      highAmmonia: false,
      highNitrite: false,
      highNitrate: false,
      lowOxygen: false,
      highCo2: false,
    },
    currentPreset: 'planted',
  };

  const validState = {
    version: PERSISTENCE_VERSION,
    simulation: validSimulation,
    tunableConfig: DEFAULT_CONFIG,
    ui: { units: 'metric', tunablesOpen: false, spineOpen: false, acts: { settings: DEFAULT_SETTINGS, promoted: null }, speed: '1h' },
  };

  it('validates complete valid state', () => {
    expect(PersistedStateSchema.safeParse(validState).success).toBe(true);
  });

  it('rejects mismatched version', () => {
    const wrongVersion = { ...validState, version: 999 };
    expect(PersistedStateSchema.safeParse(wrongVersion).success).toBe(false);
  });

  it('rejects missing version', () => {
    const noVersion = { ...validState };
    delete (noVersion as Record<string, unknown>).version;
    expect(PersistedStateSchema.safeParse(noVersion).success).toBe(false);
  });

  it('rejects missing simulation', () => {
    const noSimulation = { ...validState };
    delete (noSimulation as Record<string, unknown>).simulation;
    expect(PersistedStateSchema.safeParse(noSimulation).success).toBe(false);
  });

  it('rejects extra top-level keys', () => {
    const withExtra = { ...validState, extraField: 'value' };
    expect(PersistedStateSchema.safeParse(withExtra).success).toBe(false);
  });

  const PRIOR_VERSIONS: ReadonlyArray<[number, string]> = [
    [4, 'hardinessOffset'],
    [9, 'plant surplus + supply chain'],
    [10, 'satiation rename + curve'],
    [11, 'algae-as-organism'],
    [12, 'surplus cap config field'],
    [13, 'substrate organic reserve'],
    [14, 'the bacteria gauge and inoculum'],
    [15, 'flow tolerance as a turnover'],
    [16, 'the tank-carried draw stream'],
    [18, 'the collapsed carbon yield'],
    [19, 'the oxygen term every consumer carries'],
    [31, 'the size death threshold'],
    [33, 'satiation, before the gut'],
    [37, 'organics without their composition'],
    [38, 'rates quoted at 25 °C'],
    [39, 'AOB fed on total ammonia'],
  ];

  it('rejects every prior version, so no save survives a breaking bump', () => {
    for (const [version, broke] of PRIOR_VERSIONS) {
      expect(
        PersistedStateSchema.safeParse({ ...validState, version }),
        `version ${version} (${broke}) should be rejected`
      ).toMatchObject({ success: false });
    }
  });

  it('rejects a tank with no stream to resume', () => {
    const streamless: Record<string, unknown> = { ...validState.simulation };
    delete streamless.rng;

    expect(
      PersistedStateSchema.safeParse({ ...validState, simulation: streamless }).success
    ).toBe(false);
  });
});

describe('every fixture the UI offers survives a save', () => {
  const saved = ({ logs: _logs, ...state }: SimulationState): Record<string, unknown> => ({
    ...state,
    currentPreset: 'planted',
  });

  const refused = <T>(offered: readonly T[], build: (value: T) => unknown): T[] =>
    offered.filter((value) => !PersistedSimulationSchema.safeParse(build(value)).success);

  const built = (config: Omit<SimulationConfig, 'tankCapacity'>): Record<string, unknown> =>
    saved(createSimulation({ tankCapacity: 40, ...config }));

  it('heater wattages', () => {
    expect(refused(HEATER_WATTAGE_OPTIONS, (wattage) => built({ heater: { wattage } }))).toEqual([]);
  });

  it('light fixtures', () => {
    expect(refused(LIGHT_PAR_OPTIONS, (par) => built({ light: { par } }))).toEqual([]);
  });

  it('powerhead flow rates', () => {
    expect(
      refused(POWERHEAD_FLOW_RATES, (flowRateGPH) => built({ powerhead: { flowRateGPH } }))
    ).toEqual([]);
  });

  it('CO2 bubble rates', () => {
    expect(
      refused(BUBBLE_RATE_OPTIONS, (bubbleRate) => built({ co2Generator: { bubbleRate } }))
    ).toEqual([]);
  });

  it('auto-doser amounts', () => {
    expect(
      refused(DOSE_AMOUNT_OPTIONS, (doseAmountMl) => built({ autoDoser: { doseAmountMl } }))
    ).toEqual([]);
  });

  it('auto-feeder rations', () => {
    expect(refused(FEED_AMOUNT_OPTIONS, (amount) => built({ autoFeeder: { amount } }))).toEqual([]);
  });

  it('filter types', () => {
    expect(refused(FILTER_TYPES, (type) => built({ filter: { type } }))).toEqual([]);
  });

  it('lid types', () => {
    expect(refused(LID_TYPES, (type) => built({ lid: { type } }))).toEqual([]);
  });

  it('substrate types', () => {
    expect(refused(SUBSTRATE_TYPES, (type) => built({ substrate: { type } }))).toEqual([]);
  });

  it('hardscape types', () => {
    expect(
      refused(HARDSCAPE_TYPES, (type) => built({ hardscape: { items: [{ id: 'h1', type }] } }))
    ).toEqual([]);
  });

  it('tank sizes, in both unit systems', () => {
    const sizes = [...getTankSizeOptions('metric'), ...getTankSizeOptions('imperial')];
    expect(
      refused(sizes, ({ liters }) => saved(createSimulation({ tankCapacity: liters })))
    ).toEqual([]);
  });

  it('plant species', () => {
    const species = Object.keys(PLANT_SPECIES_DATA) as PlantSpecies[];
    expect(
      refused(species, (s) => ({
        ...built({}),
        plants: [{ id: 'p1', species: s, budget: { structure: 1, reserve: 0.2, offshootBuffer: 0, stores: { nitrate: 1, phosphate: 0.1, potassium: 1, iron: 0.01 } }, condition: 100, ...founder('p1') }],
      }))
    ).toEqual([]);
  });

  it('fish species', () => {
    const species = Object.keys(FISH_SPECIES_DATA) as FishSpecies[];
    expect(
      refused(species, (s) => ({
        ...built({}),
        fish: [fishRecord({ id: 'f1', species: s })],
      }))
    ).toEqual([]);
  });
});
