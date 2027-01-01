import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import {
  DEFAULT_CONFIG,
  applyAction,
  createSimulation,
  fillAtDroop,
  growthFormOf,
  mapNutrients,
  plantParams,
  storeFill,
  storeGap,
  type Nutrient,
  type Plant,
  type PlantSpecies,
  type SimulationState,
} from '../simulation/index.js';
import { plantingStores } from './index.js';

const config = DEFAULT_CONFIG;

const planted = (...kinds: PlantSpecies[]): SimulationState =>
  kinds.reduce(
    (state, species) => applyAction(state, { type: 'addPlant', species }).state,
    createSimulation({ tankCapacity: 200, substrate: { type: 'aqua_soil' } }, 1)
  );

function withStores(plant: Plant, fill: Partial<Record<Nutrient, number>>): Plant {
  const filled = storeFill(plant.budget, plantParams(plant.species, config.plants));
  return { ...plant, budget: { ...plant.budget, stores: mapNutrients((n) => (plant.budget.stores[n] * (fill[n] ?? filled[n])) / filled[n]) } };
}

const filled = (state: SimulationState, fill: Partial<Record<Nutrient, number>>): SimulationState => ({
  ...state,
  plants: state.plants.map((plant) => withStores(plant, fill)),
});

const ironOf = (state: SimulationState, mg: number): SimulationState => produce(state, (draft) => void (draft.resources.iron = mg));

const edge = fillAtDroop(plantParams('java_fern', config.plants), config.plants.droopEdge).iron;

describe('the planting’s stores', () => {
  it('are read pool by pool off the plants that feed there, the lowest-running store of each nutrient', () => {
    const [fern, sword] = filled(planted('java_fern', 'amazon_sword'), { phosphate: 0.6 }).plants;
    const state = { ...planted('java_fern', 'amazon_sword'), plants: [withStores(fern!, { phosphate: 0.2 }), sword!] };
    const { water, bed } = plantingStores(state, config);
    expect(water!.phosphate.fill).toBeCloseTo(0.2, 12);
    expect(bed!.phosphate.fill).toBeCloseTo(0.6, 12);
  });

  it('are short of a nutrient only under the Droop edge, with less in the pool than they lack', () => {
    const fern = planted('java_fern');
    const starved = filled(fern, { iron: 0.5 * edge });
    const lacks = storeGap(starved.plants[0]!.budget, plantParams('java_fern', config.plants)).iron;
    const short = (state: SimulationState): Nutrient[] => (Object.entries(plantingStores(state, config).water!) as [Nutrient, { short: boolean }][]).filter(([, { short }]) => short).map(([n]) => n);

    expect(short(ironOf(starved, 0))).toEqual(['iron']);
    expect(short(ironOf(starved, 0.5 * lacks))).toEqual(['iron']);
    expect(short(ironOf(starved, 1.01 * lacks))).toEqual([]);
    expect(short(ironOf(filled(fern, { iron: 1.01 * edge }), 0))).toEqual([]);
  });

  it('weigh what a plant lacks by the share of its feeding done from the pool', () => {
    const sword = filled(planted('amazon_sword'), { iron: 0 });
    const roots = growthFormOf('amazon_sword').rootShare;
    const lacks = storeGap(sword.plants[0]!.budget, plantParams('amazon_sword', config.plants)).iron;
    const isShort = (mg: number): boolean => plantingStores(ironOf(sword, mg), config).water!.iron.short;
    expect(isShort(0.99 * (1 - roots) * lacks)).toBe(true);
    expect(isShort(1.01 * (1 - roots) * lacks)).toBe(false);
  });

  it('read full where a shed left them past it', () => {
    expect(plantingStores(filled(planted('java_fern'), { iron: 1.5 }), config).water!.iron.fill).toBe(1);
  });

  it('are none in a pool nothing feeds from, and none at all in a dry tank', () => {
    expect(plantingStores(planted('java_fern'), config).bed).toBeNull();
    const dry = produce(planted('amazon_sword'), (draft) => void (draft.resources.water = 0));
    expect(plantingStores(dry, config)).toEqual({ water: null, bed: null });
  });
});
