import {
  ALGAE_KINDS,
  COLONY_SPECIES_DATA,
  PLANT_SPECIES_DATA,
  animalLength,
  bloomCoverage,
  fishLength,
  getHourOfDay,
  getLightOutput,
  headCount,
  plantHeight,
  sizeOf,
  type AlgaeKind,
  type Equipment,
  type FilterType,
  type GrowthForm,
  type HardscapeType,
  type Plant,
  type PlantSpecies,
  type SimulationState,
  type SubstrateType,
  isPowered,
} from '../../index.js';
import { ANIMALS, HARDSCAPE, PLANTS, type AnimalSpecies, type Stand, type SwimLevel } from '../draw/catalogue.js';
import { numberOf, random, seedOf, spread } from '../draw/random.js';
import { movedBy, type LastHour, type ToldCause } from '../run/hour.js';
import type { DeviceId } from '../terms.js';
import { boxOf, engineDepth, inches, type Box } from './box.js';

/** A place in the tank, inches: across from its middle, up from the glass floor, back from the front pane. */
export interface Place {
  x: number;
  y: number;
  z: number;
}

export interface Animal extends Place {
  id: string;
  species: AnimalSpecies;
  level: SwimLevel;
  length: number;
  facing: 1 | -1;
  seed: number;
}

export interface Planted extends Place {
  id: string;
  species: PlantSpecies;
  form: GrowthForm;
  height: number;
  /** 0–1 of its grown unit. */
  fullness: number;
  seed: number;
}

export interface Piece extends Place {
  id: string;
  type: HardscapeType;
  seed: number;
  scale: number;
  flipped: boolean;
}

/** What is drawn in the water or on the rim: the filter goes by its type, the lamp and the lid with the glass, the bed and the scape as what they are. */
export type Fitted = Exclude<keyof Equipment, 'filter' | 'light' | 'lid' | 'substrate' | 'hardscape'>;

export interface Kit {
  filter: { type: FilterType; running: boolean } | null;
  lamp: boolean;
  lid: boolean;
  /** Each as it stands: with power, and for the two that rest between hours of work, at it in the last one; null for one the tank does not have. */
  devices: Record<Fitted, { running: boolean } | null>;
}

/** Everything a tank shows, laid out in inches: what is drawn is read off this and nothing else. */
export interface Scene {
  box: Box;
  /** Inches of water over the glass floor. */
  waterline: number;
  bed: Exclude<SubstrateType, 'none'> | null;
  /** 0–1: how thick the mulm lies. */
  mulm: number;
  hardscape: Piece[];
  plants: Planted[];
  animals: Animal[];
  blooms: Record<AlgaeKind, number>;
  kit: Kit;
}

/** Height of the bed at a place on it: it rises toward the back pane and rolls a little. */
export function bedHeight({ box, bed }: Pick<Scene, 'box' | 'bed'>, x: number, z: number): number {
  if (bed === null) return 0.3;
  const scale = box.height / 20;
  return 1.7 * Math.sqrt(scale) + 0.3 + (z / box.depth) * 1.5 * scale + Math.sin(x * 0.21 + 1) * 0.18;
}

type Spot = readonly [across: number, back: number, lift?: number];

/** `x` held far enough from the end panes for something reaching so far either side of it. */
function inside(x: number, { width }: Box, reach: number): number {
  const room = Math.max(0, width / 2 - reach);
  return Math.max(-room, Math.min(room, x));
}

const WOOD: readonly Spot[] = [[-0.1, 0.5], [0.27, 0.62], [-0.3, 0.7]];
const WOOD_SCALE = [1.13, 0.88, 1] as const;
const STONE: readonly Spot[] = [[0.12, 0.3], [-0.3, 0.3], [0.33, 0.36], [-0.06, 0.42]];

/** Each piece goes by the number its own id ends on, no two in a tank alike, so lifting one never moves another. */
function layHardscape(state: SimulationState, ground: Pick<Scene, 'box' | 'bed'>): Piece[] {
  const { box } = ground;
  return state.equipment.hardscape.items.map(({ id, type }) => {
    const wood = type === 'driftwood';
    const index = numberOf(id);
    const spots = wood ? WOOD : STONE;
    const [across, back] = spots[index % spots.length]!;
    const round = Math.floor(index / spots.length);
    const scale = wood
      ? WOOD_SCALE[index % WOOD_SCALE.length]! * Math.min(1, box.width / 40 + 0.12)
      : (index === 0 ? 0.98 : 0.74) * Math.min(1, box.width / 44 + 0.2);
    const x = inside((across + round * 0.13) * box.width, box, HARDSCAPE[type].reach * scale);
    const z = Math.min(0.9, back + round * 0.11) * box.depth;
    return {
      id,
      type,
      x,
      y: bedHeight(ground, x, z) - 0.15,
      z,
      seed: wood ? 4 + index * 8 : 5 + index * 3,
      scale,
      flipped: wood && index % 2 === 1,
    };
  });
}

