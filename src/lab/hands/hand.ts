import { DEFAULT_CONFIG, applyAction, type Action, type SimulationState } from '../../index.js';
import type { Chore, Keeper } from '../../keeper/index.js';
import type { Species } from '../draw/catalogue.js';
import type { GaugeId } from './gauges.js';

/** One thing about an act a reader can set. Setting it hands back the act's settings with that changed. */
export type Control<S> =
  | { kind: 'amount'; label: string; value: number; min: number; max: number; step: number; says: string; to: (value: number) => S }
  | { kind: 'count'; label: string; value: number; min: number; max: number; to: (value: number) => S }
  | { kind: 'pick'; label: string; options: Option<S>[] };

export interface Option<S> {
  label: string;
  species?: Species;
  chosen: boolean;
  to: S;
}

/** One thing a keeper's hand does to a tank. */
export interface Hand<S extends object = object> {
  name: string;
  /** How it opens on this tank, or the few words for why there is nothing for it to do. */
  start(state: SimulationState, keeper: Keeper): S | string;
  /** The tank it leaves: the same one where the tank does not take it. */
  do(state: SimulationState, settings: S): SimulationState;
  /** Why the tank does not take it as it is set. */
  refusal?(state: SimulationState, settings: S): string;
  /** How a fitted device is set, in a few words. */
  stands?(state: SimulationState): string;
  title(settings: S, state: SimulationState): string;
  button(settings: S, state: SimulationState): string;
  /** What to know before doing it. */
  note(settings: S, state: SimulationState): string;
  controls(settings: S, state: SimulationState): Control<S>[];
  /** The other ways a finger may set it any moment, nearest first: worth running the days after before they are asked for. */
  nearby?(settings: S): S[];
  /** The figures it moves. */
  moves: readonly GaugeId[];
  /** The figure worth watching over the two days after. */
  follow(settings: S, state: SimulationState): GaugeId;
}

export const hand = <S extends object>(made: Hand<S>): Hand => made;

/** Actions one after another, and none of them where the tank turns one down. */
export function actAll(state: SimulationState, actions: readonly Action[]): SimulationState {
  let next = state;
  for (const action of actions) {
    const { state: after } = applyAction(next, action, DEFAULT_CONFIG);
    if (after === next) return state;
    next = after;
  }
  return next;
}

export const act = (state: SimulationState, action: Action): SimulationState => actAll(state, [action]);

type ChoreOf<T extends Chore['type']> = Extract<Chore, { type: T }>;

/** How the keeper does a chore, where the schedule has it. */
export const keptAs = <T extends Chore['type']>({ schedule }: Keeper, type: T): ChoreOf<T> | undefined =>
  schedule.map(({ action }) => action).find((action): action is ChoreOf<T> => action.type === type);

export const picks = <S, V>(values: readonly V[], chosen: V, label: (value: V) => string, to: (value: V) => S): Option<S>[] =>
  values.map((value) => ({ label: label(value), chosen: value === chosen, to: to(value) }));

/** The standard steps with the one a tank stands on among them. */
export const withCurrent = (steps: readonly number[], current: number): number[] =>
  steps.includes(current) ? [...steps] : [...steps, current].sort((a, b) => a - b);

export const percent = (share: number): string => `${Math.round(share * 100)}%`;
