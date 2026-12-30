/**
 * What every organism with a Dynamic Energy Budget holds: reserve and
 * structure, in grams of organics for the reserve and the organism's own unit
 * for structure, the κ-rule that spends what the reserve mobilises, and the
 * hour a V1-morph's reserve runs through.
 */

import { hourlyDraw, hourlyInflowDraw, meanOfExp, monodFactor } from '../core/kinetics.js';
import { sum } from '../core/sum.js';

export interface ReserveState {
  structure: number;
  reserve: number;
}

export interface ReserveParams {
  pAm: number;
  v: number;
  kappa: number;
  pM: number;
  EG: number;
  kappaG: number;
}

/**
 * DEBtox's multipliers on the budget, one per mode of action: assimilation in
 * [0, 1]; maintenance, growthCost and eggCost ≥ 1. eggCost is the toxicant's
 * cost per egg, so only a brood reads it.
 */
export interface DebStress {
  assimilation: number;
  maintenance: number;
  growthCost: number;
  eggCost: number;
}

export const NO_STRESS: Readonly<DebStress> = { assimilation: 1, maintenance: 1, growthCost: 1, eggCost: 1 };

export const maxReserveDensity = (p: ReserveParams): number => p.pAm / p.v;

export const reserveDensity = (state: ReserveState, p: ReserveParams): number =>
  state.structure > 0 ? state.reserve / (maxReserveDensity(p) * state.structure) : 0;

export const wellFed = (state: ReserveState, p: ReserveParams): number => Math.min(1, reserveDensity(state, p));

/** Grams of organics a unit of structure holds: its cost net of the overhead burned building it. */
export const structureOrganics = (p: ReserveParams): number => p.kappaG * p.EG;

export const totalBurned = <K extends string>({ burned }: { burned: Readonly<Record<K, number>> }): number =>
  sum(Object.values<number>(burned));

/**
 * ω, the share of its pace an organism's metabolism runs at on this oxygen: a
 * Monod on dissolved O2 read against saturated water, so a healthy tank paces
 * it at 1, and without any it burns nothing.
 */
export function oxygenPace(oxygen: number, saturation: number, halfSaturation: number): number {
  const saturated = monodFactor(saturation, halfSaturation);
  return saturated > 0 ? Math.min(1, monodFactor(oxygen, halfSaturation) / saturated) : 0;
}

/** What repair costs an organism and how fast it asks for it, off its own config. */
interface RepairTerms {
  healingCost: number;
  healingRate: number;
}

/** Grams of reserve one point of repair costs: `healingCost` hours of its somatic upkeep at the reference temperature. */
export function repairPrice(state: ReserveState, p: ReserveParams, { healingCost }: Pick<RepairTerms, 'healingCost'>): number {
  return healingCost * p.pM * state.structure;
}

/** Grams of reserve it asks to repair this hour: its deficit closing first order at `healingRate` × `pace`. */
export function repairAsked(
  state: ReserveState,
  p: ReserveParams,
  condition: number,
  pace: number,
  terms: RepairTerms
): number {
  return repairPrice(state, p, terms) * hourlyDraw(terms.healingRate * pace) * Math.max(0, 100 - condition);
}

/** Points of condition the grams its budget burned on repair bought. */
export function pointsHealed(
  burned: number,
  state: ReserveState,
  p: ReserveParams,
  terms: Pick<RepairTerms, 'healingCost'>
): number {
  const price = repairPrice(state, p, terms);
  return price > 0 ? burned / price : 0;
}

/** Share of its upkeep an hour's budget left unpaid. */
export function starvation({ fluxes }: { fluxes: { owed: number; shortfall: number } }): number {
  return fluxes.owed > 0 ? fluxes.shortfall / fluxes.owed : 0;
}

/** Maintenance due over the hour: the soma's, and whatever the branch owes before it covers the soma. */
interface Upkeep {
  soma: number;
  branch: number;
}

/** What each organism makes of its two shares: the reserve its growth invests, and what its buffer keeps. */
interface SpendRules<G extends { invested: number }> {
  invest: (surplus: number) => G;
  deposit: (rest: number, growth: G) => number;
}

interface Spent<G> {
  somaticPaid: number;
  somaticUnpaid: number;
  surplus: number;
  growth: G;
  branchPaid: number;
  branchUnpaid: number;
  somaFromBranch: number;
  rest: number;
  toBuffer: number;
  buffer: number;
  somaFromBuffer: number;
  fromStructure: number;
}

/**
 * The κ-rule over an hour's mobilisation: maintenance out of the κ share
 * first and growth out of what is left; the branch pays its own upkeep, then
 * the soma's shortfall, then its buffer. What maintenance is still owed comes
 * out of the buffer, then out of `structure` grams, as far as `omega`, the
 * share of its upkeep the hour's oxygen burns; the rest goes unpaid.
 */
