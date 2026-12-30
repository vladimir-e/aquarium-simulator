import { describe, it, expect } from 'vitest';
import {
  DEFAULT_CONFIG,
  getDkh,
  getMassFromPpm,
  headCount,
  sizeOf,
  totalFishMass,
  type SimulationState,
} from '../simulation/index.js';
import { runForward, type Chore, type Keeper } from '../keeper/index.js';
import { PRESETS, growPreset, openPreset, type PresetId, type Recipe } from './index.js';
import { presetOf } from './roster.js';

const run = (state: SimulationState, keeper: Keeper, days: number): SimulationState =>
  runForward(state, { keeper, config: DEFAULT_CONFIG, days }).state;

const stopping = ({ schedule }: Keeper, ...types: Chore['type'][]): Keeper => ({
  schedule: schedule.filter(({ action }) => !types.includes(action.type)),
});

const feedingOnly = ({ schedule }: Keeper): Keeper => ({ schedule: schedule.filter(({ action }) => action.type === 'feed') });

const stocked = ({ life }: Recipe): number => life.filter(({ action }) => action.type === 'addFish').length;

const nitrifiers = ({ resources: r }: SimulationState): number =>
  r.surfaceAob + r.surfaceNob + r.bedAob + r.bedNob + r.mediaAob + r.mediaNob;

describe('a recipe', () => {
  it('is plain data, the same after a trip through JSON', () => {
    for (const preset of PRESETS) expect(JSON.parse(JSON.stringify(preset))).toEqual(preset);
  });

  it('has an id of its own, a name and a line about it', () => {
    expect(new Set(PRESETS.map(({ id }) => id)).size).toBe(PRESETS.length);
    for (const { name, blurb } of PRESETS) expect([name, blurb].every((text) => text.length > 0)).toBe(true);
  });

  it('grows the same tank every time, off its data alone', () => {
    const scape = presetOf('aquascape-start');
    const grown = growPreset(scape);
    expect(growPreset(JSON.parse(JSON.stringify(scape)) as Recipe)).toStrictEqual(grown);
    expect(grown.state.tick).toBe(scape.age * 24);
    expect(grown.state.logs).toEqual([]);
  });

  it('answers the chores of its life the tank would not take', () => {
    const { refusals } = growPreset({ ...presetOf('bare'), age: 2, life: [{ on: 2, action: { type: 'waterChange', amount: 2 } }] });
    expect(refusals).toMatchObject([{ type: 'waterChange' }]);
  });
});

describe('openPreset', () => {
  it.each(PRESETS.map((preset) => [preset.id, preset] as const))('hands over the %s tank at its age, with its keeper', (id, preset) => {
    const { state, keeper } = openPreset(id);
    expect(state.tick).toBe(preset.age * 24);
    expect(state.tank.capacity).toBe(preset.tank.tankCapacity);
    expect(keeper).toEqual(preset.keeper);
    expect(run(state, keeper, 2).tick).toBe(state.tick + 48);
  });

  it.each(PRESETS.map((preset) => [preset.id, preset] as const))('the %s keeper carries the routine of its life on', (_, { life, keeper }) => {
    expect(life).toEqual(expect.arrayContaining(keeper.schedule));
  });

  it('the day after the community tank opens is an ordinary one, its water next changed a week after the last', () => {
    const { state, keeper } = openPreset('community');
    const changed = (days: number): boolean =>
      run(state, keeper, days).logs.some(({ message }) => message.includes('ater change'));
    expect([changed(1), changed(6), changed(7)]).toEqual([false, false, true]);
  });

  it('lives one life across the handover: kept on, it is the tank its recipe grows into a week later', () => {
    const recipe = presetOf('starter-kit');
    const { state, keeper } = openPreset('starter-kit');
    const later = growPreset({ ...recipe, age: recipe.age + 7 }).state;
    expect({ ...run(state, keeper, 7), logs: [] }).toEqual(later);
  });

  it('opens a tank of its own every time', () => {
    const first = openPreset('community');
    first.state.fish.length = 0;
    first.keeper.schedule.length = 0;
    expect(openPreset('community').state.fish.length).toBeGreaterThan(0);
    expect(openPreset('community').keeper).toEqual(presetOf('community').keeper);
  });

  it('refuses an id no preset has', () => {
    expect(() => openPreset('atlantis' as PresetId)).toThrow(/Unknown preset/);
  });
});

