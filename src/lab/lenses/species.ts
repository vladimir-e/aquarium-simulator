import { headCount } from '../../index.js';
import { ANIMALS, PLANTS, drawingOf, type Role, type Species } from '../draw/catalogue.js';
import { edgesOf, severityOf, worst, type Severity } from '../bands/bands.js';
import type { GaugeId } from '../bands/gauges.js';
import type { LabTank } from '../terms.js';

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

/** How the worst off of one species stands: by its own condition, or by its falling. Water out of its range stains the water's figure, and no animal that stands it. */
export function severityOfSpecies({ state, hour }: Pick<LabTank, 'state' | 'hour'>, species: Species): Severity {
  const own = <T extends { species: Species }>(all: readonly T[]): T[] => all.filter((one) => one.species === species);
  const lowest = (gauge: GaugeId, conditions: number[]): Severity | null => (conditions.length > 0 ? severityOf(gauge, Math.min(...conditions), edgesOf(state)) : null);
  return worst([
    lowest('weakestFish', own(state.fish).map(({ health }) => health)),
    lowest('crawlerCondition', own(state.colonies).map(({ condition }) => condition)),
    lowest('weakestPlant', own(state.plants).map(({ condition }) => condition)),
    hour?.falling.includes(species) ? 'watch' : null,
  ]);
}

export function speciesHeld(tank: Pick<LabTank, 'state' | 'hour'>): Counted[] {
  const { fish, colonies, plants } = tank.state;
  const counts = new Map<Species, number>();
  for (const { species } of [...fish, ...plants]) counts.set(species, (counts.get(species) ?? 0) + 1);
  for (const colony of colonies) counts.set(colony.species, Math.round(headCount(colony)));
  return ORDER.flatMap((species) => {
    const count = counts.get(species) ?? 0;
    return count > 0 ? [named(species, count, severityOfSpecies(tank, species))] : [];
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
