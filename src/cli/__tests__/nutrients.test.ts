import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import {
  DEFAULT_CONFIG,
  alertLines,
  createSimulation,
  getSubstrateNutrients,
  type PlantSpecies,
  type SimulationState,
} from '../../simulation/index.js';
import type { Nutrient } from '../../simulation/config/index.js';
import { withStores } from '../../simulation/tests/plant.js';
import { stock } from '../../simulation/tests/stocking.js';
import { plantingStores } from '../../readings/index.js';
import { nutrientAlert } from '../nutrients.js';

const RICH = { nitrate: 20, phosphate: 2, potassium: 10, iron: 0.2 };

interface Planted {
  species?: PlantSpecies;
  /** ppm in the water. */
  water?: Partial<Record<Nutrient, number>>;
  /** Share of a fresh bag of aqua soil's nutrients the bed holds. */
  bed?: number;
  /** Each store's fill. */
  stores?: Partial<Record<Nutrient, number>>;
  ammonia?: number;
  isBare?: boolean;
}

function planted({ species = 'java_fern', water = RICH, bed = 1, stores = {}, ammonia = 0, isBare = false }: Planted): SimulationState {
  const tank = stock(createSimulation({ tankCapacity: 200, substrate: { type: 'aqua_soil' } }, 1), { type: 'addPlant', species });
  const soil = getSubstrateNutrients('aqua_soil', 200);
  return produce(tank, (draft) => {
    const { resources, equipment } = draft;
    for (const n of Object.keys(RICH) as Nutrient[]) {
      resources[n] = (water[n] ?? 0) * resources.water;
      equipment.substrate.nutrients[n] = bed * soil[n];
    }
    resources.ammonia = ammonia * resources.water;
    if (isBare) equipment.substrate.type = 'none';
    draft.plants = draft.plants.map((plant) => withStores(plant, stores));
  });
}

const said = (tank: Planted): string | null => {
  const state = planted(tank);
  return nutrientAlert(state, plantingStores(state, DEFAULT_CONFIG), DEFAULT_CONFIG);
};

describe('what is said of the nutrients', () => {
  it('is nothing where the plants go short of nothing', () => {
    expect(said({})).toBeNull();
    expect(said({ stores: { phosphate: 0 } })).toBeNull();
  });

  it('names the one depleted, counts several, and says once that nothing is dosed', () => {
    expect(said({ water: { ...RICH, iron: 0 } })).toBe('Fe depleted');
    expect(said({ water: { nitrate: 20 } })).toBe('3 nutrients depleted');
    expect(said({ water: {} })).toBe('nothing dosed');
  });

  it('counts ammonia as nitrogen', () => {
    expect(said({ water: { ...RICH, nitrate: 0 } })).toBe('NO₃ depleted');
    expect(said({ water: { ...RICH, nitrate: 0 }, ammonia: 0.05 })).toBeNull();
  });

  it('says short once a store has run down with too little in the water to fill it', () => {
    expect(said({ water: { ...RICH, phosphate: 0 }, stores: { phosphate: 0 } })).toBe('PO₄ short');
  });

  it('says what the bed lacks beside what the water does, where something roots in it', () => {
    expect(said({ bed: 0 })).toBeNull();
    expect(said({ species: 'amazon_sword', bed: 0 })).toBe('bed empty');
    expect(said({ species: 'amazon_sword', bed: 0.01, stores: { nitrate: 0 } })).toBe('bed short');
    expect(said({ species: 'amazon_sword', isBare: true })).toBe('no bed');
    expect(said({ species: 'amazon_sword', bed: 0, water: {} })).toBe('nothing dosed · bed empty');
  });

  it('says nitrate is high before any shortage', () => {
    expect(said({ water: { nitrate: 1000 } })).toBe('NO₃ high');
  });

  it('calls nitrate high past the line its alert fires at', () => {
    const line = alertLines({ fish: [], colonies: [] }).nitrate;
    expect(said({ water: { ...RICH, nitrate: 0.99 * line } })).toBeNull();
    expect(said({ water: { ...RICH, nitrate: 1.01 * line } })).toBe('NO₃ high');
  });
});
