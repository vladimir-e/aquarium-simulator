import type { ReadingId } from '../../readings/index.js';
import type { Organ } from '../draw/anatomy.js';
import type { LeafPlace } from '../draw/foliage.js';

/** Where a harm comes from and where it is done. */
export interface Harm {
  /** The reading it is read under; none for one nothing in the tank sets. */
  reading: ReadingId | null;
  /** The part of an animal it takes, and of a plant; left out where the engine never charges it to one. */
  organ?: Organ;
  leaf?: LeafPlace;
}

/** Every harm the engine charges, by its name for it. */
export const HARM_AT: Record<string, Harm> = {
  ammonia: { reading: 'nh3', organ: 'gills' },
  nitrite: { reading: 'no2', organ: 'gills' },
  nitrate: { reading: 'no3', organ: 'gills', leaf: 'leaves' },
  co2: { reading: 'co2', organ: 'gills' },
  oxygen: { reading: 'o2', organ: 'gills' },
  ph: { reading: 'ph', organ: 'skin', leaf: 'leaves' },
  gh: { reading: 'gh', organ: 'skin', leaf: 'leaves' },
  shell: { reading: 'kh', organ: 'skin' },
  temperature: { reading: 'temp', organ: 'body' },
  age: { reading: null, organ: 'body' },
  starvation: { reading: 'food', organ: 'reserve', leaf: 'base' },
  waterLevel: { reading: 'level', organ: 'tail' },
  flow: { reading: 'filter_flow', organ: 'tail' },
  light: { reading: 'light', leaf: 'crown' },
  nutrients: { reading: 'k', leaf: 'leaves' },
};

/** The parts, as they are named under the drawing. */
export const ORGANS: Record<Organ, string> = { gills: 'the gills', skin: 'the skin', body: 'the whole body', reserve: 'the reserve', tail: 'the fins it swims by' };
export const LEAF_PLACES: Record<LeafPlace, string> = { crown: 'the top of its leaves', leaves: 'the leaves', base: 'the reserve at its foot' };
