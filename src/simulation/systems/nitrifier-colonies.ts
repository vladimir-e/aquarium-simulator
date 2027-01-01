/**
 * The nitrifiers' colonies over the hour: they grow on what they oxidised, die
 * at the pace their oxygen leaves them, and trade cells through the water.
 */

import { moved, type Effect } from '../core/effects.js';
import { hourlyDraw } from '../core/kinetics.js';
import { sum } from '../core/sum.js';
import { COLONY_KEYS, GUILDS, guildIn, HABITATS, KINDS, mapHabitats, type ColonyKey, type Habitat, type Nitrifier } from '../resources/index.js';
import { nitrifierGrowthInhibition, nitrifierOxygenFactor, nitrifierPace, survivalOxygenFactor, UNINHIBITED, type Inhibitors } from './nitrifier-pace.js';
import { accessibleShare, shear, type Quarters } from './nitrifier-quarters.js';
import { ANOXIC_DEATH_RATE, BACTERIA_DEATH_RATE, DETACHMENT_RATE, NITRIFIER_TRAITS, SEEDING_RATE } from './nitrifiers.js';
import type { Nitrified, Nitrifiers } from './nitrogen-cycle.js';

/**
 * Nitrifiers reaching the tank each tick, in the water and from the air
 * above it — a trickle of each kind that never stops, so every one is always
 * present and grows the moment it has something to oxidise.
 *
 * Per litre of standing water rather than per cm² of surface, which is also the
 * only form that holds the cycling clock volume-independent: glass area grows
 * with the square of a tank's linear size and filter media is a flat cm² per
 * filter type, so a seed quoted per cm² would hand a nano nearly twice the head
 * start per litre a stock tank gets.
 */
export function calculateSeeding(water: number): number {
  return Math.max(0, water) * SEEDING_RATE;
}

/** What a colony lives and dies at per cell per tick. */
export interface ColonyRates {
  growthRate: number;
  deathRate: number;
  /** What it would die at with no oxygen at all. */
  anoxicDeathRate: number;
}

/**
 * A colony's two flows for one tick.
 *
 * Growth is scaled by `utilization` — the share of its processing capacity the
 * colony actually used this tick — and tapers to nothing as it and the `neighbours`
 * of its guild fill their surface.
 *
 * Utilization is dimensionless (consumed / capacity), so per-capita growth reads
 * how hard the colony is working rather than how big it or the tank is.
 *
 * Decay is unconditional. Bacteria do not starve to death the moment a meal
 * ends — they fade over days, halving in under a week at 25 °C. Buried cells die
 * at the anoxic pace.
 */
export function calculateColonyFlows(
  population: number,
  utilization: number,
  { growthRate, deathRate, anoxicDeathRate }: ColonyRates,
  maxPopulation: number,
  neighbours = 0
): { growth: number; death: number } {
  const guild = population + neighbours;
  const accessible = population * accessibleShare(guild, maxPopulation);
  const room = maxPopulation > 0 ? 1 - Math.min(1, guild / maxPopulation) : 0;
  return {
    growth: accessible * growthRate * utilization * room,
    death: accessible * deathRate + (population - accessible) * anoxicDeathRate,
  };
}

/**
 * A colony's per-cell rates at this temperature and oxygen, beside these
 * inhibitors. Death slides from maintenance decay to its anoxic pace as the oxygen
 * goes, the two-process form activated-sludge models give decay.
 */
export function colonyRates(
  kind: Nitrifier,
  temperature: number,
  oxygen: number,
  inhibitors: Inhibitors = UNINHIBITED
): ColonyRates {
  const { tau, supply } = nitrifierPace(temperature);
  const alive = survivalOxygenFactor(oxygen);
  return {
    growthRate:
      NITRIFIER_TRAITS[kind].growthRate *
      supply *
      nitrifierOxygenFactor(kind, oxygen) *
      nitrifierGrowthInhibition(kind, inhibitors),
    deathRate: (BACTERIA_DEATH_RATE * alive + ANOXIC_DEATH_RATE * (1 - alive)) * tau,
    anoxicDeathRate: ANOXIC_DEATH_RATE * tau,
  };
}

