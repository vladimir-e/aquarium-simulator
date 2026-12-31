import { DEFAULT_CONFIG, HARDSCAPE_TANNINS, dailyLightIntegral, fishMass, type SimulationState } from '../../index.js';
import { READINGS, type ReadingId } from '../../readings/index.js';
import { drawingOf } from '../draw/catalogue.js';
import { hourName } from '../figures.js';
import type { Severity } from '../hands/bands.js';
import { GAUGES, say } from '../hands/gauges.js';
import { severityOfSpecies, speciesHeld } from './species.js';
import type { LabTank } from '../terms.js';
import { sayAmountWithUnit } from './amounts.js';
import type { LeaderId, PlaceId } from './lenses.js';

export interface Leader {
  id: string;
  title: string;
  line: string;
  /** What it names: a place, or one of these animals. */
  names: { place: PlaceId } | { animals: string[] };
  isWrong: boolean;
}

export type VesselStates = Partial<Record<string, Severity>>;

const CELLS_PER_BILLION = 1000;
const billions = (units: number): string => {
  const cells = units / CELLS_PER_BILLION;
  return cells < 0.1 ? 'under 0.1 bn' : `${cells.toFixed(1)} bn`;
};

/** How far a figure has to have come over its record to be said to have moved. */
const MOVED = 0.05;

function trend(now: number, record: readonly number[]): string {
  const [most, least] = [Math.max(now, ...record), Math.min(now, ...record)];
  const [says, from, up] = [billions(now), billions(most), billions(least)];
  if (now < most * (1 - MOVED) && says !== from) return `${says}, down from ${from}`;
  if (now > least * (1 + MOVED) && says !== up) return `${says}, up from ${up}`;
  return `${says}, holding`;
}

const isOut = (severity: Severity | undefined): boolean => severity === 'watch' || severity === 'alert';

/** The guild that should have cleared what is standing, or both of them with nothing standing. */
function guildsWanted(states: VesselStates): ReadingId[] {
  if (isOut(states.nitrite)) return ['media_nob'];
  return isOut(states.ammonia) ? ['media_aob'] : ['media_aob', 'media_nob'];
}

/** Whether what stands in the water does so for want of the bacteria on the filter's media: they are most of those that clear it, or were more than they are. */
export function isMediaAtFault({ state, history }: Pick<LabTank, 'state' | 'history'>, states: VesselStates): boolean {
  const falls = (all: 'aob' | 'nob', onMedia: 'media_aob' | 'media_nob'): boolean => {
    const now = READINGS[onMedia].read(state);
    return now * 2 >= READINGS[all].read(state) || now < (1 - MOVED) * Math.max(...history.readings[onMedia]);
  };
  return (isOut(states.nitrite) && falls('nob', 'media_nob')) || (isOut(states.ammonia) && falls('aob', 'media_aob'));
}

const MOST_SPECIES = 4;

function species(state: SimulationState): Leader[] {
  return speciesHeld(state)
    .filter(({ species: kind }) => 'level' in drawingOf(kind))
    .sort((a, b) => b.count - a.count)
    .slice(0, MOST_SPECIES)
    .map(({ species: kind, count, name }) => {
      const fish = state.fish.filter((one) => one.species === kind);
      const colony = state.colonies.find((one) => one.species === kind);
      const [low, grams] = colony
        ? [colony.condition, READINGS[`${colony.species}_mass`].read(state, DEFAULT_CONFIG) ?? 0]
        : [Math.min(...fish.map(({ health }) => health)), fish.reduce((sum, one) => sum + fishMass(one), 0)];
      return {
        id: kind,
        title: `${count} ${name}, ${count === 1 || colony ? '' : low < 99.5 ? 'the worst ' : 'all '}at ${low.toFixed(0)}`,
        line: `${grams.toFixed(1)} g${count > 1 ? ' between them' : ''}`,
        names: { animals: colony ? Array.from({ length: Math.min(count, 40) }, (_, i) => `${kind}_${i}`) : fish.map(({ id }) => id) },
        isWrong: severityOfSpecies(state, kind) !== 'safe',
      };
    });
}

