import { describe, it, expect } from 'vitest';
import { plantsDefaults } from '../config/plants.js';
import { floorShare, sizeOf, unitOf } from '../plants/canopy.js';
import {
  addPlant,
  removePlant,
  canAddPlant,
  checkPlantFootprint,
} from './plant-management.js';
import { createSimulation, type Plant, type SimulationState } from '../state.js';
import { calculateFloorArea } from '../core/geometry.js';
import { GROWTH_FORMS, PLANT_SPECIES_DATA, type PlantSpecies } from '../plants/species.js';
import type { SubstrateType } from '../equipment/substrate.js';
import type { ActionResult } from './types.js';
import { DEFAULT_PLANT_SIZE, MIN_PLANTABLE_SIZE } from '../plants/create-plant.js';
import { produce } from 'immer';
import { plantRecord } from '../tests/plant.js';
import { LEAN, organicsCloseTo } from '../tests/organics.js';
import { addOrganics, portion, scaleOrganics } from '../core/organics.js';

const SMALL = 19;
const FERN_FOOTPRINT = GROWTH_FORMS.attached.footprintCm2;
/** Java ferns that leave the small tank's floor with room for one more and no second. */
const FERNS_TO_LAST_GAP = Math.floor(calculateFloorArea(SMALL) / FERN_FOOTPRINT) - 1;

function plant(id: string, size = 50): Plant {
  return plantRecord({ id, species: 'java_fern', size });
}

function planted(count: number, size = 50): SimulationState {
  return produce(createSimulation({ tankCapacity: SMALL }), (draft) => {
    for (let i = 0; i < count; i++) draft.plants.push(plant(`plant_${i}`, size));
  });
}

function onSubstrate(type: SubstrateType): SimulationState {
  return produce(createSimulation({ tankCapacity: 100 }), (draft) => {
    draft.equipment.substrate.type = type;
  });
}

const add = (
  state: SimulationState,
  species: PlantSpecies,
  initialSize?: number
): ActionResult =>
  addPlant(state, { type: 'addPlant', species, initialSize }, plantsDefaults);

describe('canAddPlant / checkPlantFootprint', () => {
  it('fits a unit while its footprint fits the floor left free', () => {
    const state = planted(FERNS_TO_LAST_GAP);
    const free = calculateFloorArea(SMALL) - FERNS_TO_LAST_GAP * FERN_FOOTPRINT;

    expect(canAddPlant(state, 'java_fern')).toBe(true);
    expect(checkPlantFootprint(state.plants, 'java_fern', SMALL)).toEqual({
      ok: true,
      message: '',
      free,
      needed: FERN_FOOTPRINT,
    });
  });

  it('refuses when the planted footprints and the new one overrun the floor, in the words addPlant emits', () => {
    const state = planted(FERNS_TO_LAST_GAP);
    const footprint = checkPlantFootprint(state.plants, 'amazon_sword', SMALL);

    expect(canAddPlant(state, 'amazon_sword')).toBe(false);
    expect(footprint.ok).toBe(false);
    expect(footprint.message).toBe(
      `Not enough floor: ${Math.floor(footprint.free)} cm² free, Amazon Sword needs ${GROWTH_FORMS.rosette.footprintCm2}`
    );
    expect(add(state, 'amazon_sword').message).toBe(footprint.message);
  });

  it('counts a seedling as the grown unit it will be', () => {
    const seedlings = checkPlantFootprint(planted(FERNS_TO_LAST_GAP, 1).plants, 'java_fern', SMALL);
    const grown = checkPlantFootprint(planted(FERNS_TO_LAST_GAP, 100).plants, 'java_fern', SMALL);
    expect(seedlings).toEqual(grown);
  });
});

