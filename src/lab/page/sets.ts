import {
  fishMass,
  headCount,
  isColonySpecies,
  isPowered,
  sizeOf,
  totalFishMass,
  type ColonySpecies,
  type SimulationState,
} from '../../index.js';
import { READINGS, type ReadingId } from '../../readings/index.js';
import { GAUGES, say, sayWithUnit, type GaugeId } from '../bands/gauges.js';
import { drawingOf, isAnimal, type Species } from '../draw/catalogue.js';
import { ago, hourName, total } from '../figures.js';
import { lacksPower } from '../hands/devices.js';
import { rationOf, sayFood } from '../hands/feeding.js';
import { lastDone } from '../hands/record.js';
import { lastAte, preyedOn, sayPreyed } from '../lenses/condition.js';
import { sayClogged } from '../lenses/leaders.js';
import { speciesHeld } from '../lenses/species.js';
import type { HandId, LabTank } from '../terms.js';

const reads = (id: GaugeId, state: SimulationState): string => sayWithUnit(id, GAUGES[id].read(state));
const share = (part: number, whole: number): string => `${Math.round((100 * part) / (whole || 1))}%`;
const counted = (count: number, species: Species): string => `${count} ${count === 1 ? drawingOf(species).one : drawingOf(species).many}`;

/** When a hand was last laid on, as a line of its own; nothing where nobody is known to have done it. */
function since(tank: LabTank, hand: HandId, says: string): string[] {
  const last = lastDone(tank, hand);
  return last === null ? [] : [`${says} ${ago(tank.state.tick - last)}`];
}

const lampSays = (state: SimulationState): string => {
  const { light } = state.equipment;
  return isPowered(light) ? `the lamp burns ${hourName(light.schedule.startHour)} to ${hourName(light.schedule.startHour + light.schedule.duration)}` : lacksPower(state, 'light') ? 'the lamp has no power' : 'no lamp is burning';
};

const plantFood = (state: SimulationState): string => `${reads('nitrate', state)} of nitrate and ${reads('phosphate', state)} of phosphate`;

const kinds = (tank: LabTank, isOne: (species: Species) => boolean): string[] =>
  speciesHeld(tank)
    .filter(({ species }) => isOne(species))
    .sort((a, b) => b.count - a.count)
    .slice(0, 3)
    .map(({ species, count }) => counted(count, species));

const isFish = (species: Species): boolean => isAnimal(species) && !isColonySpecies(species);
const isPlant = (species: Species): boolean => !isAnimal(species);

/** What the fish here take of some of its animals, as a line of its own: eaten whole, it shows in no condition. */
function eatenOf(tank: Pick<LabTank, 'state' | 'day'>, isOne: (species: Species) => boolean): string[] {
  const lived = [...new Set(tank.day.flatMap(({ fares }) => Object.keys(fares) as Species[]))].filter(isOne);
  const pace = sayPreyed(total(lived.map((species) => preyedOn(tank, species))));
  return pace ? [`${lived.every(isFish) ? 'larger fish' : 'fish'} eat ${pace}`] : [];
}

/** The floor the plants stand on, which they can fill more than once. */
function floorSays(state: SimulationState): string {
  const cover = GAUGES.cover.read(state) ?? 0;
  return cover > 100 ? 'the whole floor and more' : `${sayWithUnit('cover', cover)} of the floor`;
}

const colony = (species: ColonySpecies) => (tank: LabTank): string[] => {
  const { state } = tank;
  const held = state.colonies.find((one) => one.species === species);
  if (!held) return [];
  const heads = headCount(held);
  return [counted(Math.round(heads), species), `${((READINGS[`${species}_mass`].read(state) ?? 0) / heads).toFixed(2)} g each`, ...eatenOf(tank, (each) => each === species)];
};

