import type { SimulationState } from '../../index.js';
import { READING_IDS, type ReadingId } from '../../readings/index.js';
import { GAUGES, bandedBy, type GaugeId } from '../bands/gauges.js';
import { ANIMALS, PLANTS, type Species } from '../draw/catalogue.js';
import { LENS_IDS, lensOf, type LeaderId, type LensId } from '../lenses/lenses.js';
import type { PlacedLeader } from '../lenses/picture.js';
import { speciesHeld } from '../lenses/species.js';
import type { LabTank } from '../terms.js';

/** Somewhere to go in at: a reading's section on the page, or a species'. */
export type Place = ReadingId | Species;

const SPECIES = [...Object.keys(ANIMALS), ...Object.keys(PLANTS)] as Species[];

export const isSpecies = (place: string): place is Species => (SPECIES as string[]).includes(place);
export const isPlace = (place: string | undefined): place is Place => place !== undefined && (isSpecies(place) || (READING_IDS as string[]).includes(place));

export const lensAt = (place: Place): LensId => (isSpecies(place) ? 'life' : LENS_IDS.find((id) => lensOf(id).readings.includes(place))!);

/** The reading a lens's stretch of the page opens on. */
export const headOf = (lens: LensId): ReadingId => lensOf(lens).readings[0]!;

/** The readings told under another, each a share of it, and what each is called there. */
const SHARES: Partial<Record<ReadingId, { of: ReadingId; name: string }>> = {
  nitrosomonas: { of: 'aob', name: 'the quick kind' },
  comammox: { of: 'aob', name: 'the slow kind' },
  media_aob: { of: 'aob', name: 'in the filter' },
  media_nob: { of: 'nob', name: 'in the filter' },
};

/** The readings a colony has of its own. */
const OF_COLONY = /^(.+)_(mass|condition)$/;
const colonyIn = (reading: ReadingId): Species | null => {
  const species = OF_COLONY.exec(reading)?.[1];
  return species !== undefined && isSpecies(species) ? species : null;
};

/** What a row is folded under in the index: the reading it is a share of, or the colony it is read off. */
export function parentOf(place: Place): { of: Place; name: string } | null {
  if (isSpecies(place)) return null;
  const species = colonyIn(place);
  return species ? { of: species, name: place.endsWith('_mass') ? 'weight' : 'condition' } : (SHARES[place] ?? null);
}

/** The page from top to bottom, stretch by stretch. Who lives here comes after how the fish are and before the rest of Life, a colony's own readings after it, and those of colonies nobody keeps here last. */
export const stretchesOf = (tank: LabTank): { lens: LensId; places: Place[] }[] =>
  LENS_IDS.map((lens) => {
    const [head, ...rest] = lensOf(lens).readings;
    if (lens !== 'life') return { lens, places: [head!, ...rest] };
    const held = speciesHeld(tank).map(({ species }) => species);
    const isAbsent = (reading: ReadingId): boolean => colonyIn(reading) !== null && !held.includes(colonyIn(reading)!);
    return {
      lens,
      places: [head!, ...held.flatMap((species) => [species, ...rest.filter((reading) => colonyIn(reading) === species)]), ...rest.filter((reading) => colonyIn(reading) === null), ...rest.filter(isAbsent)],
    };
  });

/** Where a figure is read on the page: its own section, or for one the engine does not record that of what it stands beside. */
export function placeOf(gauge: GaugeId, { colonies }: Pick<SimulationState, 'colonies'>): Place {
  if (gauge === 'soilReserve') return 'kh';
  if (gauge === 'crawlerCondition' && colonies.length > 0) return `${colonies.reduce((a, b) => (b.condition < a.condition ? b : a)).species}_condition`;
  return bandedBy(GAUGES[gauge])!;
}

const LEADS_TO: Record<Exclude<LeaderId, 'species' | 'plantLight'>, ReadingId> = {
  filterBacteria: 'media_aob',
  glassBacteria: 'aob',
  rot: 'rotting',
  wood: 'kh',
  filterFlow: 'filter_flow',
  algae: 'film',
};

export const placeOfLeader = ({ id, species }: PlacedLeader): Place => species ?? LEADS_TO[id as keyof typeof LEADS_TO];
