import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { createSimulation } from '../create-simulation.js';
import type { SimulationState } from '../state.js';
import { portion } from '../core/organics.js';
import { stockColony } from '../livestock/colonies/body.js';
import { isGasEffect } from '../systems/gas-exchange.js';
import { runHour } from '../tick.js';
import { bloomAt } from './blooms.js';
import { fishRecord } from './fish.js';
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
    }
  );

describe('a close', () => {
  it('moves no gas: whatever does is in the balance and the air’s answer', () => {
    const { flora, livestock, bodies } = runHour(lively());
    for (const { effects } of [flora, livestock]) expect(effects.length).toBeGreaterThan(0);
    for (const { effects } of [flora, livestock, bodies]) expect(effects.filter(isGasEffect)).toEqual([]);
  });
});
