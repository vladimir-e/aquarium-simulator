import { headCount, type SimulationState } from '../../index.js';
import { ANIMALS, PLANTS, drawingOf, type Role, type Species } from '../draw/catalogue.js';
import { edgesOf, severityOf, worst, type Severity } from '../bands/bands.js';
import type { GaugeId } from '../bands/gauges.js';
import { once } from '../once.js';
import type { LabTank } from '../terms.js';
import { conditionsOf, courseOf, hungerOf } from './condition.js';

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

type Lived = Pick<LabTank, 'state' | 'day'>;

/** The figure a species' condition is judged as. */
export const conditionGauge = ({ fish, colonies }: SimulationState, species: Species): GaugeId =>
  fish.some((one) => one.species === species) ? 'weakestFish' : colonies.some((one) => one.species === species) ? 'crawlerCondition' : 'weakestPlant';

/** How the worst off of one species stands: by its own condition, by its falling over the day, or by its hunger. Water out of its range stains the water's figure, and no animal that stands it. */
function severityOfSpecies(tank: Lived, species: Species): Severity {
  const { state } = tank;
  const own = severityOf(conditionGauge(state, species), Math.min(...conditionsOf(state, species)), edgesOf(state));
  return worst([own, courseOf(tank, species) === 'falling' ? 'watch' : 'safe', hungerOf(tank, species)]);
}

const countIn = (tank: Lived): Counted[] => {
  const { fish, colonies, plants } = tank.state;
  const counts = new Map<Species, number>();
  for (const { species } of [...fish, ...plants]) counts.set(species, (counts.get(species) ?? 0) + 1);
  for (const colony of colonies) counts.set(colony.species, Math.round(headCount(colony)));
  return ORDER.flatMap((species) => {
    const count = counts.get(species) ?? 0;
    return count > 0 ? [named(species, count, severityOfSpecies(tank, species))] : [];
  });
};

/** Every species that lives in a tank, animals first, in the order they are drawn in. */
export const speciesHeld = once(countIn);

const FAR: Record<Severity, number> = { safe: 0, watch: 1, alert: 2 };

/** Which of some species is worst off; null where none of them lives here. */
export function worstOff(tank: Lived, isOne: (species: Species) => boolean): Species | null {
  const least = (species: Species): number => Math.min(...conditionsOf(tank.state, species));
  const [first] = speciesHeld(tank)
    .filter(({ species }) => isOne(species))
    .sort((a, b) => FAR[b.severity] - FAR[a.severity] || least(a.species) - least(b.species));
  return first?.species ?? null;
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
