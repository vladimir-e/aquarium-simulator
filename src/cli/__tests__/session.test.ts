import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { bloomAt } from '../../simulation/tests/blooms.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { produce } from 'immer';
import {
  calculatePassiveResources,
  createSimulation,
  scheduledLightHistory,
  settlePassiveResources,
  STATE_VERSION,
  tick,
} from '../../simulation/index.js';
import { DEFAULT_CONFIG } from '../../simulation/config/index.js';
import { stock } from '../../simulation/tests/stocking.js';
import { openPreset } from '../../presets/index.js';
import { createHash } from 'node:crypto';
import {
  carrySession,
  changeSession,
  createSession,
  hasSession,
  HISTORY_CAP,
  loadSession,
  saveSession,
  SESSION_VERSION,
} from '../session.js';
import { READINGS } from '../../readings/index.js';
import { configureSession } from '../sim.js';
import { renderObserve } from '../format.js';

let dir: string;
let path: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'sim-session-'));
  path = join(dir, 'current.json');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('session roundtrip', () => {
  it('creates, saves, and reloads a session', () => {
    const { state } = openPreset('bare');
    const session = createSession(state, DEFAULT_CONFIG, 'roundtrip');
    saveSession(session, { path });

    expect(hasSession(path)).toBe(true);
    const loaded = loadSession({ path });
    expect(loaded.name).toBe('roundtrip');
    expect(loaded.state.tank.capacity).toBe(state.tank.capacity);
    expect(loaded.state.tick).toBe(0);
    expect(loaded.config.nitrogenCycle).toEqual(DEFAULT_CONFIG.nitrogenCycle);
  });

  it('reloads an established tank whole', () => {
    const { state } = openPreset('community');
    saveSession(createSession(state, DEFAULT_CONFIG, 'established'), { path });

    expect(loadSession({ path }).state).toEqual(state);
  });

  it('refuses a session saved at any other version', () => {
    const session = createSession(createSimulation({ tankCapacity: 40 }), DEFAULT_CONFIG);
    for (const other of [{ stateVersion: STATE_VERSION - 1 }, { stateVersion: STATE_VERSION + 1 }, { version: SESSION_VERSION + 1 }]) {
      saveSession({ ...session, ...other }, { path });
      expect(() => loadSession({ path })).toThrow(/Unsupported session version/);
    }
  });

  it('moves a version whenever the shape it saves moves', () => {
    const state = produce(
      stock(
        createSimulation(
          { tankCapacity: 40, substrate: { type: 'aqua_soil' }, hardscape: { items: [{ id: 'rock', type: 'calcite_rock' }] } },
          1
        ),
        { type: 'addFish', species: 'guppy' },
        { type: 'addColony', species: 'nerite', count: 1 },
        { type: 'addPlant', species: 'java_fern' }
      ),
      (draft) => void draft.clutches.push({ id: 'clutch', species: 'guppy', eggs: 1, development: 0 })
    );
    const paths = (value: unknown, at: string): string[] => {
      if (Array.isArray(value)) return value.flatMap((entry) => paths(entry, `${at}[]`));
      if (value === null || typeof value !== 'object') return [at];
      return Object.entries(value).flatMap(([key, held]) => paths(held, `${at}.${key}`));
    };
    const shapeOf = (value: unknown): string =>
      createHash('sha256').update([...new Set(paths(value, ''))].sort().join('\n')).digest('hex').slice(0, 12);
    const { state: tank, config, ...around } = createSession(state);

    // A new shape here takes a bump of its version with it, and then both are recorded.
    expect({ version: STATE_VERSION, shape: shapeOf({ tank, config }) }).toEqual({ version: 32, shape: 'd546e8c1c859' });
    expect({ version: SESSION_VERSION, shape: shapeOf(around) }).toEqual({ version: 2, shape: 'f838308a8543' });
  });

  it('refuses to load a missing session', () => {
    expect(() => loadSession({ path })).toThrow(/No session found/);
  });
});

