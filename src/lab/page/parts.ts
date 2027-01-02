import { COLONY_SPECIES_DATA, FISH_SPECIES_DATA, isColonySpecies, type Fish, type Harm } from '../../index.js';
import type { ReadingId } from '../../readings/index.js';
import { isOut } from '../bands/bands.js';
import type { Part } from '../draw/anatomy.js';
import type { AnimalSpecies, Species } from '../draw/catalogue.js';
import { DAY, ago, capital, lasting, uncapital } from '../figures.js';
import { hungerOf, lastAte, mealsOf, memberOf, tollOn } from '../lenses/condition.js';
import { HARM_AT, readingBehind } from '../lenses/harms.js';
import { isEdged, limitsOf, nearerSide, type Limit } from '../lenses/limits.js';
import { HARMS, sayPoints } from '../lenses/tolls.js';
import type { LabTank } from '../terms.js';
import { EATS, eatenBy } from './about.js';
import { STAINS, stainingHarm, takenUp, type Body, type Held } from './holds.js';

/** What a leader says of a part of a cleared organism, and where that is read. */
export interface Told {
  title: string;
  line: string;
  isWrong: boolean;
  to: ReadingId | null;
}

/** A place about the drawing a leader is written at. `aside` is for what is wrong elsewhere, or for the body itself. */
export type Slot = 'aside' | 'gills' | 'brood' | 'reserve' | 'gut';

export type OnAnimal = Partial<Record<Slot, Told & { part: Part }>>;

/** What a harm took from the one a species is read on, by the day. */
export function sayCost(harm: Harm, species: Species, tank: LabTank): string {
  const toll = tollOn(tank, species, memberOf(tank, species)!);
  const points = toll?.costs.find(({ by }) => by === harm)?.points ?? 0;
  return `${capital(HARMS[harm])} costs ${sayPoints(points)} ${toll && toll.hours < DAY ? `in ${toll.hours} h` : 'a day'}`;
}

const withUnit = ({ says, unit }: Limit, value: number): string => `${says(value)}${unit && ` ${unit}`}`;

/** Where a harm's figure stands, and the edge it is past. */
function against(limit: Limit | undefined): string | null {
  if (!limit) return null;
  const { harmed: { low, high }, stands, carried, edge } = limit;
  const [past, at] = nearerSide(limit) === 'low' ? ['under', low!] : ['from', high!];
  return `${carried === undefined ? withUnit(limit, stands) : `${withUnit(limit, carried)} taken up`}, harmed ${past} ${edge(at)}`;
}

const rowOf = ({ rows }: Body, mark: Held['mark']): Held | undefined => rows.find((row) => row.mark === mark);

function gutOf(species: AnimalSpecies, fish: Fish | undefined, tank: LabTank): string {
  if (isColonySpecies(species)) {
    const [most] = eatenBy(species, tank);
    return most ? `mostly ${EATS[most[0]]}` : 'nothing eaten yet';
  }
  const hours = fish ? mealsOf(tank, fish).length : 0;
  if (!fish || hours === 0) return 'nothing eaten yet';
  const ate = lastAte(tank, fish);
  return ate === null ? `nothing eaten in ${lasting(hours)}` : `ate ${ago(tank.state.tick - ate)}`;
}

function broodOf({ species }: Fish, row: Held): Pick<Told, 'title' | 'line'> {
  const { breeding } = FISH_SPECIES_DATA[species];
  if (row.value === 'too young') return { title: 'Too young to breed', line: 'what it eats goes into growing' };
  const of = breeding.mode === 'livebearer' ? 'born alive, a few at a time' : `a clutch is ${breeding.clutchSize} eggs`;
  return { title: `${row.name}, ${row.value}`, line: of };
}

/** What there is to point at in an animal, by where it is written. */
export function leadersOn(species: AnimalSpecies, tank: LabTank, body: Body): OnAnimal {
  const harm = stainingHarm(tank, species);
  const organ = harm && HARM_AT[harm].organ;
  const limits = limitsOf(tank, species);
  const fish = tank.state.fish.find(({ id }) => id === memberOf(tank, species));
  const [gut, reserve, brood] = (['gut', 'reserve', 'brood'] as const).map((mark) => rowOf(body, mark));
  const limit = limits.find((each) => each.harm === harm && isEdged(each));
  const stain: Told | null = harm ? { title: sayCost(harm, species, tank), line: against(limit) ?? '', isWrong: true, to: readingBehind(harm, species, tank) } : null;
  const taken = takenUp(limits);
  const isHungry = isOut(hungerOf(tank, species));
  const id = memberOf(tank, species)!;
  const age = tollOn(tank, species, id)?.costs.find(({ by, points }) => by === 'age' && points >= STAINS);
  const size = body.rows.find(({ name }) => name === 'Size' || name === 'Room it fills')!;

  return {
    aside: stain && organ !== 'gills' && organ !== 'reserve'
      ? { ...stain, part: organ ?? 'body' }
      : age
        ? { title: sayCost('age', species, tank), line: 'old age, nothing to treat', isWrong: false, to: null, part: 'body' }
        : isColonySpecies(species)
          ? { title: `Fills ${size.value} of its room`, line: COLONY_SPECIES_DATA[species].recruitment > 0 ? 'it breeds until food or room runs out' : 'it grows only when you add to it', isWrong: false, to: null, part: 'body' }
          : { title: size.value, line: 'grows on what its reserve can spare', isWrong: false, to: 'fish_mass', part: 'body' },
    ...(stain && organ === 'gills'
      ? { gills: { ...stain, part: 'gills' as const } }
      : taken && { gills: { title: `${taken.name} at ${taken.row.value} of harm`, line: against(taken.limit)!, isWrong: false, to: taken.limit.reading, part: 'gills' as const } }),
    ...(fish && brood && { brood: { ...broodOf(fish, brood), isWrong: false, to: null, part: 'brood' as const } }),
    reserve: {
      title: `Reserve ${reserve!.value}`,
      line: harm && organ === 'reserve' ? uncapital(sayCost(harm, species, tank)) : isHungry ? 'too little to live on for long' : 'pays upkeep first, repair last',
      isWrong: isHungry || (harm !== null && organ === 'reserve'),
      to: isColonySpecies(species) ? 'food' : 'fish_reserve',
      part: 'reserve',
    },
    gut: { title: `Gut ${gut!.value}`, line: gutOf(species, fish, tank), isWrong: false, to: 'food', part: 'gut' },
  };
}
