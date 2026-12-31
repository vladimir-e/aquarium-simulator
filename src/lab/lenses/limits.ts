import {
  COLONY_SPECIES_DATA,
  DEFAULT_CONFIG,
  FISH_SPECIES_DATA,
  OXYGEN_EDGE,
  PLANT_SPECIES_DATA,
  calciteSaturation,
  calculateParAtDepth,
  calculateTankHeight,
  dailyLightEdge,
  dailyLightIntegral,
  fishHardiness,
  isColonySpecies,
  plantNitrateEdge,
  plantTraits,
  readPlantLight,
  toleranceFactor,
  toxinEdges,
  waterExtinction,
  type PlantLight,
  type PlantSpecies,
  type SimulationState,
  type Toxin,
  type ToxinVector,
} from '../../index.js';
import type { ReadingId } from '../../readings/index.js';
import type { Side } from '../bands/bands.js';
import { GAUGES, say, sayEdge, type Gauge, type GaugeId } from '../bands/gauges.js';
import { isAnimal, type AnimalSpecies, type Species } from '../draw/catalogue.js';
import { inGallons } from '../figures.js';
import { once } from '../once.js';
import { memberOf, type Lived } from './condition.js';

export interface Ends {
  low?: number;
  high?: number;
}

/** What one of a species can stand of one thing in the water, where the water stands, and what its body carries of it. */
export interface Limit {
  /** The reading it is read under, and what the engine calls the harm past it. */
  reading: ReadingId;
  harm: string;
  name: string;
  /** What passing it is called, under and over, where its name with the edge will not do. */
  past?: readonly [under: string, over: string];
  unit: string;
  /** The range it is kept in, where it is short of what harms it. */
  kept?: Ends;
  /** Where harm begins. */
  harmed: Ends;
  stands: number;
  /** What it has taken up, for what harms it from the inside. */
  carried?: number;
  says: (value: number) => string;
  /** The same for an edge, with no more noughts than it is spoken with. */
  edge: (value: number) => string;
  /** The least and the most a scale of it runs over, before any figure of this tank. */
  scale: readonly [number, number];
}

export const isHarming = ({ harmed: { low, high }, stands, carried = stands }: Limit): boolean => (low !== undefined && carried < low) || (high !== undefined && carried > high);
export const isPast = ({ harmed: { low, high }, stands }: Limit): boolean => (low !== undefined && stands < low) || (high !== undefined && stands > high);

const converted = (gauge: GaugeId, value: number): number => ((GAUGES[gauge] as Gauge).convert ?? ((v: number): number => v))(value);

const round = ([low, high]: readonly [number, number], room = 0.3): readonly [number, number] => [Math.max(0, low - (high - low) * room), high + (high - low) * room];

interface Stood {
  past?: Limit['past'];
  harmed: Ends;
  kept?: Ends;
  carried?: number;
  scale?: readonly [number, number];
}

/** An edge as it is spoken: 21, 108, 1,120. */
const roundly = (value: number): string => (value >= 1000 ? Math.round(value / 10) * 10 : Math.round(value)).toLocaleString('en-US');

/** A limit on one of the lab's own figures, all in the engine's units. */
function onGauge(gauge: GaugeId, reading: ReadingId, harm: string, state: SimulationState, { harmed, kept, carried, scale, past }: Stood): Limit[] {
  const stands = GAUGES[gauge].read(state);
  if (stands === null) return [];
  const own = ({ low, high }: Ends): Ends => ({ ...(low !== undefined && { low: converted(gauge, low) }), ...(high !== undefined && { high: converted(gauge, high) }) });
  const [least, most] = scale ?? [0, (harmed.high ?? OXYGEN_EDGE * 2) * 1.35];
  return [
    {
      reading,
      harm,
      name: GAUGES[gauge].name,
      ...(past && { past }),
      unit: GAUGES[gauge].unit,
      harmed: own(harmed),
      ...(kept && { kept: own(kept) }),
      stands,
      ...(carried !== undefined && { carried: converted(gauge, carried) }),
      says: (value) => say(gauge, value),
      edge: (value) => (gauge === 'temperature' || value >= 10 ? roundly(value) : sayEdge(gauge, value)),
      scale: [converted(gauge, least), converted(gauge, most)],
    },
  ];
}