/** The spots of a stand from left to right, and how far apart plants that share one are set, of the tank each way. */
const STANDS: Record<Exclude<Stand, 'carpet'>, { spots: readonly Spot[]; loose: number }> = {
  'on wood': { spots: [[-0.22, 0.62, 0.4], [-0.13, 0.62, 2.4], [-0.02, 0.55, 4.4], [0.06, 0.64, 3.6], [0.18, 0.7, 1.5], [0.27, 0.68, 1.7]], loose: 0.03 },
  'by wood': { spots: [[-0.36, 0.3], [-0.19, 0.4], [0.02, 0.34], [0.2, 0.4], [0.38, 0.4]], loose: 0.06 },
  back: { spots: [[-0.41, 0.42], [-0.36, 0.72], [-0.24, 0.88], [-0.1, 0.92], [0.1, 0.92], [0.24, 0.9], [0.36, 0.8]], loose: 0.1 },
};

/** How far from the end panes a form stands, for each inch of its height. */
const ELBOW_ROOM: Record<GrowthForm, number> = { rosette: 0.42, attached: 0.62, carpet: 0 };

/**
 * Where a plant stands, off its own id alone, so nothing that happens to another
 * ever moves it. The engine counts ids up through the tank's life, by two a
 * planting, and halved they run through the spread in order.
 */
function spotFor(id: string, stand: Stand, onWood: boolean): Spot {
  const n = Number.parseInt(id.slice(id.lastIndexOf('_') + 1), 36);
  const [u, v] = spread(n / 2);
  if (stand === 'carpet') return [(u - 0.5) * 0.92, 0.08 + v * 0.72];
  const { spots, loose } = STANDS[stand];
  const along = u * spots.length;
  const [across, back, lift = 0] = spots[Math.floor(along)]!;
  return [across + ((along % 1) - 0.5) * loose, Math.min(0.95, back + (v - 0.5) * loose), onWood ? lift : 0];
}

function layPlants(plants: Plant[], capacity: number, waterline: number, ground: Pick<Scene, 'box' | 'bed' | 'hardscape'>): Planted[] {
  const { box, hardscape } = ground;
  const onWood = hardscape.some(({ type }) => type === 'driftwood');
  return plants.map((plant) => {
    const { id, species } = plant;
    const { growthForm: form } = PLANT_SPECIES_DATA[species];
    const [across, back, lift = 0] = spotFor(id, PLANTS[species].stand, onWood);
    const size = sizeOf(plant);
    const grown = inches(plantHeight({ species, size }, engineDepth(capacity)));
    const [x, z] = [inside(across * box.width, box, grown * ELBOW_ROOM[form]), back * box.depth];
    const y = bedHeight(ground, x, z) - 0.15 + lift * Math.min(1, box.height / 18);
    return {
      id,
      species,
      form,
      x,
      y,
      z,
      height: Math.max(0.5, Math.min(grown, waterline - y)),
      fullness: Math.min(1, size / 100),
      seed: seedOf(id) % 997,
    };
  });
}

const OPEN_WATER: readonly Spot[] = [[0.17, 0.3, 0.38], [-0.33, 0.62, 0.62], [0.3, 0.72, 0.62], [0.42, 0.8, 0.46], [-0.12, 0.5, 0.66], [0.05, 0.4, 0.7]];

/** Snails and shrimp drawn at most: a colony past it is drawn as a crowd, and counted on its chip. */
const CROWD = 160;

interface Swimmer {
  id: string;
  species: AnimalSpecies;
  length: number;
  order: number;
}

function swimmers({ fish, colonies }: SimulationState): Swimmer[] {
  const lines = new Map<AnimalSpecies, number>();
  return [
    ...fish.map((one) => {
      const order = lines.get(one.species) ?? 0;
      lines.set(one.species, order + 1);
      return { id: one.id, species: one.species, length: inches(fishLength(one)), order };
    }),
    ...colonies.flatMap((colony) => {
      const heads = Math.round(headCount(colony));
      const length = inches(animalLength(colony.species, COLONY_SPECIES_DATA[colony.species].meanSize));
      return Array.from({ length: Math.min(heads, CROWD) }, (_, i) => {
        const id = `${colony.species}_${i}`;
        return { id, species: colony.species, length: length * (0.8 + random(seedOf(id))() * 0.4), order: i };
      });
    }),
  ];
}

