import { andThen, applyAction, unmoved, type Acted, type Action, type SimulationState } from '../../index.js';
import type { Chore, Keeper } from '../../keeper/index.js';
import type { Species } from '../draw/catalogue.js';
import type { GaugeId } from '../bands/gauges.js';

/** One thing about an act a reader can set. Setting it hands back the act's settings with that changed. */
export type Control<S> =
  | { kind: 'amount'; label: string; value: number; min: number; max: number; step: number; says: string; to: (value: number) => S }
  | { kind: 'count'; label: string; value: number; min: number; max: number; to: (value: number) => S }
  /** `isTitled` stands beside the act's name: whether it is on at all. */
  | { kind: 'pick'; label: string; options: Option<S>[]; isTitled?: true };

export interface Option<S> {
  label: string;
  species?: Species;
  chosen: boolean;
  to: S;
}

export interface Hand<S extends object = object> {
  name: string;
  /** How it opens on this tank, or the few words for why there is nothing for it to do. */
  start(state: SimulationState, keeper: Keeper): S | string;
  /** The tank it leaves and what it moved: the same tank where it does not take it. */
  do(state: SimulationState, settings: S): Acted;
  refusal?(state: SimulationState, settings: S): string;
  stands?(state: SimulationState): string;
  /** `isNew` where it fits a device the tank does not have. */
  title(settings: S, state: SimulationState, isNew?: boolean): string;
  /** The title without what its sliders already say, where it is long. */
  heading?(settings: S, state: SimulationState, isNew?: boolean): string;
  /** What it is called on its curve, where neither its title nor its button is short enough. */
  curve?(settings: S): string;
  button(settings: S, state: SimulationState, isNew?: boolean): string;
  note(settings: S, state: SimulationState): string;
  /** What a hand that starts a new tank leaves of this one for good. Only such a hand has it. */
  leavesBehind?: string;
  controls(settings: S, state: SimulationState): Control<S>[];
  /** The other ways a finger may set it any moment, nearest first: worth running the days after before they are asked for. */
  nearby?(settings: S): S[];
  moves: readonly GaugeId[];
  /** The figure worth watching over the two days after. */
  follow(settings: S, state: SimulationState): GaugeId;
}

export const hand = <S extends object>(made: Hand<S>): Hand => made;

/** Actions one after another, and none of them where the tank turns one down. */
export function actAll(state: SimulationState, actions: readonly Action[]): Acted {
  let next = unmoved(state);
  for (const action of actions) {
    const result = applyAction(next.state, action);
    if (result.outcome === 'refused') return unmoved(state);
    next = andThen(next, () => result);
  }
  return next;
}

export const act = (state: SimulationState, action: Action): Acted => actAll(state, [action]);

type ChoreOf<T extends Chore['type']> = Extract<Chore, { type: T }>;

export const keptAs = <T extends Chore['type']>({ schedule }: Keeper, type: T): ChoreOf<T> | undefined =>
  schedule.map(({ action }) => action).find((action): action is ChoreOf<T> => action.type === type);

export const picks = <S, V>(values: readonly V[], chosen: V, label: (value: V) => string, to: (value: V) => S): Option<S>[] =>
  values.map((value) => ({ label: label(value), chosen: value === chosen, to: to(value) }));

/** The standard steps with the one a tank stands on among them. */
export const withCurrent = (steps: readonly number[], current: number): number[] =>
  steps.includes(current) ? [...steps] : [...steps, current].sort((a, b) => a - b);

export const percent = (share: number): string => `${Math.round(share * 100)}%`;

/** A slider that stops at each of some values, however unevenly they lie. */
export const stepped = <S, V extends number>(label: string, values: readonly V[], current: V, says: (value: V) => string, to: (value: V) => S): Control<S> => ({
  kind: 'amount',
  label,
  value: values.indexOf(current),
  min: 0,
  max: values.length - 1,
  step: 1,
  says: says(current),
  to: (stop) => to(values[stop]!),
});
