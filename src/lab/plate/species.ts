import { headCount, type SimulationState } from '../../index.js';
import { ANIMALS, PLANTS, isAnimal, type AnimalDrawing, type PlantDrawing, type Role, type Species } from '../draw/catalogue.js';

export const drawingOf = (species: Species): AnimalDrawing | PlantDrawing => (isAnimal(species) ? ANIMALS[species] : PLANTS[species]);

/** What a chip counts: one species, or in a crowded tank every species of one role, drawn as the most numerous of them. */
export interface Counted {
  species: Species;
  count: number;
  name: string;
}

/** Species a row of chips has room for. Past it they are counted by role. */
export const ROW_OF_CHIPS = 7;

const ORDER = [...Object.keys(ANIMALS), ...Object.keys(PLANTS)] as Species[];

function named(species: Species, count: number): Counted {
  const { one, many } = drawingOf(species);
  return { species, count, name: count === 1 ? one : many };
}

export function speciesHeld({ fish, colonies, plants }: SimulationState): Counted[] {
  const counts = new Map<Species, number>();
  for (const { species } of [...fish, ...plants]) counts.set(species, (counts.get(species) ?? 0) + 1);
  for (const colony of colonies) counts.set(colony.species, Math.round(headCount(colony)));
  return ORDER.flatMap((species) => {
    const count = counts.get(species) ?? 0;
    return count > 0 ? [named(species, count)] : [];
  });
}

export function chipsFor(held: Counted[]): Counted[] {
  if (held.length <= ROW_OF_CHIPS) return held;
  const roles = new Map<Role, Counted[]>();
  for (const one of held) {
    const { role } = drawingOf(one.species);
    roles.set(role, [...(roles.get(role) ?? []), one]);
  }
  return [...roles].map(([role, members]) => {
    if (members.length === 1) return members[0]!;
    const lead = members.reduce((a, b) => (b.count > a.count ? b : a));
    return { species: lead.species, count: members.reduce((sum, { count }) => sum + count, 0), name: role };
  });
}
