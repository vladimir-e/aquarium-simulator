import { alertLines } from '../../simulation/livestock/tolerance.js';
import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { applyAction, createSimulation, type Action, type SimulationState } from '../../simulation/index.js';
import { DEFAULT_CONFIG } from '../../simulation/config/index.js';
import {
  classifyVital,
  dailyLightReading,
  plantRows,
  readFish,
  readHourAhead,
} from '../../ui/run/index.js';
import { renderObserve } from '../format.js';
import { STATE_VERSION } from '../../simulation/index.js';
import { withStores } from '../../simulation/tests/plant.js';

function observe(state: SimulationState): string {
  return renderObserve({
    version: STATE_VERSION,
    createdAt: '',
    config: DEFAULT_CONFIG,
    state,
    history: [],
  });
}

function line(text: string, prefix: string): string {
  return text.split('\n').find((row) => row.startsWith(prefix))!;
}

describe('renderObserve', () => {
  it('marks a reading wherever the console tints it', () => {
    const tank = createSimulation({ tankCapacity: 100 });
    const ppm = (value: number): number => value * tank.resources.water;

    for (const nitrate of [0, 20, 200]) {
      const text = observe(produce(tank, (draft) => void (draft.resources.nitrate = ppm(nitrate))));
      const tinted = classifyVital('nitrate', nitrate, alertLines(tank)) !== 'ok';
      expect(line(text, '- NO3:').endsWith(' !')).toBe(tinted);
    }
  });

  it('reads KH as a kit does, 0 once the water holds free acid', () => {
    const acid = produce(createSimulation({ tankCapacity: 100 }), (draft) => void (draft.resources.kh = -500));
    expect(line(observe(acid), 'Tank:')).toContain('KH 0 dKH');
  });

  it('counts the sick flags the console reads, for fish and plants', () => {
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
    const ahead = readHourAhead(failing, DEFAULT_CONFIG);
    const fish = readFish(failing, DEFAULT_CONFIG, ahead).filter((read) => read.sick).length;
    const plants = plantRows(failing, ahead).filter((row) => row.sick).length;
    expect(fish).toBeGreaterThan(0);
    expect(plants).toBeGreaterThan(0);

    const text = observe(failing);
    expect(line(text, '**Fish').endsWith(`% · ${fish} sick`)).toBe(true);
    expect(line(text, '**Plants').endsWith(`% · ${plants} sick`)).toBe(true);

    const healthy = observe(stocked);
    expect(line(healthy, '**Fish')).not.toContain(' sick');
    expect(line(healthy, '**Plants')).not.toContain(' sick');
  });

  it('prints the planting’s reserve and the store running its Droop limit lowest, and what the nutrients say where the console flags them', () => {
    const planted = applyAction(createSimulation({ tankCapacity: 100, tapKh: 2 }), { type: 'addPlant', species: 'java_fern' }).state;
    const drained = { ...planted, plants: planted.plants.map((plant) => withStores(plant, { iron: 0.05 })) };

    expect(line(observe(planted), '**Plants')).toBe('**Plants (1)** avg condition 100% · reserve 100%');
    expect(line(observe(planted), '**Nutrients**')).toMatch(/ppm · stores 100% · nothing dosed !$/);
    expect(line(observe(drained), '**Nutrients**')).toMatch(/ppm · stores 5% · nothing dosed !$/);
    const skewed = { ...planted, plants: planted.plants.map((plant) => withStores(plant, { nitrate: 0.3, phosphate: 0.2 })) };
    expect(line(observe(skewed), '**Nutrients**')).toMatch(/ppm · stores 30% · /);
    expect(line(observe(createSimulation({ tankCapacity: 100 })), '**Nutrients**')).toMatch(/ ppm$/);
  });

  it('prints the day of light the plants starve on, marked where the console tints it', () => {
    const planted = applyAction(createSimulation({ tankCapacity: 100 }), {
      type: 'addPlant',
      species: 'java_fern',
    }).state;
    const dark = produce(planted, (draft) => void draft.resources.lightByHour.fill(0));

    for (const state of [planted, dark]) {
      const reading = dailyLightReading(readHourAhead(state, DEFAULT_CONFIG));
      const light = line(observe(state), '**Light**');

      expect(light).toContain(`daily ${reading.text}`);
      expect(light.endsWith(' !')).toBe(reading.status === 'warn' || reading.status === 'alert');
    }
  });
});
