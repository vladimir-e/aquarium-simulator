import { produce } from 'immer';
import type { Plant, SimulationState } from '../tank/state.js';
import { PLANT_SPECIES_DATA } from '../flora/plants/species.js';
import { unmoved } from '../tank/effects.js';
import { isPlantableSize, MIN_PLANTABLE_SIZE } from '../flora/plants/create-plant.js';
import { sizeOf } from '../flora/plants/canopy.js';
import { scaleFlora } from '../flora/flora-budget.js';
import { done, idle, refused, userLine } from './result.js';
import type { Handled, TrimPlantsAction } from './types.js';

type TrimScope = Omit<TrimPlantsAction, 'type'>;

/** Whether a trim cuts this plant: over the target, and the plant or family it names if it names one. */
function cuts({ targetSize, plantId, familyId }: TrimScope): (plant: Plant) => boolean {
  return (plant) =>
    sizeOf(plant) > targetSize &&
    (plantId !== undefined ? plant.id === plantId : familyId === undefined || plant.familyId === familyId);
}

/** Whether `trimPlants` would cut anything: a plantable target, and a plant in its scope over it. */
export function canTrimPlants(state: SimulationState, scope: TrimScope): boolean {
  return isPlantableSize(scope.targetSize) && state.plants.some(cuts(scope));
}

/**
 * Cuts one plant down to `targetSize`, or every plant over it, of one family
 * where `familyId` names it. What is cut leaves the tank, its reserve and stores
 * with it, and none of it is waste.
 */
export function trimPlants(state: SimulationState, action: TrimPlantsAction): Handled {
  const { targetSize, plantId, familyId } = action;

  if (!isPlantableSize(targetSize)) {
    return refused(state, `Invalid target size for trimming (must be a number in [${MIN_PLANTABLE_SIZE}, 100])`);
  }

  return plantId === undefined
    ? trimBulk(state, targetSize, familyId)
    : trimSingle(state, targetSize, plantId);
}

/** Cut a plant down to `targetSize`, every pool of its budget pro rata. */
function trimTo(plant: Plant, targetSize: number): void {
  plant.budget = scaleFlora(plant.budget, targetSize / sizeOf(plant));
}

function trimBulk(state: SimulationState, targetSize: number, familyId?: string): Handled {
  const trims = cuts({ targetSize, familyId });
  const plantsToTrim = state.plants.filter(trims);
  if (plantsToTrim.length === 0) {
    return idle(state, `No plants above ${targetSize}% to trim`);
  }

  const totalTrimmed = plantsToTrim.reduce(
    (sum, p) => sum + (sizeOf(p) - targetSize),
    0
  );

  const newState = produce(state, (draft) => {
    for (const plant of draft.plants) {
      if (trims(plant)) trimTo(plant, targetSize);
    }
  });

  const message = `Trimmed ${plantsToTrim.length} plant(s) to ${targetSize}%`;
  return done(unmoved(newState), message, [userLine(state, `${message} (${totalTrimmed.toFixed(0)}% total removed)`)]);
}

function trimSingle(
  state: SimulationState,
  targetSize: number,
  plantId: string
): Handled {
  const plant = state.plants.find((p) => p.id === plantId);
  if (!plant) {
    return refused(state, `Plant not found`);
  }
  if (sizeOf(plant) <= targetSize) {
    const speciesName = PLANT_SPECIES_DATA[plant.species].name;
    return idle(state, `${speciesName} is already at or below ${targetSize}%`);
  }

  const speciesName = PLANT_SPECIES_DATA[plant.species].name;
  const removed = sizeOf(plant) - targetSize;

  const newState = produce(state, (draft) => {
    const target = draft.plants.find((p) => p.id === plantId);
    if (!target) return;
    trimTo(target, targetSize);
  });

  const message = `Trimmed ${speciesName} to ${targetSize}% (${removed.toFixed(0)}% removed)`;
  return done(unmoved(newState), message, [userLine(state, message)]);
}
