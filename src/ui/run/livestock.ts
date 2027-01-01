/**
 * Livestock grouping: fold the flat fish array into species rows and fry
 * batches, resolve what each fish's vitality is doing to it — its hunger
 * included, read off its reserve and the upkeep its budget left unpaid — and
 * lay the roster out as the flat row list the table renders.
 */

import {
  FISH_SPECIES_DATA,
  countFry,
  debParams,
  fishLifeStage,
  fishMass,
  fullPaceLine,
  gutCapacity,
  worthInFish,
  starvation,
  wellFed,
  type Fish,
  type FishHour,
  type FishSpecies,
  type SimulationState,
} from '../../simulation/index.js';
import type { TunableConfig } from '../../simulation/config/index.js';
import type { LivestockConfig } from '../../simulation/config/livestock.js';
import type { HourAhead } from './ahead.js';
import { groupReading, vitalReading, worstReading, worstStatus, type Reading, type Status } from './status.js';
import { groupBy, mean, numbered } from './fold.js';
import type { ReadingBand } from './water.js';

/**
 * Off its budget: starving while half its upkeep goes unpaid, hungry while any
 * visible share does or its reserve is under half full, fed otherwise.
 */
export type GutBand = 'fed' | 'hungry' | 'starving';

const STARVING_SHORTFALL = 0.5;
const HUNGRY_SHORTFALL = 0.05;
const HUNGRY_RESERVE = 0.5;

export function gutBand(fish: Pick<Fish, 'species' | 'budget'>, hour: Pick<FishHour, 'fluxes'>): GutBand {
  const unpaid = starvation(hour);
  if (unpaid >= STARVING_SHORTFALL) return 'starving';
  return unpaid > HUNGRY_SHORTFALL || wellFed(fish.budget, debParams(fish.species)) < HUNGRY_RESERVE ? 'hungry' : 'fed';
}

/** A starving fish still holding its health reads no worse than a hungry one. */
export function gutStatus(band: GutBand, sick: boolean): Status {
  switch (band) {
    case 'fed':
      return 'ok';
    case 'hungry':
      return 'warn';
    case 'starving':
      return sick ? 'alert' : 'warn';
  }
}

/** How full a gut is, where the row belongs to something that eats. */
export interface Gut extends Reading {
  at: number;
  band: ReadingBand;
}

export interface FishGut extends Gut {
  word: GutBand;
}

/**
 * A fish's gut on its track, fed from the line where it still digests all its
 * budget can take up at the pace the water sets, in the band its budget puts it.
 */
export function fishGut(fish: Fish, hour: FishHour, sick: boolean, config: LivestockConfig): FishGut {
  const word = gutBand(fish, hour);
  const capacity = gutCapacity(fish, hour.pace);
  return {
    at: capacity > 0 ? Math.min(1, worthInFish(fish.gut) / capacity) : 0,
    band: { from: fullPaceLine(hour.pace.supply, config), to: 1 },
    status: gutStatus(word, sick),
    word,
  };
}

/**
 * How one fish reads, across every channel it keeps: its vital reading, and
 * its gut. One definition, so the roster row and the ledger header carry one
 * word.
 */
export function fishReading(vital: Reading, gut: Gut): Reading {
  return worstReading(vital, { status: gut.status, word: gut.word });
}

type Kin = Pick<Fish, 'id' | 'species' | 'budget'>;

/**
 * Every fish's number in the row it sits in — its species' fry, or the fish of
 * its species grown past them — in the order it was stocked or born, the way
 * plants count. The ids stay the engine's; these are the reader's.
 */
export function fishNumbers(fish: readonly Kin[]): Map<string, number> {
  return new Map(
    groupBy(fish, (f) => `${f.species}:${fishLifeStage(f) === 'fry'}`).flatMap((kind) => [
      ...numbered(kind.map((f) => f.id)),
    ])
  );
}

/** A fish as the console names it: an adult by its species, the young by their stage too. */
export function fishTitle(fish: Kin, number: number): string {
  const name = FISH_SPECIES_DATA[fish.species].name;
  const stage = fishLifeStage(fish);
  return `${name}${stage === 'adult' ? '' : ` ${stage}`} #${number}`;
}

