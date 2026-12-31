/**
 * Session persistence for the headless CLI.
 *
 * A session is a frozen snapshot of an ongoing simulation: the engine config,
 * the current `SimulationState`, and the history of its last days, read hourly.
 * It is stored as JSON at `.simstate/current.json` (gitignored).
 */

import { mkdirSync, readFileSync, writeFileSync, existsSync, renameSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { clutchesWithMothers, STATE_VERSION, type SimulationState } from '../simulation/index.js';
import { type TunableConfig, DEFAULT_CONFIG } from '../simulation/config/index.js';
import { historyOf, joinHistory, lastSamples, runForward, type History } from '../keeper/index.js';

export const DEFAULT_SESSION_PATH = resolve(process.cwd(), '.simstate/current.json');

/** Bumped when what a session keeps around its tank changes shape: its history's readings among it. */
export const SESSION_VERSION = 3;

export interface Session {
  version: number;
  /** The engine's `STATE_VERSION` it was saved at. */
  stateVersion: number;
  createdAt: string;
  name?: string;
  config: TunableConfig;
  state: SimulationState;
  history: History;
}

export interface LoadOptions {
  path?: string;
}

export function sessionPath(path?: string): string {
  return path ?? DEFAULT_SESSION_PATH;
}

export function hasSession(path?: string): boolean {
  return existsSync(sessionPath(path));
}

export function loadSession(options: LoadOptions = {}): Session {
  const file = sessionPath(options.path);
  if (!existsSync(file)) {
    throw new Error(
      `No session found at ${file}. Run "sim new --preset=<id>" first.`
    );
  }
  const raw = readFileSync(file, 'utf8');
  const parsed = JSON.parse(raw) as Session;
  const [saved, expected] = [`${parsed.version}.${parsed.stateVersion}`, `${SESSION_VERSION}.${STATE_VERSION}`];
  if (saved !== expected) throw new Error(`Unsupported session version ${saved} (expected ${expected}).`);
  return {
    ...parsed,
    state: { ...parsed.state, clutches: clutchesWithMothers(parsed.state.clutches, parsed.state.fish) },
  };
}

export function saveSession(session: Session, options: LoadOptions = {}): void {
  const file = sessionPath(options.path);
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(session, null, 2), 'utf8');
  renameSync(tmp, file);
}

export function createSession(
  state: SimulationState,
  config: TunableConfig = DEFAULT_CONFIG,
  name?: string
): Session {
  return {
    version: SESSION_VERSION,
    stateVersion: STATE_VERSION,
    createdAt: new Date().toISOString(),
    name,
    config,
    state,
    history: historyOf(state, config),
  };
}

/** The last 30 days of hours: a session's file stops growing past them. */
export const HISTORY_CAP = 720;

const extend = (history: History, later: History): History => lastSamples(joinHistory(history, later), HISTORY_CAP);

/** The session with its tank changed by hand to `state`, its last hour read again so the trace has the change. */
export function changeSession(session: Session, state: SimulationState): Session {
  const done = state.logs.slice(session.state.logs.length);
  return { ...session, state, history: extend(session.history, historyOf(state, session.config, done)) };
}

/** The session so many hours on, under no keeper. */
export function carrySession(session: Session, hours: number): Session {
  const { state, history } = runForward(session.state, {
    keeper: { schedule: [] },
    config: session.config,
    untilTick: session.state.tick + hours,
    sampleEvery: 1,
  });
  return { ...session, state, history: extend(session.history, history) };
}
