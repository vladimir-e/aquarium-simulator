import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { createSimulation } from '../create-simulation.js';
import { unmoved, type Effect } from '../tank/effects.js';
import type { LogEntry } from '../tank/logging.js';
import { sum } from '../base/sum.js';
import * as flora from '../flora/index.js';
import * as livestock from '../livestock/index.js';
import * as microbes from '../microbes/index.js';
import type { Levels, System } from '../tank/system.js';
import type { SimulationState } from '../tank/state.js';
import { NUTRIENTS } from '../base/nutrients.js';
import { portion, scaleOrganics } from '../base/organics.js';
import { stockColony } from '../livestock/colonies/body.js';
import { awaitsAir } from '../water/gas-exchange.js';
import { runHour } from '../hour/tick.js';
import { bloomAt } from './blooms.js';
import { deltaOf } from './effects.js';
import { fishRecord } from './fish.js';
import { openedOn } from './open.js';
import { LEAN, ofFood } from './organics.js';
import { plantRecord } from './plant.js';
import { colonised } from './stocking.js';

/** A cycled, lit tank with every kind of organism in it, fed, its filter loaded and some of them failing. */
const lively = (): SimulationState =>
  produce(
    colonised(
      createSimulation({
        tankCapacity: 100,
        substrate: { type: 'aqua_soil' },
        filter: { enabled: true, type: 'canister' },
        light: { enabled: true, par: 90, schedule: { startHour: 0, duration: 24 } },
      })
    ),
    (draft) => {
      draft.plants = [
        plantRecord({ id: 'sword', species: 'amazon_sword', size: 60 }),
        plantRecord({ id: 'fern', species: 'java_fern', size: 40, condition: 30 }),
      ];
      draft.algae.film = { ...bloomAt(draft, 'film', 30), condition: 40 };
      draft.algae.greenWater = bloomAt(draft, 'greenWater', 20);
      draft.fish = [
        fishRecord({ id: 'angel', species: 'angelfish', gut: ofFood(0.01) }),
        fishRecord({ id: 'neon', gut: ofFood(0.005) }),
        fishRecord({ id: 'old', survivalDraw: 1 }),
      ];
      draft.clutches = [{ id: 'eggs', species: 'neon_tetra', eggs: 40, development: 0.5 }];
      draft.colonies = [stockColony('cherry_shrimp', 60), { ...stockColony('nerite', 5), condition: 40 }];
      draft.resources.food = ofFood(0.2);
      draft.resources.waste = portion(LEAN, 1);
      draft.resources.carrion = portion(LEAN, 0.5);
      draft.equipment.filter.debris = portion(LEAN, 2);
      draft.resources.ammonia = 20;
      draft.resources.nitrite = 10;
      for (const nutrient of NUTRIENTS) draft.resources[nutrient] = draft.resources.water;
    }
  );

const ALL_LEVELS = [0, 0.5, 8];

const copyOf = <T>(value: T): T => globalThis.structuredClone(value);

/** The system taken through an hour on this tank, each step against a copy of all it was handed: its responses at every level, asked for forwards and then back. */
function runThrough<Ready, Response extends { effects: Effect[] }, Closed extends { state: SimulationState; effects: Effect[]; logs: LogEntry[] }, L extends Levels>(
  { open, respond, close }: System<Ready, Response, Closed, L>,
  state: SimulationState,
  levels: readonly L[]
): void {
  const opened = copyOf(openedOn(state));
  const asOpened = copyOf(opened);
  const ready = open(opened);
  expect(opened).toStrictEqual(asOpened);

  const asReady = copyOf(ready);
  const asLevels = copyOf(levels);
  const first = copyOf(levels.map((level) => respond(ready, level)));
  const back = [...levels].reverse().map((level) => respond(ready, level));
  expect(back.reverse()).toStrictEqual(first);
  expect({ opened, ready, levels }).toStrictEqual({ opened: asOpened, ready: asReady, levels: asLevels });
  expect(new Set(first.map(({ effects }) => JSON.stringify(effects))).size).toBe(levels.length);

  for (const response of back) {
    const asAnswered = copyOf(response);
    close(opened.tank.state, ready, response);
    expect({ opened, ready, response }).toStrictEqual({ opened: asOpened, ready: asReady, response: asAnswered });
  }
}

describe('a system', () => {
  const tank = lively();
  const levels = ALL_LEVELS.map((oxygen) => ({ oxygen }));
  /** The tank as grazers leave it: this share of its waste, its ammonia and its filter's debris. */
  const grazedTo = (share: number): SimulationState =>
    produce(tank, ({ resources, equipment: { filter } }) => {
      resources.waste = scaleOrganics(resources.waste, share);
      resources.ammonia *= share;
      filter.debris = scaleOrganics(filter.debris, share);
    });

  it('answers a level alike whenever it is asked, and moves nothing it is handed from its open to its close', () => {
    runThrough(flora, tank, levels);
    runThrough(livestock, tank, levels);
    runThrough(microbes, tank, levels.map((level, i) => ({ ...level, afterBreath: grazedTo(1 / (i + 1)) })));
  });

  it('of the microbes, runs the filter by the debris the grazers leave in it, not by what it opened clogged with', () => {
    const clogged = produce(lively(), (draft) => void (draft.equipment.filter.debris = portion(LEAN, 200)));
    const grazed = produce(clogged, (draft) => void (draft.equipment.filter.debris = portion(LEAN, 20)));
    const trapped = (opening: SimulationState, afterBreath: SimulationState): number => {
      const { effects } = microbes.respond(microbes.open({ ...openedOn(clogged), tank: { ...unmoved(opening), held: [] } }), { oxygen: 8, afterBreath });
      return sum(effects.filter(({ resource, cause }) => resource === 'debris' && cause === 'filter').map((effect) => deltaOf(effect)));
    };
    expect(trapped(clogged, grazed)).toBeGreaterThan(trapped(clogged, clogged));
    expect(trapped(clogged, grazed)).toBe(trapped(grazed, grazed));
  });
});

describe('a close', () => {
  it('moves no gas: whatever does is in the balance and the air’s answer', () => {
    const hour = runHour(lively());
    const levels = { oxygen: hour.oxygen, afterBreath: hour.afterBreath };
    const ready = microbes.open({ ...openedOn(hour.opened), tank: { ...unmoved(hour.afterUptake), held: [] } });
    const ofMicrobes = microbes.close(hour.afterBreath, ready, microbes.respond(ready, levels));
    for (const { effects } of [hour.flora, hour.livestock, ofMicrobes]) expect(effects.length).toBeGreaterThan(0);
    for (const { effects } of [hour.flora, hour.livestock, ofMicrobes, hour.bodies]) expect(effects.filter(awaitsAir)).toEqual([]);
  });
});
