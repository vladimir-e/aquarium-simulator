import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { produce } from 'immer';
import { applyAction, createSimulation, STATE_VERSION } from '../../simulation/index.js';
import { stock } from '../../simulation/tests/stocking.js';
import { openPreset } from '../../presets/index.js';
import { createHash } from 'node:crypto';
import {
  carrySession,
  changeSession,
  createSession,
  HISTORY_CAP,
  loadSession,
  saveSession,
  SESSION_VERSION,
} from '../session.js';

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
    const session = createSession(state, 'roundtrip');
    saveSession(session, { path });

    const loaded = loadSession({ path });
    expect(loaded.name).toBe('roundtrip');
    expect(loaded.state.tank.capacity).toBe(state.tank.capacity);
    expect(loaded.state.tick).toBe(0);
  });

  it('reloads an established tank whole', () => {
    const { state } = openPreset('community');
    saveSession(createSession(state, 'established'), { path });

    expect(loadSession({ path }).state).toEqual(state);
  });

  it('refuses a session saved at any other version', () => {
    const session = createSession(createSimulation({ tankCapacity: 40 }));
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
      (draft) => {
        draft.clutches.push({ id: 'clutch', species: 'guppy', eggs: 1, development: 0 });
        draft.standingFaults.push({ resource: 'food', cause: 'feeding', part: 'fish', bound: 'min', since: 0, last: 0 });
      }
    );
    const paths = (value: unknown, at: string): string[] => {
      if (Array.isArray(value)) return value.length === 0 ? [`${at}[empty]`] : value.flatMap((entry) => paths(entry, `${at}[]`));
      if (value === null || typeof value !== 'object') return [at];
      return Object.entries(value).flatMap(([key, held]) => paths(held, `${at}.${key}`));
    };
    const shapeOf = (value: unknown): string =>
      createHash('sha256').update([...new Set(paths(value, ''))].sort().join('\n')).digest('hex').slice(0, 12);
    const { state: tank, ...around } = createSession(state);
    expect(paths(tank, '').filter((path) => path.endsWith('[empty]'))).toEqual([]);

    // A new shape here takes a bump of its version with it, and then both are recorded.
    expect({ version: STATE_VERSION, shape: shapeOf(tank) }).toEqual({ version: 48, shape: '2b5afedbe83b' });
    expect({ version: SESSION_VERSION, shape: shapeOf(around) }).toEqual({ version: 7, shape: 'b8f72645f25a' });
  });

  it('refuses to load a missing session', () => {
    expect(() => loadSession({ path })).toThrow(/No session found/);
  });
});

describe('a session’s history', () => {
  const opened = createSession(createSimulation({ tankCapacity: 40 }));

  it('has the tank as it was opened, every hour since, and what was done to it by hand', () => {
    const { session: run } = carrySession(opened, 3);
    expect(run.history.ticks).toEqual([0, 1, 2, 3]);

    const fed = changeSession(run, applyAction(run.state, { type: 'feed', amount: 0.5 }));
    expect(fed.history.ticks).toEqual(run.history.ticks);
    expect(fed.history.readings.food.at(-1)).toBeCloseTo(run.history.readings.food.at(-1)! + 0.5, 10);
    expect(fed.history.tallies.foodFedG).toBe(0.5);
  });

  it('drops the oldest hours beyond the cap', () => {
    const { ticks } = carrySession(opened, HISTORY_CAP + 50).session.history;
    expect([ticks[0], ticks.at(-1), ticks.length]).toEqual([51, HISTORY_CAP + 50, HISTORY_CAP]);
  });
});
