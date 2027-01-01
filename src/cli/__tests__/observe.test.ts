import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { NITRATE_EDGE, applyAction, createSimulation, dailyLightIntegral, runHour, type Action, type SimulationState } from '../../simulation/index.js';
import { DEFAULT_CONFIG } from '../../simulation/config/index.js';
import { renderObserve } from '../format.js';
import { createSession } from '../session.js';
import { withStores } from '../../simulation/tests/plant.js';

function observe(state: SimulationState): string {
  return renderObserve(createSession(state, DEFAULT_CONFIG));
}

function line(text: string, prefix: string): string {
  return text.split('\n').find((row) => row.startsWith(prefix))!;
}

describe('renderObserve', () => {
  it('marks a toxin past the line its alert fires at, and no sooner', () => {
    const tank = createSimulation({ tankCapacity: 100 });
    for (const [nitrate, isMarked] of [[0, false], [0.9 * NITRATE_EDGE, false], [1.1 * NITRATE_EDGE, true]] as const) {
      const text = observe(produce(tank, (draft) => void (draft.resources.nitrate = nitrate * tank.resources.water)));
      expect(line(text, '- NO3:').endsWith(' !')).toBe(isMarked);
    }
  });

  it('marks the gases where the water runs short of oxygen or over on CO₂', () => {
    const tank = createSimulation({ tankCapacity: 100 });
    const gases = (oxygen: number, co2: number): string =>
      line(observe(produce(tank, (draft) => void Object.assign(draft.resources, { oxygen, co2 }))), '**Gases**');
    expect(gases(8, 2)).toMatch(/mg\/L$/);
    expect(gases(2, 2)).toMatch(/ !$/);
    expect(gases(8, 60)).toMatch(/ !$/);
  });

  it('reads KH as a kit does, 0 once the water holds free acid', () => {
    const acid = produce(createSimulation({ tankCapacity: 100 }), (draft) => void (draft.resources.kh = -500));
    expect(line(observe(acid), 'Tank:')).toContain('KH 0 dKH');
  });

  it('counts as sick what loses condition over the hour ahead, of fish and plants', () => {
    const stocking: Action[] = [
      { type: 'addFish', species: 'neon_tetra' },
      { type: 'addFish', species: 'neon_tetra' },
      { type: 'addPlant', species: 'java_fern' },
    ];
    const stocked = stocking.reduce(
      (state, action) => applyAction(state, action).state,
      createSimulation({ tankCapacity: 100, tapKh: 2 })
    );
    const failing = produce(stocked, (draft) => {
      draft.resources.ammonia = 20 * draft.resources.water;
      draft.resources.temperature = 38;
      for (const plant of draft.plants) plant.budget.reserve = 0;
    });
    const { livestock, flora } = runHour(failing, DEFAULT_CONFIG);
    expect(livestock.vitalities.every(({ newCondition }, i) => newCondition < failing.fish[i].health - 1)).toBe(true);
    expect(flora.vitalities.every(({ newCondition }, i) => newCondition < failing.plants[i].condition - 0.01)).toBe(true);

    const text = observe(failing);
    expect(line(text, '**Fish')).toMatch(/% · 2 sick$/);
    expect(line(text, '**Plants')).toMatch(/% · 1 sick$/);

    const healthy = observe(stocked);
    expect(line(healthy, '**Fish')).not.toContain(' sick');
    expect(line(healthy, '**Plants')).not.toContain(' sick');
  });

  it('prints the planting’s reserve and the store running its Droop limit lowest, and what the nutrients say where they fall short', () => {
    const planted = applyAction(createSimulation({ tankCapacity: 100, tapKh: 2 }), { type: 'addPlant', species: 'java_fern' }).state;
    const drained = { ...planted, plants: planted.plants.map((plant) => withStores(plant, { iron: 0.05 })) };

    expect(line(observe(planted), '**Plants')).toBe('**Plants (1)** avg condition 100% · reserve 100%');
    expect(line(observe(planted), '**Nutrients**')).toMatch(/ppm · stores 100% · nothing dosed !$/);
    expect(line(observe(drained), '**Nutrients**')).toMatch(/ppm · stores 5% · nothing dosed !$/);
    const skewed = { ...planted, plants: planted.plants.map((plant) => withStores(plant, { nitrate: 0.3, phosphate: 0.2 })) };
    expect(line(observe(skewed), '**Nutrients**')).toMatch(/ppm · stores 30% · /);
    expect(line(observe(createSimulation({ tankCapacity: 100 })), '**Nutrients**')).toMatch(/ ppm$/);
  });

  it('prints the day of light the plants starve on, marked where it is short of what the worst-lit needs', () => {
    const planted = applyAction(createSimulation({ tankCapacity: 100 }), { type: 'addPlant', species: 'java_fern' }).state;
    const dark = produce(planted, (draft) => void draft.resources.lightByHour.fill(0));
    const light = (state: SimulationState): string => line(observe(state), '**Light**');
    const { settled, flora } = runHour(planted, DEFAULT_CONFIG);
    const day = dailyLightIntegral(settled.resources.lightByHour);
    const need = flora.light[0].substrateEdge;

    expect(day).toBeGreaterThan(need);
    expect(light(planted)).toContain(`daily ${day.toFixed(2)} mol/m²/d (need ${need.toFixed(2)})`);
    expect(light(planted)).not.toMatch(/ !$/);
    expect(light(dark)).toMatch(/ !$/);
    expect(light(createSimulation({ tankCapacity: 100 }))).toMatch(/mol\/m²\/d$/);
  });
});