const TOXIN: Record<Toxin, readonly [GaugeId, ReadingId]> = { ammonia: ['freeAmmonia', 'nh3'], nitrite: ['nitrite', 'no2'], nitrate: ['nitrate', 'no3'], co2: ['co2', 'co2'] };

const plainly = (digits: number): Pick<Limit, 'says' | 'edge'> => ({ says: (value) => value.toFixed(digits), edge: (value) => (value >= 10 ? roundly(value) : value.toFixed(digits)) });

const ends = ([low, high]: readonly [number, number]): Ends => ({ low, high });

function ofAnimal(species: AnimalSpecies, state: SimulationState, hardiness: number, load: ToxinVector): Limit[] {
  const { temperatureRange, thermalEdges, phRange, ghRange, maxTurnover, shellEdge, toxinEdges: own } = isColonySpecies(species) ? COLONY_SPECIES_DATA[species] : FISH_SPECIES_DATA[species];
  const edges = toxinEdges(hardiness, own);
  const { water, flow } = state.resources;
  const strongest = inGallons(maxTurnover * water);
  const { waterLevelStressThreshold: lowest } = DEFAULT_CONFIG.livestock;
  return [
    ...onGauge('temperature', 'temp', 'temperature', state, { past: ['Colder than', 'Hotter than'], kept: ends(temperatureRange), harmed: ends(thermalEdges), scale: [thermalEdges[0] - 4, thermalEdges[1] + 4] }),
    ...onGauge('ph', 'ph', 'ph', state, { harmed: ends(phRange), scale: round(phRange) }),
    ...onGauge('gh', 'gh', 'gh', state, { harmed: ends(ghRange), scale: round(ghRange) }),
    ...(shellEdge === undefined || water <= 0
      ? []
      : [{ reading: 'kh' as const, harm: 'shell', name: 'Lime for its shell', past: ['Lime under', 'Lime over'] as const, unit: '', harmed: { low: shellEdge }, stands: calciteSaturation(state.resources), ...plainly(2), scale: [0, shellEdge * 4] as const }]),
    ...onGauge('oxygen', 'o2', 'oxygen', state, { kept: { low: OXYGEN_EDGE }, harmed: { low: OXYGEN_EDGE / toleranceFactor(hardiness) }, scale: [0, OXYGEN_EDGE * 2.5] }),
    ...(Object.keys(TOXIN) as Toxin[]).flatMap((toxin) => onGauge(...TOXIN[toxin], toxin, state, { ...(toxin === 'ammonia' && { past: ['Ammonia under', 'Ammonia past'] as const }), harmed: { high: edges[toxin] }, carried: load[toxin] })),
    ...(water <= 0
      ? []
      : [{ reading: 'filter_flow' as const, harm: 'flow', name: 'Current', unit: 'gal/h', harmed: { high: strongest }, stands: inGallons(flow), ...plainly(0), scale: [0, strongest * 1.35] as const }]),
    ...onGauge('level', 'level', 'waterLevel', state, { harmed: { low: lowest }, scale: [0, 100] }),
  ];
}

/** The light every plant stands in while the lamp is on, whatever the hour, in the order the tank has them. */
export const lightOf = once((state: SimulationState): PlantLight[] => {
  const { tank, equipment, resources } = state;
  const atBed = calculateParAtDepth(equipment.light.enabled ? equipment.light.par : 0, calculateTankHeight(tank.capacity), waterExtinction(state, DEFAULT_CONFIG.optics));
  return readPlantLight({ ...state, resources: { ...resources, light: atBed } }, DEFAULT_CONFIG);
});

/** The PAR that comes to the day of light a plant is rated to live on, under this lamp for as long as it burns; the care sheet's own under none. */
export function livesOn(species: PlantSpecies, { equipment: { light } }: SimulationState): number {
  const day = dailyLightIntegral([light.enabled ? light.schedule.duration : 0]);
  return day > 0 ? dailyLightEdge(plantTraits(species)) / day : PLANT_SPECIES_DATA[species].tolerableLight[0];
}