describe('what each preset promises', () => {
  it.each(['community', 'low-tech-planted', 'high-tech', 'overcrowded', 'daily-changes', 'starter-kit'] as const)(
    'the %s tank opens with all but the odd fish it was stocked with, and well',
    (id) => {
      const { fish } = openPreset(id).state;
      expect(fish.length).toBeGreaterThanOrEqual(0.9 * stocked(presetOf(id)));
      expect(Math.min(...fish.map(({ health }) => health))).toBeGreaterThan(90);
    }
  );

  it.each(['community', 'low-tech-planted', 'nano-shrimp', 'high-tech', 'overcrowded'] as const)(
    'the %s tank opens on a trace of ammonia and nitrite, and holds it through a month of its keeper',
    (id) => {
      const { state, keeper } = openPreset(id);
      const later = run(state, keeper, 30);
      for (const { resources, fish } of [state, later]) {
        const trace = getMassFromPpm(0.25, resources.water);
        expect(resources.ammonia).toBeLessThan(trace);
        expect(resources.nitrite).toBeLessThan(trace);
        expect(fish.length).toBeGreaterThanOrEqual(0.9 * state.fish.length);
      }
    }
  );

  it('the bare tank is new and empty', () => {
    const { tick, fish, plants, colonies } = openPreset('bare').state;
    expect([tick, fish, plants, colonies]).toEqual([0, [], [], []]);
  });

  it('the starter kit’s fish live under its keeper, and are dead within a month of the water changes stopping', () => {
    const { state, keeper } = openPreset('starter-kit');
    expect(run(state, keeper, 30).fish.length).toBeGreaterThan(state.fish.length / 2);
    expect(run(state, stopping(keeper, 'waterChange'), 30).fish).toEqual([]);
  });

  it('the new aquascape has grown in since it was planted, with no fish and hardly a nitrifier', () => {
    const { state } = openPreset('aquascape-start');
    const planted = presetOf('aquascape-start').life.reduce(
      (sum, { action }) => sum + (action.type === 'addPlant' ? (action.initialSize ?? 0) : 0),
      0
    );
    expect(state.plants.reduce((sum, plant) => sum + sizeOf(plant), 0)).toBeGreaterThan(planted);
    expect(state.fish).toEqual([]);
    expect(nitrifiers(state)).toBeLessThan(nitrifiers(openPreset('community').state) / 1000);
  });

  it('the shrimp have bred to several times what went in', () => {
    const { colonies } = openPreset('nano-shrimp').state;
    expect(headCount(colonies[0]!)).toBeGreaterThan(3 * 20);
  });

  it('the overcrowded tank lives on its keeper: fed and otherwise left, it is dead in six weeks', () => {
    const { state, keeper } = openPreset('overcrowded');
    expect(run(state, keeper, 42).fish.length).toBeGreaterThanOrEqual(0.9 * state.fish.length);
    expect(run(state, feedingOnly(keeper), 42).fish.length).toBeLessThan(0.1 * state.fish.length);
  });

  it('the too-clean tank keeps a far smaller colony to its fish than the community, a bare bed and tap water', () => {
    const { state } = openPreset('daily-changes');
    const settled = openPreset('community').state;
    const perGram = (tank: SimulationState): number => nitrifiers(tank) / totalFishMass(tank.fish);
    const mulm = ({ equipment, tank }: SimulationState): number => equipment.substrate.organicReserve.grams / tank.capacity;
    expect(perGram(state)).toBeLessThan(perGram(settled) / 2);
    expect(mulm(state)).toBeLessThan(mulm(settled) / 5);
    expect(getDkh(state.resources.kh, state.resources.water)).toBeCloseTo(state.environment.tapKh, 0);
  });
});
