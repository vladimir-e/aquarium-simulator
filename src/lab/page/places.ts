import { isColonySpecies, type SimulationState } from '../../index.js';
import { READING_IDS, type ReadingId } from '../../readings/index.js';
import { GAUGES, bandedBy, gaugeOf, type GaugeId } from '../bands/gauges.js';
import { ANIMALS, PLANTS, drawingOf, isAnimal, type Species } from '../draw/catalogue.js';
import { capital } from '../figures.js';
import type { Lead } from '../lenses/lead.js';
import { LENS_IDS, lensOf, type LeaderId, type LensId } from '../lenses/lenses.js';
import type { PlacedLeader } from '../lenses/picture.js';
import { speciesHeld, worstOff } from '../lenses/species.js';
import type { LabTank } from '../terms.js';

/** Somewhere to go in at: a reading's section on the page, or a species'. */
export type Place = ReadingId | Species;

const SPECIES = [...Object.keys(ANIMALS), ...Object.keys(PLANTS)] as Species[];

export const isSpecies = (place: string): place is Species => (SPECIES as string[]).includes(place);
export const isPlace = (place: string | undefined): place is Place => place !== undefined && (isSpecies(place) || (READING_IDS as string[]).includes(place));

export const lensAt = (place: Place): LensId => (isSpecies(place) ? 'life' : LENS_IDS.find((id) => lensOf(id).readings.includes(place))!);

/** The readings told under another, each a share of it or read beside it, and what each is called there. */
const SHARES: Partial<Record<ReadingId, { of: ReadingId; name: string }>> = {
  nitrosomonas: { of: 'aob', name: 'the quick kind' },
  comammox: { of: 'aob', name: 'the slow kind' },
  media_aob: { of: 'aob', name: 'in the filter' },
  media_nob: { of: 'nob', name: 'in the filter' },
  bodies: { of: 'waste', name: 'bodies' },
  debris: { of: 'waste', name: 'dirt in the filter' },
  rotting: { of: 'waste', name: 'left to rot' },
  fish_reserve: { of: 'fish_health', name: 'food reserve' },
  food: { of: 'fish_health', name: 'food in the water' },
  fish: { of: 'fish_health', name: 'how many' },
  fry: { of: 'fish_health', name: 'fry' },
  animals_died: { of: 'fish_health', name: 'that died' },
  fish_mass: { of: 'fish_health', name: 'weight of one' },
  plants: { of: 'plant_cond', name: 'how many' },
  plant_size: { of: 'plant_cond', name: 'growth' },
  plants_died: { of: 'plant_cond', name: 'that died' },
};

/** The readings a colony has of its own. */
const OF_COLONY = /^(.+)_(mass|condition)$/;
/** The colony a reading is of; null for one of the whole tank's. */
export const colonyIn = (reading: ReadingId): Species | null => {
  const species = OF_COLONY.exec(reading)?.[1];
  return species !== undefined && isSpecies(species) ? species : null;
};

/** What a row is folded under in the index: the reading it is a share of, or the colony it is read off. */
export function parentOf(place: Place): { of: Place; name: string } | null {
  if (isSpecies(place)) return null;
  const species = colonyIn(place);
  return species ? { of: species, name: place.endsWith('_mass') ? 'weight' : 'condition' } : (SHARES[place] ?? null);
}

const OF_PLANTS: readonly ReadingId[] = ['plant_cond', 'plants', 'plant_size', 'plants_died'];

/** The page from top to bottom, stretch by stretch. Life opens on who lives here: the animals, each colony with its own readings after it, and then what is told of the fish together; the plants likewise; and what is told of colonies nobody keeps here last. */
export const stretchesOf = (tank: LabTank): { lens: LensId; places: Place[] }[] =>
  LENS_IDS.map((lens) => {
    const { readings } = lensOf(lens);
    if (lens !== 'life') return { lens, places: [...readings] };
    const held = speciesHeld(tank).map(({ species }) => species);
    const [animals, plants] = [held.filter(isAnimal), held.filter((species) => !isAnimal(species))];
    const ofAll = readings.filter((reading) => colonyIn(reading) === null);
    const [ofFish, ofPlants] = [ofAll.filter((reading) => !OF_PLANTS.includes(reading)), ofAll.filter((reading) => OF_PLANTS.includes(reading))];
    return {
      lens,
      places: [
        ...animals.flatMap((species) => [species, ...readings.filter((reading) => colonyIn(reading) === species)]),
        ...(animals.length > 0 || plants.length === 0 ? [...ofFish, ...plants, ...ofPlants] : [...plants, ...ofPlants, ...ofFish]),
        ...readings.filter((reading) => colonyIn(reading) !== null && !held.includes(colonyIn(reading)!)),
      ],
    };
  });

/** What a lens's stretch of the page opens on. */
export const headOf = (lens: LensId, tank: LabTank): Place => stretchesOf(tank).find((stretch) => stretch.lens === lens)!.places[0]!;

/** Where what a reading moves is met: a condition or a weight in the creature it is of, the worst off of them; null where nothing of it is here. */
export function leadsTo(to: ReadingId, tank: LabTank): { place: Place; name: string } | null {
  const species = colonyIn(to) ?? (to === 'fish_health' ? worstOff(tank, (one) => isAnimal(one) && !isColonySpecies(one)) : to === 'plant_cond' ? worstOff(tank, (one) => !isAnimal(one)) : undefined);
  if (species === null || (species && !speciesHeld(tank).some((held) => held.species === species))) return null;
  if (species) return { place: species, name: capital(drawingOf(species).many) };
  const gauge = gaugeOf(to);
  return GAUGES[gauge].read(tank.state) === null ? null : { place: to, name: GAUGES[gauge].name };
}

/** Where a figure is read on the page: its own section, or for one the engine does not record that of what it stands beside. */
export function placeOf(gauge: GaugeId, { colonies }: Pick<SimulationState, 'colonies'>): Place {
  if (gauge === 'soilReserve') return 'kh';
  if (gauge === 'crawlerCondition' && colonies.length > 0) return `${colonies.reduce((a, b) => (b.condition < a.condition ? b : a)).species}_condition`;
  return bandedBy(GAUGES[gauge])!;
}

/** Where on the page what a lead is for is read. */
export const placeOfLead = ({ species }: Lead, gauge: GaugeId, { state }: LabTank): Place => species ?? placeOf(gauge, state);

const LEADS_TO: Record<Exclude<LeaderId, 'species' | 'plantLight'>, ReadingId> = {
  filterBacteria: 'media_aob',
  glassBacteria: 'aob',
  rot: 'rotting',
  wood: 'kh',
  filterFlow: 'filter_flow',
  algae: 'film',
};

export const placeOfLeader = ({ id, species }: PlacedLeader): Place => species ?? LEADS_TO[id as keyof typeof LEADS_TO];
