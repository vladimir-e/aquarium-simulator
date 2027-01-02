import type { Conditions } from '../conditions.js';
import type { SimulationState } from '../state.js';
import { HOURS_PER_DAY } from '../core/clock.js';
import { calculateFloorArea, calculateTankGlassSurface, calculateTankHeight } from '../core/geometry.js';
import { hourlyDraw, meanOfExp } from '../core/kinetics.js';
import type { MovingAct } from '../core/acts.js';
import { calculateHardscapeTotalSurface } from '../equipment/hardscape.js';
import type { FloorLight } from '../plants/canopy.js';
import { lyingShare } from '../systems/decomposition.js';
import { dailyLightEdge } from '../systems/flora.js';
import { ALGAE, type AlgaeHabitat, type AlgaeTraits } from './traits.js';
import type { AlgaeKind } from '../tank/species.js';

/** What a habitat is read off: the tank's geometry and its hardscape. */
export type HabitatTank = Pick<SimulationState, 'tank' | 'equipment'>;

/**
 * The mean PAR over a water column of this depth and extinction, as a multiple
 * of the PAR at its floor: Beer–Lambert averaged from the surface down,
 * `(e^{kD} − 1) / kD`.
 */
export function columnGain(depthCm: number, extinction: number): number {
  return meanOfExp(extinction * depthCm);
}

export type HabitatPlace = 'column' | 'walls' | 'floor' | 'hardscape';

/**
 * The pieces each habitat is made of, by place. The column is the tank's
 * litres. The surfaces are the lit ones that do not grow: the glass walls, the
 * floor and the hardscape on it.
 */
const HABITATS: Record<AlgaeHabitat, (tank: HabitatTank) => Partial<Record<HabitatPlace, number>>> = {
  column: ({ tank }) => ({ column: tank.capacity }),
  surfaces: ({ tank, equipment }) => {
    const floor = calculateFloorArea(tank.capacity);
    return {
      walls: calculateTankGlassSurface(tank.capacity) - floor,
      floor,
      hardscape: calculateHardscapeTotalSurface(equipment.hardscape.items),
    };
  },
};

export type BloomRemoval = Extract<MovingAct, 'waterChange' | 'scrubAlgae'>;

/** The keeper's action that takes a bloom out of its habitat. */
export const REMOVED_BY: Readonly<Record<AlgaeHabitat, BloomRemoval>> = {
  column: 'waterChange',
  surfaces: 'scrubAlgae',
};

const PLACE_NAMES: Readonly<Record<HabitatPlace, string>> = {
  column: 'the water column',
  walls: 'the glass',
  floor: 'the floor',
  hardscape: 'the hardscape',
};

/** Places in the keeper's words, as a list: "the glass, the floor and the hardscape". */
export function namePlaces(places: readonly HabitatPlace[]): string {
  const names = places.map((place) => PLACE_NAMES[place]);
  const last = names.pop() ?? '';
  return names.length > 0 ? `${names.join(', ')} and ${last}` : last;
}

function pieces(habitat: AlgaeHabitat, tank: HabitatTank): [HabitatPlace, number][] {
  return Object.entries(HABITATS[habitat](tank)) as [HabitatPlace, number][];
}

/** The places that hold some of a habitat in this tank. */
export function habitatPlaces(habitat: AlgaeHabitat, tank: HabitatTank): HabitatPlace[] {
  return pieces(habitat, tank)
    .filter(([, size]) => size > 0)
    .map(([place]) => place);
}

/** The places that hold some of a habitat once `cleared` is laid bare. */
export function placesKept(habitat: AlgaeHabitat, cleared: HabitatPlace, tank: HabitatTank): HabitatPlace[] {
  return habitatPlaces(habitat, tank).filter((place) => place !== cleared);
}

/** Litres of column, or cm² of surface. */
export function habitatSize(habitat: AlgaeHabitat, tank: HabitatTank): number {
  return pieces(habitat, tank).reduce((sum, [, size]) => sum + size, 0);
}

/** Grams of organic matter in this much bloom, in a habitat of this size. */
export function bloomTissue(coverage: number, habitat: number, traits: AlgaeTraits): number {
  return (coverage / 100) * traits.tissueDensity * habitat;
}

/** Coverage this much tissue makes of a bloom in a habitat of this size: `bloomTissue` read backwards. */
export function coverageOf(structure: number, habitat: number, traits: AlgaeTraits): number {
  return habitat > 0 ? (100 * structure) / (traits.tissueDensity * habitat) : 0;
}

/** How full its habitat a kind's bloom stands, 0–100: its structure over what the full habitat holds. */
export function bloomCoverage(tank: HabitatTank & Pick<SimulationState, 'algae'>, kind: AlgaeKind): number {
  const traits = ALGAE[kind];
  return coverageOf(tank.algae[kind].budget.structure, habitatSize(traits.habitat, tank), traits);
}

/** Coverage a bloom shows from: under it there is none to see. */
export const BLOOM_VISIBLE_LINE = 0.5;

/** Whether there is any bloom to see. */
export function bloomShows(coverage: number): boolean {
  return coverage >= BLOOM_VISIBLE_LINE;
}

const CM_PER_M = 100;

/** Share of a bloom that sinks out of a mixed column over an hour, first order: its cells' speed over the depth they fall through, on the share of them the current leaves lying. */
export function sunkShare(
  { sinkingSpeed }: Pick<AlgaeTraits, 'sinkingSpeed'>,
  { tank, resources }: Pick<SimulationState, 'tank' | 'resources'>,
  { flow }: Pick<Conditions, 'flow'>
): number {
  const falling = (sinkingSpeed * CM_PER_M) / HOURS_PER_DAY / calculateTankHeight(tank.capacity);
  return hourlyDraw(falling * lyingShare(resources.water, flow));
}

/** The share of a habitat that lies at this place, 0–1: none where the habitat has no piece there. */
export function placeShare(habitat: AlgaeHabitat, place: HabitatPlace, tank: HabitatTank): number {
  const size = habitatSize(habitat, tank);
  return size > 0 ? (HABITATS[habitat](tank)[place] ?? 0) / size : 0;
}

/** The mean of a value over a habitat, each piece weighted by its size. */
export function habitatMean(habitat: AlgaeHabitat, tank: HabitatTank, value: Readonly<Record<HabitatPlace, number>>): number {
  const size = habitatSize(habitat, tank);
  return size > 0 ? pieces(habitat, tank).reduce((sum, [place, piece]) => sum + piece * value[place], 0) / size : 0;
}

/** The light a bloom lives in: the mean over its habitat. */
export interface BloomLight {
  /** µmol/m²/s. */
  par: number;
  /** mol/m²/d. */
  dailyLight: number;
  /** That day's light over the day its kind is rated to live on. */
  needShare: number;
}

export function bloomLight(
  floor: FloorLight,
  gain: number,
  traits: AlgaeTraits
): BloomLight {
  const dailyLight = floor.dailyLight * gain;
  return {
    par: floor.par * gain,
    dailyLight,
    needShare: dailyLight / dailyLightEdge(traits),
  };
}