export function spend<G extends { invested: number }>(
  mobilised: number,
  kappa: number,
  upkeep: Readonly<Upkeep>,
  held: Readonly<{ buffer: number; structure: number }>,
  rules: SpendRules<G>,
  omega: number
): Spent<G> {
  const somaShare = kappa * mobilised;
  const somaticPaid = Math.min(somaShare, upkeep.soma);
  const somaticUnpaid = upkeep.soma - somaticPaid;
  const surplus = somaShare - somaticPaid;
  const growth = rules.invest(surplus);

  const branch = mobilised - somaShare;
  const branchPaid = Math.min(branch, upkeep.branch);
  const branchUnpaid = upkeep.branch - branchPaid;
  const branchLeft = branch - branchPaid;
  const somaFromBranch = Math.min(branchLeft, somaticUnpaid);
  const rest = branchLeft - somaFromBranch;
  const toBuffer = rules.deposit(rest, growth);

  const somaticDue = Math.max(0, omega * upkeep.soma - somaticPaid - somaFromBranch);
  const buffer = held.buffer + toBuffer;
  const somaFromBuffer = Math.min(buffer, somaticDue);
  const fromStructure = Math.min(somaticDue - somaFromBuffer, held.structure);
  return {
    somaticPaid,
    somaticUnpaid,
    surplus,
    growth,
    branchPaid,
    branchUnpaid,
    somaFromBranch,
    rest,
    toBuffer,
    buffer,
    somaFromBuffer,
    fromStructure,
  };
}

/** The most of an empty reserve any slice of an hour turns over. */
export const K_SLICE = 0.5;

/** Share of its reserve a V1-morph mobilises per hour at the density it holds: DEB's p_C / E, at ω. */
const turnover = (state: ReserveState, p: ReserveParams, omega: number): number =>
  state.structure > 0
    ? (omega * state.structure * (p.v * p.EG + p.pM)) / (p.EG * state.structure + p.kappa * state.reserve)
    : 0;

/** Slices of an hour at pace τ: an empty reserve turns over fastest, and none turns over more than K_SLICE of it. */
export const hourSlices = (p: ReserveParams, tau: number): number =>
  Math.max(1, Math.ceil((tau * turnover({ structure: 1, reserve: 0 }, p, 1)) / K_SLICE));

/**
 * What flows through an hour, or a slice of it: grams into the reserve and
 * grams of it asked for repair, both as its supply pace left them; τ, the pace
 * it mobilises and owes at; and ω, the share of that its oxygen lets it burn.
 */
export interface ReserveHour {
  inflow: number;
  healing: number;
  tau: number;
  omega: number;
}

/** A slice spent: the state and fluxes it leaves, and the grams of its release its κ-rule turned back into reserve. */
export interface ReserveSlice<S, F> {
  state: S;
  fluxes: F;
  turnedBack: number;
}

/** What an organism makes of the reserve its hour releases. */
interface ReserveBudget<S extends ReserveState, F> {
  /** 0–1: the share of a full reserve's growth its limits leave it. */
  growthLimit: (state: S) => number;
  slice: (state: S, released: number, hour: Readonly<ReserveHour>) => ReserveSlice<S, F>;
  add: (a: F, b: F) => F;
}

/**
 * A V1-morph's hour, in `hourSlices` slices. Each releases by exponential
 * Euler at its own turnover net of the share its κ-rule turns back, so what
 * comes back passes through again, and never more than a full reserve
 * releases over the structure the slice grows.
 */
export function integrateHour<S extends ReserveState, F>(
  state: S,
  p: ReserveParams,
  hour: Readonly<ReserveHour>,
  budget: ReserveBudget<S, F>
): { state: S; fluxes: F } {
  const slices = hourSlices(p, hour.tau);
  const { omega } = hour;
  const slice = { inflow: hour.inflow / slices, healing: hour.healing / slices, tau: hour.tau / slices, omega };
  const full = maxReserveDensity(p);
  const fullTurnover = turnover({ structure: 1, reserve: full }, p, omega);
  const fullGrowth = Math.max(0, (p.kappa * fullTurnover * full - p.pM) / p.EG);

  const released = (at: S): number => {
    const rate = slice.tau * turnover(at, p, omega);
    const drawn = (net: number): number => at.reserve * hourlyDraw(net) + slice.inflow * hourlyInflowDraw(net);
    const first = drawn(rate);
    const spentShare = first > 0 ? 1 - budget.slice(at, first, slice).turnedBack / first : 1;
    const meanStructure = at.structure * meanOfExp(slice.tau * fullGrowth * budget.growthLimit(at));
    return Math.min(
      spentShare > 0 ? drawn(spentShare * rate) / spentShare : first,
      slice.tau * fullTurnover * full * meanStructure
    );
  };

  let spent = budget.slice(state, released(state), slice);
  for (let i = 1; i < slices; i++) {
    const next = budget.slice(spent.state, released(spent.state), slice);
    spent = { ...next, fluxes: budget.add(spent.fluxes, next.fluxes) };
  }
  return { state: spent.state, fluxes: spent.fluxes };
}