const MAKE: Record<LeaderId, (tank: LabTank, states: VesselStates) => Leader[]> = {
  filterBacteria: ({ state, history }, states) => {
    const guilds = guildsWanted(states);
    const now = guilds.reduce((sum, id) => sum + (READINGS[id].read(state, DEFAULT_CONFIG) ?? 0), 0);
    const record = history.ticks.map((_, i) => guilds.reduce((sum, id) => sum + (history.readings[id][i] ?? 0), 0));
    return [{ id: 'filterBacteria', title: 'Bacteria in the filter', line: trend(now, record), names: { place: 'filter' }, isWrong: isMediaAtFault({ state, history }, states) }];
  },
  glassBacteria: ({ hour }) => {
    if (!hour) return [];
    const { drains } = hour.ledgers.ammonia;
    const all = drains.reduce((sum, { amount }) => sum + amount, 0);
    const theirs = drains.find(({ cause, part }) => cause === 'nitrogen-cycle-aob' && part === 'surface')?.amount ?? 0;
    const percent = Math.round((100 * theirs) / all);
    if (!(percent > 0)) return [];
    return [{ id: 'glassBacteria', title: 'Bacteria on glass and wood', line: `took ${percent}% of the ammonia that went`, names: { place: 'glass' }, isWrong: false }];
  },
  ph: ({ state }) => [
    {
      id: 'ph',
      title: `CO₂ at ${say('co2', GAUGES.co2.read(state))} mg/L pulls pH down`,
      line: `carbonate at ${say('kh', GAUGES.kh.read(state))} dKH holds it up`,
      names: { place: 'surface' },
      isWrong: false,
    },
  ],
  wood: ({ state, hour }) => {
    const pieces = state.equipment.hardscape.items.filter(({ type }) => type === 'driftwood');
    if (pieces.length === 0) return [];
    const acid = hour?.ledgers.kh.drains.find(({ cause }) => cause === 'driftwood-acid')?.amount ?? 0;
    const left = Math.round((100 * pieces.reduce((sum, { tannins }) => sum + tannins, 0)) / (pieces.length * HARDSCAPE_TANNINS.driftwood));
    return [
      {
        id: 'wood',
        title: `Driftwood, ${left}% of its tannins left`,
        line: acid > 0 ? `took ${sayAmountWithUnit('kh', acid)} of carbonate in the last hour` : 'giving nothing up',
        names: { place: 'wood' },
        isWrong: false,
      },
    ];
  },
  filterFlow: ({ state }) => {
    const { filter } = state.equipment;
    const flow = READINGS.filter_flow.read(state);
    return [
      {
        id: 'filterFlow',
        title: filter.enabled ? 'Filter running' : 'Filter off',
        line: filter.enabled ? `turns the tank over ${(flow / state.tank.capacity).toFixed(1)} times an hour` : 'no water passes through it',
        names: { place: 'filter' },
        isWrong: !filter.enabled,
      },
    ];
  },
  daylight: ({ state }) => {
    const { enabled, schedule } = state.equipment.light;
    if (!enabled) return [];
    return [
      {
        id: 'daylight',
        title: `${dailyLightIntegral(state.resources.lightByHour).toFixed(1)} mol/m² of light a day at the bed`,
        line: `the lamp burns ${hourName(schedule.startHour)} to ${hourName(schedule.startHour + schedule.duration)}`,
        names: { place: 'bed' },
        isWrong: false,
      },
    ];
  },
  algae: ({ state }, states) => [
    {
      id: 'algae',
      title: `Film ${say('film', GAUGES.film.read(state))}%, green water ${say('greenWater', GAUGES.greenWater.read(state))}%`,
      line: 'algae live on what the plants leave',
      names: { place: 'glass' },
      isWrong: isOut(states.film) || isOut(states.greenWater),
    },
  ],
  species: ({ state }) => species(state),
};

export const leadersOf = (ids: readonly LeaderId[], tank: LabTank, states: VesselStates): Leader[] => ids.flatMap((id) => MAKE[id](tank, states));
