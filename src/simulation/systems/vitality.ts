/**
 * Vitality — the one model every organism with a condition runs on.
 *
 * `condition` (0–100) is the buffer between dying and thriving, normal at 100.
 * Each tick damage rates lower it, and the two ways back up — the benefits its
 * surroundings give and the repair its reserve paid for — raise it in
 * proportion to how far it has fallen, so nothing dies or heals instantly and
 * nothing mends an organism that is whole.
 *
 * That proportion is what makes a damage rate a condition: an organism settles
 * where its hour's damage equals what its deficit earns back, so a harm too
 * slow to kill still shows, and one past everything the tank gives back never
 * settles.
 *
 * Pure / framework-free — no Immer, no state mutation.
 */

import { sum } from '../core/sum.js';

/** Condition at and over which an organism reads healthy; under it every surface flags one. */
export const HEALTHY_CONDITION = 60;

/**
 * A single contribution to either damage or benefit, kept for UI display.
 *
 * Direction (damage vs. benefit) is carried by which array a factor lives
 * in — `VitalityInput.stressors` or `VitalityInput.benefits` — not by a
 * tag on the factor itself.
 */
export interface VitalityFactor<K extends string = string> {
  /** Stable identifier (used as React key, log channel, etc.). */
  key: K;
  /** Human-readable label. Plant cards / fish cards render this. */
  label: string;
  /** Magnitude in %/h. Always non-negative; direction comes from the array. */
  amount: number;
}

/** Inputs to a vitality computation. */
export interface VitalityInput<Harm extends string = string> {
  /**
   * Stressor factors (units: %/h), charged as given: the caller has
   * already folded in severity and hardiness (see {@link hardened}).
   */
  stressors: VitalityFactor<Harm>[];
  /** Benefit factors (units: %/h at a whole deficit — what each earns is its share of the one open). */
  benefits: VitalityFactor[];
  /** Current condition (0–100). */
  condition: number;
  /** Points its reserve repaired this hour. */
  healed: number;
}

/** Per-factor breakdown plus aggregated rates, for UI / debug. */
export interface VitalityBreakdown<Harm extends string = string> {
  stressors: VitalityFactor<Harm>[];
  /** What each benefit gives at a whole deficit. */
  benefits: VitalityFactor[];
  /** What each of them earned this tick, on the deficit there was to mend. */
  earned: VitalityFactor[];
  /** Total damage rate (%/h). */
  damageRate: number;
  /** Total benefit rate (%/h). */
  benefitRate: number;
  /** benefitRate − damageRate (%/h). */
  net: number;
  /** Points its reserve repaired this tick. */
  healed: number;
}

/** Result of a vitality tick. */
export interface VitalityResult<Harm extends string = string> {
  /** Updated condition (0–100). */
  newCondition: number;
  breakdown: VitalityBreakdown<Harm>;
}

/**
 * Scale damage factors by `1 − hardiness`, hardiness clamped to [0, 1].
 * The default way an organism's builder hardens what it charges; a channel
 * whose hardiness moves its tolerance instead is charged as built.
 */
export function hardened<K extends string>(factors: VitalityFactor<K>[], hardiness: number): VitalityFactor<K>[] {
  const factor = 1 - Math.max(0, Math.min(1, hardiness));
  return factors.map((f) => ({ ...f, amount: f.amount * factor }));
}

/** How far past the edge an organism of hardiness 1 tolerates. */
export const HARDY_TOLERANCE = 2;

/** How far out an organism of this hardiness carries each edge: × for a toxin, ÷ for oxygen. */
export function toleranceFactor(hardiness: number): number {
  return HARDY_TOLERANCE ** hardiness;
}

/** One tick of vitality: `condition + Σ benefits × deficit − Σ stressors + healed`, held within [0, 100]. */
export function computeVitality<Harm extends string>({ stressors, benefits, condition, healed }: VitalityInput<Harm>): VitalityResult<Harm> {
  const deficit = Math.max(0, Math.min(1, (100 - condition) / 100));
  const earned = benefits.map((factor) => ({ ...factor, amount: factor.amount * deficit }));
  const damageRate = sum(stressors.map((factor) => factor.amount));
  const benefitRate = sum(earned.map((factor) => factor.amount));
  const net = benefitRate - damageRate;
  return {
    newCondition: Math.max(0, Math.min(100, condition + net + healed)),
    breakdown: { stressors, benefits, earned, damageRate, benefitRate, net, healed },
  };
}

/** What an organism that died in the hour died of: the harm that did the most of its damage, the first of them where two did as much, or its condition alone where nothing did any. */
export function worstHarm<Harm extends string>({ breakdown: { stressors } }: VitalityResult<Harm>): Harm | 'condition' {
  const worst = Math.max(...stressors.map(({ amount }) => amount));
  return worst > 0 ? stressors.find(({ amount }) => amount === worst)!.key : 'condition';
}

/**
 * Share of a tolerance band's benefit earned at `value`: 1 at the band's
 * centre, falling to 0 at either edge, where the matching stressor starts
 * from 0 — a symmetric parabola.
 */
export function bandComfort(value: number, [lo, hi]: readonly [number, number]): number {
  const width = hi - lo;
  return width > 0 ? Math.max(0, (4 * (value - lo) * (hi - value)) / (width * width)) : 0;
}

export function outsideBand(value: number, [lo, hi]: readonly [number, number]): number {
  return Math.max(0, lo - value, value - hi);
}

/** Share of `edge` that `value` falls short of: 0 at or over it, 1 at nothing. */
export function shortfall(value: number, edge: number): number {
  return edge > 0 ? Math.max(0, 1 - value / edge) : 0;
}

/**
 * How many e-folds `value` stands past `edge`, zero at or under it. Toxicity
 * runs on log dose, so doubling a concentration adds the same harm wherever it
 * starts.
 */
export function eFoldsPast(value: number, edge: number): number {
  return value > edge ? Math.log(value / edge) : 0;
}

/**
 * How many e-folds `value` stands under `edge`, zero at or over it, both read
 * `offset` higher so the log stays smooth and finite all the way to zero.
 */
export function eFoldsUnder(value: number, edge: number, offset: number): number {
  return eFoldsPast(edge + offset, Math.max(value, 0) + offset);
}
