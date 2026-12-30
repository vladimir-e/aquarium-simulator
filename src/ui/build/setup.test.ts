import { describe, it, expect } from 'vitest';
import {
  LID_LABEL,
  LID_TYPES,
  driftsFromPreset,
  environmentNotes,
  presetLoadMessage,
  resizeConsequence,
  resizeDestroys,
} from './setup.js';
import { PRESETS, presetOf } from '../../presets/authoring.js';
import { presetTank } from '../test/presetTank';
import { TICKS_PER_DAY } from '../utils/clock.js';
import { DEFAULT_CONFIG } from '../../simulation/config/index.js';
import {
  ambientTemperature,
  applyAction,
  calculateEvaporationRatePerDay,
  calculateTemperatureDrift,
  tick,
  type SimulationState,
} from '../../simulation/index.js';

describe('environmentNotes', () => {
  it('reports the engine’s own evaporation rate under the lid the tank has', () => {
    const state = presetTank('community');
    const expected = calculateEvaporationRatePerDay(state, DEFAULT_CONFIG.evaporation);

    expect(expected).toBeGreaterThan(0);
    expect(environmentNotes(state, DEFAULT_CONFIG, 'metric').lid).toBe(
      `${expected.toFixed(1)} %/d evaporates`
    );
  });

  it('says nothing evaporates under a sealed lid rather than 0.0 %/d', () => {
    const state = presetTank('community');
    const sealed = { ...state, equipment: { ...state.equipment, lid: { type: 'sealed' as const } } };

    expect(environmentNotes(sealed, DEFAULT_CONFIG, 'metric').lid).toBe('nothing evaporates');
  });

  it('quotes the drift the room pulls, as a difference rather than a reading', () => {
    const state = presetTank('community');
    const cold = { ...state, environment: { ...state.environment, roomTemperature: 15 } };
    const drift = Math.abs(
      calculateTemperatureDrift(
        cold.resources.temperature,
        ambientTemperature(cold, DEFAULT_CONFIG.temperature),
        cold.resources.water,
        DEFAULT_CONFIG.temperature
      )
    );

    expect(drift).toBeGreaterThan(0);
    expect(environmentNotes(cold, DEFAULT_CONFIG, 'metric').room).toBe(
      `the water drifts ${drift.toFixed(1)}°C/h toward it`
    );
    expect(environmentNotes(cold, DEFAULT_CONFIG, 'imperial').room).toBe(
      `the water drifts ${((drift * 9) / 5).toFixed(1)}°F/h toward it`
    );
  });

  it('quotes the room as it stands this hour, swing and light included', () => {
    const state = presetTank('low-tech-planted');
    const at = (tick: number): SimulationState => ({ ...state, tick });
    const ambient = (tick: number): number => ambientTemperature(at(tick), DEFAULT_CONFIG.temperature);

    expect(ambient(17)).not.toBeCloseTo(ambient(5));
    expect(environmentNotes(at(17), DEFAULT_CONFIG, 'metric').room).not.toBe(
      environmentNotes(at(5), DEFAULT_CONFIG, 'metric').room
    );
  });

  it('says so when the water is already where the room pulls it', () => {
    const state = presetTank('community');
    const settled = {
      ...state,
      resources: {
        ...state.resources,
        temperature: ambientTemperature(state, DEFAULT_CONFIG.temperature),
      },
    };

    expect(environmentNotes(settled, DEFAULT_CONFIG, 'metric').room).toBe(
      'the water is already there'
    );
  });
});

