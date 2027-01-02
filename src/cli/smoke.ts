/**
 * Smoke scenario — drives the full CLI surface end-to-end.
 *
 * Each step is the same call path that the command-line dispatcher uses so
 * that API drift in the engine breaks this in a meaningful, actionable way.
 * The scenario is deliberately short; it's a wiring check, not a calibration.
 */

import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { andThen, applyAction, faultText, scaleFlora, sizeOf, unmoved, type Acted, type Action, type Fault, type SimulationState } from '../simulation/index.js';
import { openPreset } from '../presets/index.js';
import { carrySession, changeSession, createSession, loadSession, saveSession, sessionPath } from './session.js';
import { renderObserve, renderTrace } from './format.js';
import { parseDuration } from './duration.js';

export interface SmokeReport {
  passed: boolean;
  steps: Array<{ name: string; ok: boolean; detail?: string }>;
}

function sound<T extends { faults: readonly Fault[] }>(done: T): T {
  if (done.faults.length > 0) throw new Error(done.faults.map(faultText).join('; '));
  return done;
}

const act = (state: SimulationState, action: Action): Acted => sound(applyAction(state, action));

/**
 * Build a fresh session at a given path and exercise every CLI capability.
 * Returns a report and (when requested) cleans up the temp directory.
 */
export function runSmokeScenario(options: { path?: string; cleanup?: boolean } = {}): SmokeReport {
  const dir = options.path ?? mkdtempSync(join(tmpdir(), 'sim-smoke-'));
  const path = join(dir, 'current.json');
  const steps: SmokeReport['steps'] = [];

  function step(name: string, fn: () => void): void {
    try {
      fn();
      steps.push({ name, ok: true });
    } catch (err) {
      steps.push({ name, ok: false, detail: (err as Error).message });
    }
  }

  step('new (bare preset)', () => {
    const { state } = openPreset('bare');
    saveSession(createSession(state, 'smoke-run'), { path });
    if (!existsSync(path)) throw new Error('session file not written');
  });

  step('add plant', () => {
    const session = loadSession({ path });
    const acted = act(session.state, { type: 'addPlant', species: 'amazon_sword', initialSize: 50 });
    saveSession(changeSession(session, acted), { path });
    if (acted.state.plants.length !== session.state.plants.length + 1) throw new Error('plant not added');
  });

  step('add fish (neon tetra)', () => {
    const session = loadSession({ path });
    let acted = unmoved(session.state);
    for (let i = 0; i < 3; i++) acted = andThen(acted, (state) => act(state, { type: 'addFish', species: 'neon_tetra' }));
    saveSession(changeSession(session, acted), { path });
    if (acted.state.fish.length !== 3) throw new Error('fish not added');
  });

  step('remove a fish', () => {
    const session = loadSession({ path });
    const target = session.state.fish[0];
    if (!target) throw new Error('no fish to remove');
    const acted = act(session.state, { type: 'removeFish', fishId: target.id });
    saveSession(changeSession(session, acted), { path });
    if (acted.state.fish.length !== 2) throw new Error('remove fish no-op');
  });

  step('feed action', () => {
    const session = loadSession({ path });
    const acted = act(session.state, { type: 'feed', amount: 0.5 });
    saveSession(changeSession(session, acted), { path });
    if (acted.state.resources.food.grams <= 0) throw new Error('feed had no effect');
  });

  step('tick 48h', () => {
    const session = loadSession({ path });
    const count = parseDuration('48h');
    const { session: carried } = sound(carrySession(session, count));
    saveSession(carried, { path });
    if (carried.state.tick !== session.state.tick + count) throw new Error('tick did not advance');
  });

  step('dose action', () => {
    const session = loadSession({ path });
    const acted = act(session.state, { type: 'dose', amountMl: 1 });
    saveSession(changeSession(session, acted), { path });
  });

  step('waterChange action', () => {
    const session = loadSession({ path });
    const acted = act(session.state, { type: 'waterChange', amount: 0.25 });
    saveSession(changeSession(session, acted), { path });
    if (acted.state.resources.water !== session.state.tank.capacity) {
      throw new Error('water not refilled to capacity after change');
    }
  });

  step('topOff action', () => {
    const session = loadSession({ path });
    const acted = act(session.state, { type: 'topOff' });
    saveSession(changeSession(session, acted), { path });
  });

  step('trimPlants action', () => {
    const session = loadSession({ path });
    // Force a plant big enough to trim so the action reports work done.
    const inflated = {
      ...session.state,
      plants: session.state.plants.map((p) => ({ ...p, budget: scaleFlora(p.budget, 95 / sizeOf(p)) })),
    };
    const acted = act(inflated, { type: 'trimPlants', targetSize: 85 });
    saveSession(changeSession(session, acted), { path });
  });

  step('scrubAlgae action', () => {
    const session = loadSession({ path });
    act(session.state, { type: 'scrubAlgae' });
  });

  step('observe renders markdown', () => {
    const session = loadSession({ path });
    const md = renderObserve(session);
    if (!md.includes('# Session:')) throw new Error('observe missing heading');
  });

  step('trace renders CSV', () => {
    const session = loadSession({ path });
    const csv = renderTrace(session.history, {
      fields: ['temp', 'ph', 'tan'],
      every: 24,
    });
    const [header, ...rows] = csv.split('\n');
    if (!header?.startsWith('tick')) throw new Error('trace header malformed');
    if (rows.length === 0) throw new Error('trace produced no rows');
  });

  if (options.cleanup !== false) {
    rmSync(dir, { recursive: true, force: true });
  }

  return {
    passed: steps.every((s) => s.ok),
    steps,
  };
}

/** CLI-facing wrapper that returns a printable report. */
export function runSmoke(): string {
  const report = runSmokeScenario();
  const lines = [
    `# Smoke run — ${report.passed ? 'PASS' : 'FAIL'}`,
    '',
    ...report.steps.map(
      (s) => `${s.ok ? 'ok  ' : 'FAIL'} ${s.name}${s.detail ? ` (${s.detail})` : ''}`
    ),
  ];
  return lines.join('\n');
}

/** Re-export for tests that want to pin the default path. */
export { sessionPath };
