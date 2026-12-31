import { headCount, type SimulationState } from '../../index.js';
import { ANIMALS, PLANTS, drawingOf, isAnimal, type Role, type Species } from '../draw/catalogue.js';
import { edgesOf, pastEdge, severityOf, worst, type Severity } from '../hands/bands.js';
import { readAll, type GaugeId } from '../hands/gauges.js';

/** What a chip counts: one species, or in a crowded tank every species of one role, drawn as the most numerous of them. */
export interface Counted {
  species: Species;
  count: number;
  name: string;
  /** How the worst off of them stands. */
  severity: Severity;
}

/** Species a row of chips has room for. Past it they are counted by role. */
export const ROW_OF_CHIPS = 7;

const ORDER = [...Object.keys(ANIMALS), ...Object.keys(PLANTS)] as Species[];

function named(species: Species, count: number, severity: Severity): Counted {
  const { one, many } = drawingOf(species);
  return { species, count, name: count === 1 ? one : many, severity };
}

/** What in the water harms an animal. */
const HARMS: readonly GaugeId[] = ['temperature', 'ph', 'oxygen', 'freeAmmonia', 'nitrite', 'nitrate', 'co2'];

/** How the worst off of one species stands: by its condition, and by whatever in this water is past what its kind can take. */
export function severityOfSpecies(state: SimulationState, species: Species): Severity {
  const own = <T extends { species: Species }>(all: readonly T[]): T[] => all.filter((one) => one.species === species);
  const alone = { ...state, fish: own(state.fish), colonies: own(state.colonies), plants: own(state.plants) };
  const edges = edgesOf(alone);
  const lowest = (gauge: GaugeId, conditions: number[]): Severity | null => (conditions.length > 0 ? severityOf(gauge, Math.min(...conditions), edges) : null);
  const reads = readAll(alone);
  return worst([
    lowest('fishCondition', alone.fish.map(({ health }) => health)),
    lowest('crawlerCondition', alone.colonies.map(({ condition }) => condition)),
    lowest('plantCondition', alone.plants.map(({ condition }) => condition)),
    ...(isAnimal(species) ? HARMS.map((gauge) => (pastEdge(gauge, reads[gauge], edges) ? severityOf(gauge, reads[gauge], edges) : null)) : []),
  ]);
}

export function speciesHeld(state: SimulationState): Counted[] {
  const { fish, colonies, plants } = state;
  const counts = new Map<Species, number>();
  for (const { species } of [...fish, ...plants]) counts.set(species, (counts.get(species) ?? 0) + 1);
  for (const colony of colonies) counts.set(colony.species, Math.round(headCount(colony)));
  return ORDER.flatMap((species) => {
    const count = counts.get(species) ?? 0;
    return count > 0 ? [named(species, count, severityOfSpecies(state, species))] : [];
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
    return { species: lead.species, count: members.reduce((sum, { count }) => sum + count, 0), name: role, severity: worst(members.map(({ severity }) => severity)) };
  });
}