describe('a session’s history', () => {
  const opened = createSession(createSimulation({ tankCapacity: 40 }), DEFAULT_CONFIG);

  it('has the tank as it was opened, every hour since, and what was done to it by hand', () => {
    const run = carrySession(opened, 3);
    expect(run.history.ticks).toEqual([0, 1, 2, 3]);

    const fed = changeSession(run, stock(run.state, { type: 'feed', amount: 0.5 }));
    expect(fed.history.ticks).toEqual(run.history.ticks);
    expect(fed.history.readings.food.at(-1)).toBeCloseTo(run.history.readings.food.at(-1)! + 0.5, 10);
    expect(fed.history.tallies.foodFedG).toBe(0.5);
  });

  it('drops the oldest hours beyond the cap', () => {
    const { ticks } = carrySession(opened, HISTORY_CAP + 50).history;
    expect([ticks[0], ticks.at(-1), ticks.length]).toEqual([51, HISTORY_CAP + 50, HISTORY_CAP]);
  });
});

describe('configureSession', () => {
  const fresh = createSession(createSimulation({ tankCapacity: 200 }), DEFAULT_CONFIG, 'optics');
  const attenuation = String(2 * DEFAULT_CONFIG.optics.waterAttenuationPerCm);

  it('reads a tank still at hour zero, its whole day, through the optics it will run on', () => {
    const tuned = configureSession(fresh, 'optics.waterAttenuationPerCm', attenuation);

    expect(tuned.state.resources.lightByHour).toEqual(scheduledLightHistory(tuned.state, tuned.config.optics));
    expect(tuned.state.resources.lightByHour).not.toEqual(fresh.state.resources.lightByHour);
    expect(tuned.history.readings.floor_par).toEqual([READINGS.floor_par.read(tuned.state, tuned.config)]);
  });

  it('reads a running tank through the retuned water, and leaves it the day it has lived', () => {
    const lit = createSimulation({
      tankCapacity: 200,
      light: { enabled: true, par: 100, schedule: { startHour: 0, duration: 24 } },
    });
    let state = lit;
    for (let i = 0; i < 5; i++) state = tick(state, DEFAULT_CONFIG);
    const running = createSession(state, DEFAULT_CONFIG, 'optics');

    const tuned = configureSession(running, 'optics.waterAttenuationPerCm', attenuation);
    const light = calculatePassiveResources(tuned.state, tuned.config.optics).light;

    expect(tuned.state.resources.light).toBe(light);
    expect(Math.round(light)).toBeLessThan(Math.round(running.state.resources.light));
    expect(renderObserve(tuned)).toContain(`**Light** ${Math.round(light)} PAR`);
    expect(tuned.state.resources.lightByHour).toEqual(running.state.resources.lightByHour);
  });

  it('a non-optics leaf leaves a settled tank as it stands', () => {
    const green = produce(
      createSimulation({
        tankCapacity: 200,
        light: { enabled: true, par: 100, schedule: { startHour: 0, duration: 24 } },
      }),
      (draft) => {
        draft.algae.greenWater = bloomAt(draft, 'greenWater', 60);
      }
    );
    const settled = settlePassiveResources(tick(green, DEFAULT_CONFIG), DEFAULT_CONFIG.optics);
    expect(settled.resources.light).toBeGreaterThan(0);

    const running = createSession(settled, DEFAULT_CONFIG, 'optics');
    expect(configureSession(running, 'nutrients.fertilizerFormula.nitrate', '10').state).toBe(settled);
  });

  it('a leaf only the readings look at has the last hour read again under it', () => {
    const planted = openPreset('low-tech-planted').state;
    const running = createSession(planted, DEFAULT_CONFIG, 'optics');
    const { config, history } = configureSession(running, 'optics.leafAttenuationPerLai', '1.2');

    expect(history.ticks).toEqual(running.history.ticks);
    expect(history.readings.shade).toEqual([READINGS.shade.read(planted, config)]);
    expect(history.readings.shade).not.toEqual(running.history.readings.shade);
  });
});