/**
 * Cells of one guild, whatever their kinds, landing in each habitat out of `adrift` in the water: by
 * the room each has free and by how much of the water reaches it in the hour.
 * They fill that room as they land, so ever fewer hold where little is left,
 * and those that find none are lost.
 */
export function landCells(
  adrift: number,
  room: Record<Habitat, number>,
  quarters: Record<Habitat, Quarters>,
  water: number
): Record<Habitat, number> {
  const reach = mapHabitats((habitat) => (water > 0 ? hourlyDraw(quarters[habitat].flow / water) : 0));
  const open = sum(HABITATS.map((habitat) => room[habitat] * reach[habitat]));
  return mapHabitats((habitat) => (open > 0 ? room[habitat] * hourlyDraw((adrift * reach[habitat]) / open) : 0));
}

/** The colonies in the quarters they live in, and the water between them. */
type QuarteredColonies = Pick<Nitrifiers, 'water' | 'temperature' | 'colonies' | 'quarters'>;

/** One colony's hour, in bacteria units. */
export interface NitrifierHour {
  key: ColonyKey;
  growth: number;
  death: number;
  /** Cells that landed on it out of the water, less those it shed into it. */
  drift: number;
}

/**
 * What every colony gains and loses over an hour that nitrified this much. Each
 * sheds what the current shears off it into the water, where the cells join the
 * ones seeding it and land wherever in the tank its guild has room, each kind
 * its share of what is adrift.
 */
export function colonyHour(
  { inside, inhibitors, utilization }: Pick<Nitrified, 'inside' | 'inhibitors' | 'utilization'>,
  { water, temperature, colonies, quarters }: QuarteredColonies
): NitrifierHour[] {
  const seeding = calculateSeeding(water);
  return GUILDS.flatMap((guild) => {
    const held = mapHabitats((habitat) => guildIn(colonies, guild, habitat));
    const share = mapHabitats((habitat) => accessibleShare(held[habitat], quarters[habitat].ceiling));
    const room = mapHabitats((habitat) => quarters[habitat].ceiling - held[habitat] * share[habitat]);
    const loose = KINDS[guild].map((kind) => {
      const shed = mapHabitats(
        (habitat) => colonies[COLONY_KEYS[habitat][kind]] * share[habitat] * DETACHMENT_RATE * shear(quarters[habitat])
      );
      return { kind, shed, adrift: seeding + sum(Object.values(shed)) };
    });
    const everyKind = sum(loose.map(({ adrift }) => adrift));
    const landing = landCells(everyKind, room, quarters, water);
    return loose.flatMap(({ kind, shed, adrift }) =>
      HABITATS.map((habitat) => {
        const key = COLONY_KEYS[habitat][kind];
        const landed = everyKind > 0 ? (landing[habitat] * adrift) / everyKind : 0;
        return {
          key,
          drift: landed - shed[habitat],
          ...calculateColonyFlows(
            colonies[key],
            utilization[kind][habitat],
            colonyRates(kind, temperature, inside[habitat], inhibitors[habitat]),
            quarters[habitat].ceiling,
            held[habitat] - colonies[key]
          ),
        };
      })
    );
  });
}

/** What every colony gains and loses over the hour it oxidised so. */
export const turnover = (nitrifiers: QuarteredColonies, hour: Nitrified): Effect[] =>
  colonyHour(hour, nitrifiers).flatMap(({ key, growth, death, drift }) => [
    ...moved(key, growth, { cause: 'nitrogen-cycle-growth' }),
    ...moved(key, -death, { cause: 'nitrogen-cycle-death' }),
    ...moved(key, drift, { cause: 'nitrogen-cycle-drift' }),
  ]);