/** One fish, with the vitality pass behind its row already spent. */
export interface FishRead {
  id: string;
  /** Its number in its row. */
  number: number;
  condition: number;
  sick: boolean;
  gut: FishGut;
  reading: Reading;
  fish: Fish;
}

/** Every fish in the tank, read on the hour the next tick settles, in `state.fish` order. */
export function readFish(state: SimulationState, config: TunableConfig, ahead: HourAhead): FishRead[] {
  const numbers = fishNumbers(state.fish);
  return state.fish.map((fish, i) => {
    const { vitality, hour } = ahead.fish[i];
    const { sick, reading } = vitalReading(fish.health, vitality.newCondition);
    const gut = fishGut(fish, hour, sick, config.livestock);
    return {
      id: fish.id,
      number: numbers.get(fish.id)!,
      condition: fish.health,
      sick,
      gut,
      reading: fishReading(reading, gut),
      fish,
    };
  });
}

/**
 * The columns the table prints for one fish or one group. A group carries its
 * *total* mass against *average* age, gut and condition — mass is the
 * only figure that sums, because it is the only one bioload is made of.
 */
export interface RosterFigures {
  /** Body mass (g), summed over a group. */
  massG: number;
  /** Whole days lived, from the engine's tick-hours. */
  ageDays: number;
  /** How full the guts are on average, spoken for by the hungry where there are any. */
  gut: Gut;
  /** `Fish.health` on the 0–100 vitality axis. */
  condition: number;
}

interface RosterGroup extends RosterFigures {
  count: number;
  reading: Reading;
  /** The fish behind the row, each already read. */
  members: FishRead[];
}

export interface SpeciesGroup extends RosterGroup {
  species: FishSpecies;
  name: string;
}

/** Every fry in the tank as one batch — the unit {@link sellFry} takes. */
export interface FryBatch extends RosterGroup {
  /** The species mix behind the count. */
  species: FishSpecies[];
}

function groupGut(members: FishRead[]): Gut {
  const count = (band: GutBand): number => members.filter((member) => member.gut.word === band).length;
  const starving = count('starving');
  const hungry = count('hungry');
  return {
    at: mean(members.map((member) => member.gut.at)),
    band: members[0].gut.band,
    status: members.map((member) => member.gut.status).reduce(worstStatus),
    word: starving > 0 ? `${starving} starving` : hungry > 0 ? `${hungry} hungry` : 'fed',
  };
}

function groupFigures(members: FishRead[]): RosterGroup {
  const group = members.map((member) => member.fish);
  return {
    count: group.length,
    massG: group.reduce((sum, f) => sum + fishMass(f), 0),
    ageDays: Math.floor(mean(group.map((f) => f.age)) / 24),
    gut: groupGut(members),
    condition: mean(group.map((f) => f.health)),
    reading: groupReading(members),
    members,
  };
}

/** Fish grown past fry folded into per-species rows, in first-seen order. */
export function groupBySpecies(fish: FishRead[]): SpeciesGroup[] {
  const grown = fish.filter((read) => fishLifeStage(read.fish) !== 'fry');
  return groupBy(grown, (read) => read.fish.species).map((members) => ({
    species: members[0].fish.species,
    name: FISH_SPECIES_DATA[members[0].fish.species].name,
    ...groupFigures(members),
  }));
}

/** The tank's fry as one batch, or nothing if none are growing out. */
export function groupFry(fish: FishRead[]): FryBatch | null {
  const fry = fish.filter((read) => fishLifeStage(read.fish) === 'fry');
  if (fry.length === 0) return null;

  return {
    species: [...new Set(fry.map((read) => read.fish.species))],
    ...groupFigures(fry),
  };
}

/** What the tank holds, in one line, its fry counted apart from the fish grown past them. */
export function rosterSummary(state: SimulationState): string {
  const { fish, clutches } = state;
  const fry = countFry(fish);
  const species = new Set(fish.map((f) => f.species)).size;

  const clauses = [`${fish.length - fry} fish`];
  if (species > 0) clauses.push(`${species} species`);
  if (clutches.length > 0) {
    clauses.push(`${clutches.length} clutch${clutches.length > 1 ? 'es' : ''}`);
  }
  if (fry > 0) clauses.push(`${fry} fry`);
  return clauses.join(' · ');
}