function ofPlant(state: SimulationState, id: string): Limit[] {
  const at = state.plants.findIndex((plant) => plant.id === id);
  const { species } = state.plants[at]!;
  const { tolerableLight: [, bright], tolerableTemp, tolerablePH, tolerableGH } = PLANT_SPECIES_DATA[species];
  const { par, crownPar } = lightOf(state)[at]!;
  const light = { reading: 'light', unit: 'PAR', ...plainly(0), scale: [0, bright * 1.25] } as const;
  return [
    { ...light, harm: 'starvation', name: 'Light on its leaves', kept: { low: livesOn(species, state) }, harmed: {}, stands: par },
    { ...light, harm: 'light', name: 'Light at its top', past: ['Light under', 'Light past'], harmed: { high: bright }, stands: crownPar },
    ...onGauge('temperature', 'temp', 'starvation', state, { kept: ends(tolerableTemp), harmed: {}, scale: round(tolerableTemp) }),
    ...onGauge('ph', 'ph', 'ph', state, { harmed: ends(tolerablePH), scale: round(tolerablePH) }),
    ...onGauge('gh', 'gh', 'gh', state, { harmed: ends(tolerableGH), scale: round(tolerableGH) }),
    ...onGauge('nitrate', 'no3', 'nitrate', state, { harmed: { high: plantNitrateEdge(species, DEFAULT_CONFIG.plants) } }),
  ];
}

/** Everything in the water this species has a limit for, read on the one it is judged by. */
export const limitsOf = once((tank: Lived, species: Species): Limit[] => {
  const { state } = tank;
  const id = memberOf(tank, species);
  const colony = state.colonies.find((one) => one.species === species);
  const fish = state.fish.find((one) => one.id === id);
  if (colony) return ofAnimal(colony.species, state, COLONY_SPECIES_DATA[colony.species].hardiness, colony.load);
  if (fish) return ofAnimal(fish.species, state, fishHardiness(fish), fish.load);
  return id && !isAnimal(species) ? ofPlant(state, id) : [];
});

/** The side a harm comes from: of the edge it is past, or the nearer of two it comes and goes over. */
export const nearerSide = ({ harmed: { low, high }, stands, carried = stands }: Limit): Side => (low !== undefined && (high === undefined || carried - low < high - carried) ? 'low' : 'high');

/** A harm by that edge. */
export function sayPast(limit: Limit): string {
  const { name, past = [`${name} under`, `${name} past`], harmed: { low, high }, edge } = limit;
  return nearerSide(limit) === 'low' ? `${past[0]} ${edge(low!)}` : `${past[1]} ${edge(high!)}`;
}

/** Whether passing this limit harms by itself: a plant starves of poor light or of heat by its reserve alone. */
export const isEdged = ({ harmed: { low, high } }: Limit): boolean => low !== undefined || high !== undefined;

/** A limit in a few words: the range it is kept in where harm waits past that, and where the nearest harm begins. */
export function sayLimit(limit: Limit): string {
  const { kept, harmed, edge } = limit;
  const range = ({ low, high }: Ends): string => (low !== undefined && high !== undefined ? `at ${edge(low)} to ${edge(high)}` : low !== undefined ? `over ${edge(low)}` : `under ${edge(high!)}`);
  if (!isEdged(limit)) return kept!.high === undefined ? `needs ${edge(kept!.low!)}` : `kept ${range(kept!)}`;
  const { low, high } = harmed;
  if (!kept && low !== undefined && high !== undefined) return `harmless ${range(harmed).replace('at ', 'from ')}`;
  const side = nearerSide(limit);
  if (kept?.[side] !== undefined && edge(kept[side]) === edge(harmed[side]!)) return `kept ${range(kept)}, and harmed just ${side === 'low' ? 'under' : 'over'} that`;
  const harm = side === 'low' ? `harmed under ${edge(low!)}` : `harmed ${kept ? 'over' : 'from'} ${edge(high!)}`;
  return kept ? `kept ${range(kept)}, ${harm}` : harm;
}