/** What stands behind a reading that is no stock, off the tank as it stands. */
export const SETS: Partial<Record<ReadingId, (tank: LabTank) => string[]>> = {
  nh3: ({ state }) => {
    const [free, all] = [READINGS.nh3.read(state) ?? 0, READINGS.tan.read(state) ?? 0];
    return [`${all > 0 ? ((100 * free) / all).toFixed(1) : 0}% of ${reads('ammonia', state)}`, `at pH ${say('ph', GAUGES.ph.read(state))} and ${reads('temperature', state)}`];
  },
  ph: ({ state }) => [`${reads('co2', state)} of CO₂ pulls it down`, `${reads('kh', state)} of carbonate holds it up`],
  filter_flow: ({ state }) => {
    const [{ filter }, clogged] = [state.equipment, sayClogged(state)];
    return isPowered(filter) ? [`turns the tank over ${(READINGS.filter_flow.read(state) / state.tank.capacity).toFixed(1)} times an hour`, `${reads('debris', state)} of dirt in its media ${clogged ? `holds back ${clogged} of its rating` : 'hardly slows it'}`] : [lacksPower(state, 'filter') ? 'the filter has no power' : 'the filter is off'];
  },
  light: ({ state }) => {
    const { light } = state.equipment;
    const best = Math.max(0, ...state.resources.lightByHour);
    return [`${light.par} PAR at the lamp`, ...(isPowered(light) && best > 0 ? [`${share(light.par - best, light.par)} lost on the way down`] : []), lampSays(state)];
  },
  floor_par: ({ state }) => [`${state.equipment.light.par} PAR at the lamp`, state.plants.length > 0 ? `leaves take ${reads('shade', state)} of what the water leaves` : 'no leaves in the way'],
  shade: ({ state }) => [`${state.plants.length} ${state.plants.length === 1 ? 'plant' : 'plants'} over ${floorSays(state)}`],
  cover: (tank) => kinds(tank, isPlant),
  green_water: (tank) => [`${plantFood(tank.state)} to live on`, lampSays(tank.state), ...since(tank, 'waterChange', 'water changed')],
  film: (tank) => [`${plantFood(tank.state)} to live on`, ...since(tank, 'scrubAlgae', 'scrubbed'), ...kinds(tank, (species) => isColonySpecies(species)).slice(0, 1).map((crew) => `${crew} to graze it`)],
  fish: (tank) => [...kinds(tank, isFish), ...eatenOf(tank, isFish)],
  fry: ({ state, day }) => [`${state.fish.length} fish in all`, ...eatenOf({ state, day }, isFish), state.plants.length > 0 ? `${floorSays(state)} planted to hide in` : 'no plants to hide in'],
  animals_died: (tank) => kinds(tank, isAnimal).map((each) => `${each} living here now`),
  fish_mass: ({ state }) => {
    const heaviest = state.fish.reduce((a, b) => (fishMass(b) > fishMass(a) ? b : a));
    return [`${totalFishMass(state.fish).toFixed(1)} g between ${state.fish.length}`, `the heaviest, one of the ${drawingOf(heaviest.species).many}, ${fishMass(heaviest).toFixed(1)} g`];
  },
  fish_reserve: (tank) => {
    const { state } = tank;
    const ate = state.fish.flatMap((fish) => lastAte(tank, fish) ?? []);
    return [...(ate.length > 0 ? [`last ate ${ago(state.tick - Math.max(...ate))}`] : []), ...(state.fish.length > 0 ? [`a day’s ration for all of them is ${sayFood(rationOf(state))}`] : []), `${reads('food', state)} of food still in the water`];
  },
  pest_snail_mass: colony('pest_snail'),
  nerite_mass: colony('nerite'),
  cherry_shrimp_mass: colony('cherry_shrimp'),
  amano_shrimp_mass: colony('amano_shrimp'),
  plants: (tank) => kinds(tank, isPlant),
  plant_size: ({ state }) => (state.plants.length === 0 ? [] : [`${state.plants.length} of them`, `${Math.round(state.plants.reduce((sum, plant) => sum + sizeOf(plant), 0) / state.plants.length)}% grown on average`]),
  plants_died: ({ state }) => [`${state.plants.length} standing now`],
};