describe('addPlant', () => {
  it('plants the species at the default size, with a fresh id, and logs it', () => {
    let state = onSubstrate('none');
    state = add(state, 'java_fern').state;
    const result = add(state, 'java_fern');
    const [first, second] = result.state.plants;
    const log = result.state.logs.at(-1)!;

    expect(result.state.plants).toHaveLength(2);
    expect(second.species).toBe('java_fern');
    expect(sizeOf(second)).toBeCloseTo(DEFAULT_PLANT_SIZE, 9);
    expect(second.id).not.toBe(first.id);
    expect(result.message).toBe('Added Java Fern');
    expect(result.state.logs).toHaveLength(state.logs.length + 1);
    expect(log).toMatchObject({ source: 'user', severity: 'info' });
    expect(log.message).toContain('Java Fern');
    expect(log.message).toContain(`${DEFAULT_PLANT_SIZE}%`);
  });

  it.each([MIN_PLANTABLE_SIZE, 10, 100])('takes an initial size of %d%%', (initialSize) => {
    const result = add(onSubstrate('none'), 'java_fern', initialSize);
    expect(sizeOf(result.state.plants[0])).toBeCloseTo(initialSize, 9);
    expect(result.state.logs.at(-1)!.message).toContain(`${initialSize}%`);
  });

  it.each([-10, 0, MIN_PLANTABLE_SIZE - 0.1, 100.5, 250, NaN])('refuses an initial size of %d', (initialSize) => {
    const state = onSubstrate('none');
    const result = add(state, 'java_fern', initialSize);

    expect(result.state).toBe(state);
    expect(result.message).toContain('Invalid initial size');
  });

  it.each<SubstrateType>(['none', 'sand', 'gravel', 'aqua_soil'])('plants every species in a bed of %s', (substrate) => {
    for (const species of Object.keys(PLANT_SPECIES_DATA) as PlantSpecies[]) {
      expect(add(onSubstrate(substrate), species).state.plants).toHaveLength(1);
    }
  });
});

describe('removePlant', () => {
  const twoPlants = (): SimulationState =>
    add(add(onSubstrate('none'), 'java_fern').state, 'anubias').state;

  it('removes the plant by id, keeps the rest, and logs it', () => {
    const state = twoPlants();
    const [fern, anubias] = state.plants;
    const result = removePlant(state, { type: 'removePlant', plantId: fern.id });

    expect(result.state.plants).toEqual([anubias]);
    expect(result.message).toBe('Removed Java Fern');
    expect(result.state.logs).toHaveLength(state.logs.length + 1);
    expect(result.state.logs.at(-1)!.message).toContain('Java Fern');
    expect(state.plants).toHaveLength(2);
  });

  it('stirs its footprint share of the bed when it uproots a rooted plant, the content pro rata', () => {
    const soil = produce(createSimulation({ tankCapacity: 100, substrate: { type: 'aqua_soil' } }), (draft) => {
      draft.resources.surfaceComammox = 1000;
      draft.equipment.substrate.organicReserve = portion(LEAN, 2);
    });
    const sword = add(soil, 'amazon_sword').state;
    const result = removePlant(sword, { type: 'removePlant', plantId: sword.plants[0].id });
    const share = floorShare(unitOf(sword.plants[0]), sword.tank.capacity);
    const reserve = sword.equipment.substrate.organicReserve;

    expect(reserve.grams).toBeGreaterThan(0);
    expect(result.state.equipment.substrate.organicReserve).toEqual(organicsCloseTo(scaleOrganics(reserve, 1 - share)));
    expect(result.state.resources.waste).toEqual(
      organicsCloseTo(addOrganics(sword.resources.waste, scaleOrganics(reserve, share)))
    );
    expect(result.state.resources.surfaceComammox).toBeLessThan(1000);
  });

  it('takes an epiphyte off the hardscape without touching the bed', () => {
    const soil = produce(
      createSimulation({ tankCapacity: 100, substrate: { type: 'aqua_soil' } }),
      (draft) => void (draft.resources.surfaceComammox = 1000)
    );
    const fern = add(soil, 'java_fern').state;
    const result = removePlant(fern, { type: 'removePlant', plantId: fern.plants[0].id });

    expect(result.state.equipment.substrate).toEqual(fern.equipment.substrate);
    expect(result.state.resources).toEqual(fern.resources);
  });

  it.each(['nonexistent_id', ''])('leaves the tank alone for an unknown id %j', (plantId) => {
    const state = twoPlants();
    const result = removePlant(state, { type: 'removePlant', plantId });

    expect(result.state).toBe(state);
    expect(result.message).toBe('Plant not found');
  });
});