function layAnimals(state: SimulationState, ground: Pick<Scene, 'box' | 'bed' | 'waterline'>): Animal[] {
  const { box, waterline } = ground;
  const all = swimmers(state);
  const count = (species: AnimalSpecies): number => all.filter((one) => one.species === species).length;
  const schools = [...new Set(all.map(({ species }) => species))].filter((species) => ANIMALS[species].level === 'school');

  return all.map(({ id, species, length, order }) => {
    const { level, frame } = ANIMALS[species];
    const [, above, , below] = frame.map((reach) => Math.abs(reach) * length) as [number, number, number, number];
    const seed = seedOf(id);
    const next = random(seed);
    const [u, v] = spread(order + 1);
    let place: Place;
    let facing: 1 | -1 = next() > 0.5 ? 1 : -1;

    if (level === 'school') {
      const school = schools.indexOf(species);
      const reach = Math.min(1.25, Math.sqrt(count(species) / 20));
      const [angle, out] = [order * 2.39996, Math.sqrt(u)];
      place = {
        x: ([0.04, -0.24, 0.26][school % 3]! + Math.cos(angle) * out * 0.16 * reach) * box.width,
        y: (0.58 - (school % 2) * 0.2 + Math.sin(angle) * out * 0.11 * reach) * waterline,
        z: (0.12 + v * 0.4) * box.depth,
      };
      facing = school % 2 ? -1 : 1;
    } else if (level === 'open') {
      const [across, back, up = 0.5] = OPEN_WATER[order % OPEN_WATER.length]!;
      const round = Math.floor(order / OPEN_WATER.length);
      place = { x: (across - round * 0.09) * box.width, y: up * waterline, z: Math.min(0.92, back + round * 0.07) * box.depth };
      facing = across > 0 ? -1 : 1;
    } else if (level === 'surface') {
      place = { x: (u - 0.5) * 0.8 * box.width, y: (0.83 + Math.sin(order * 2.1) * 0.08) * waterline, z: (0.15 + v * 0.6) * box.depth };
    } else if (level === 'glass' && next() > 0.4) {
      place = { x: (u - 0.5) * 0.92 * box.width, y: (0.18 + next() * 0.7) * waterline, z: next() > 0.5 ? 0.02 * box.depth : 0.97 * box.depth };
    } else {
      const [x, z] = [(u - 0.5) * 0.86 * box.width, (0.05 + v * 0.5) * box.depth];
      place = { x, y: bedHeight(ground, x, z) + length * 0.16, z };
    }

    return {
      id,
      species,
      level,
      length,
      facing,
      seed,
      ...place,
      x: inside(place.x, box, length * 0.9 + 0.5),
      y: Math.max(0, Math.min(Math.max(place.y, level === 'open' ? bedHeight(ground, place.x, place.z) + below : 0), waterline - above)),
    };
  });
}

/** The devices that rest with their power on, by the cause an hour tells their work under. */
const WORKS_AS: Partial<Record<Fitted, ToldCause>> = { heater: 'heater', co2Generator: 'co2-generator' };

function fitKit({ equipment }: SimulationState, fitted: readonly DeviceId[], hour: LastHour | null): Kit {
  const { filter, light, lid } = equipment;
  const has = (device: Fitted | 'filter'): boolean => equipment[device].enabled || fitted.includes(device);
  const fit = (device: Fitted): Kit['devices'][Fitted] => {
    const work = WORKS_AS[device];
    return has(device) ? { running: isPowered(equipment[device]) && (work === undefined || movedBy(hour, work)) } : null;
  };
  return {
    filter: has('filter') ? { type: filter.type, running: isPowered(filter) } : null,
    lamp: isPowered(light),
    lid: lid.type !== 'none',
    devices: {
      heater: fit('heater'),
      airPump: fit('airPump'),
      co2Generator: fit('co2Generator'),
      powerhead: fit('powerhead'),
      ato: fit('ato'),
      autoDoser: fit('autoDoser'),
      autoFeeder: fit('autoFeeder'),
    },
  };
}

export const lampLit = (state: SimulationState): boolean => getLightOutput(state.equipment.light, getHourOfDay(state)) > 0;

export const waterlineOf = ({ tank, resources }: SimulationState): number =>
  Math.max(0, (resources.water / tank.capacity) * boxOf(tank.capacity).height - 0.35);

/** Grams of mulm a liter of tank that lies as thick as it is drawn. */
const THICK_MULM = 0.05;

/**
 * The engine keeps no positions, so the scene works them out from what the tank
 * holds: one state lays out one way, every time. `fitted` names the devices the
 * tank has, those switched off among them, and `hour` is the last it went
 * through, which tells a heater that heats from one that rests.
 */
export function layScene(state: SimulationState, fitted: readonly DeviceId[] = [], hour: LastHour | null = null): Scene {
  const { tank, equipment } = state;
  const box = boxOf(tank.capacity);
  const waterline = waterlineOf(state);
  const { type } = equipment.substrate;
  const ground = { box, waterline, bed: type === 'none' ? null : type };
  const hardscape = layHardscape(state, ground);
  return {
    ...ground,
    mulm: Math.min(1, equipment.substrate.organicReserve.grams / (THICK_MULM * tank.capacity)),
    hardscape,
    plants: layPlants(state.plants, tank.capacity, waterline, { ...ground, hardscape }),
    animals: layAnimals(state, ground),
    blooms: Object.fromEntries(ALGAE_KINDS.map((kind) => [kind, bloomCoverage(state, kind)])) as Record<AlgaeKind, number>,
    kit: fitKit(state, fitted, hour),
  };
}