describe('presetLoadMessage', () => {
  it('leads with the tank it opens and how long it has stood, and says nothing where nothing is lost', () => {
    const { name, age } = presetOf('community');
    expect(presetLoadMessage(presetOf('community'), presetTank('bare'))).toBe(`Opens “${name}” as it was grown, ${age} days in.`);
    expect(presetLoadMessage(presetOf('bare'), presetTank('bare'))).toBe('Opens “Bare Tank” as it was grown, new.');
  });

  it('names the time and the life the load takes with it', () => {
    let state = applyAction(presetTank('bare'), { type: 'addFish', species: 'neon_tetra' }).state;
    state = applyAction(state, { type: 'addPlant', species: 'java_fern' }).state;
    state = applyAction(state, { type: 'addColony', species: 'nerite', count: 3 }).state;
    state = { ...state, tick: 3 * TICKS_PER_DAY + 2 };

    expect(presetLoadMessage(presetOf('bare'), state)).toContain(
      'This one — 3d 2h · 1 fish · 1 plant · 1 colony — goes, water chemistry and biofilter with it.'
    );
  });
});

describe('driftsFromPreset', () => {
  it('says a preset just opened matches its own kit, however long it has stood', () => {
    for (const preset of PRESETS) {
      expect(driftsFromPreset(presetTank(preset.id), preset.id)).toBe(false);
    }
  });

  it('sees equipment, environment and tank move away from the defaults', () => {
    const state = presetTank('low-tech-planted');
    const drift = (next: SimulationState): boolean => driftsFromPreset(next, 'low-tech-planted');

    expect(
      drift({ ...state, equipment: { ...state.equipment, lid: { type: 'sealed' } } })
    ).toBe(true);
    expect(
      drift({ ...state, environment: { ...state.environment, roomTemperature: 30 } })
    ).toBe(true);
    expect(drift({ ...state, tank: { ...state.tank, capacity: 150 } })).toBe(true);
  });

  it('cancels a change against its own undo, where a touched flag could not', () => {
    const state = presetTank('low-tech-planted');
    const warmer = { ...state, environment: { ...state.environment, roomTemperature: 30 } };
    const back = {
      ...warmer,
      environment: { ...warmer.environment, roomTemperature: state.environment.roomTemperature },
    };

    expect(driftsFromPreset(warmer, 'low-tech-planted')).toBe(true);
    expect(driftsFromPreset(back, 'low-tech-planted')).toBe(false);
  });

  it('ignores what the engine drives on its own', () => {
    let state = presetTank('low-tech-planted');
    for (let i = 0; i < 30; i++) state = tick(state, DEFAULT_CONFIG);
    expect(driftsFromPreset(state, 'low-tech-planted')).toBe(false);
  });

  it('ignores stocking, because drift is a question about the equipment', () => {
    const stocked = applyAction(presetTank('bare'), { type: 'addFish', species: 'neon_tetra' }).state;
    expect(stocked.fish.length).toBe(1);
    expect(driftsFromPreset(stocked, 'bare')).toBe(false);
  });

  it('reads the tank against the preset it is being compared to, not the one it was built from', () => {
    const planted = presetTank('low-tech-planted');
    const others = PRESETS.filter((p) => p.id !== 'low-tech-planted').map((p) => p.id);
    for (const id of others) {
      expect(driftsFromPreset(planted, id)).toBe(true);
    }
  });
});

describe('LID_TYPES', () => {
  it('covers every lid the label map names', () => {
    expect([...LID_TYPES].sort()).toEqual(Object.keys(LID_LABEL).sort());
  });
});

describe('resizeConsequence', () => {
  it('names the new size and everything the rebuild costs', () => {
    const said = resizeConsequence(150, 'metric');

    expect(said).toContain('Rebuilding at 150 L');
    expect(said).toContain('new, empty tank');
    expect(said).toMatch(/biofilter/);
    expect(resizeConsequence(150, 'imperial')).toContain('40 gal');
  });
});

describe('resizeDestroys', () => {
  it('is true of any tank that has run or holds something, and false of a new empty one', () => {
    const bare = presetTank('bare');
    expect(resizeDestroys(bare)).toBe(false);
    expect(resizeDestroys({ ...bare, tick: 1 })).toBe(true);
    expect(resizeDestroys(applyAction(bare, { type: 'addColony', species: 'nerite', count: 1 }).state)).toBe(true);
  });
});
