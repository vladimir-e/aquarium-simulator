/**
 * A fish's Dynamic Energy Budget in engine units: grams of organics for every
 * energy-like quantity, cm³ for structure, hours for time.
 * The hourly step assumes L ≫ v·τ·ω.
 */

import {
  maxReserveDensity,
  NO_STRESS,
  spend,
  structureOrganics,
  type DebStress,
  type ReserveParams,
  type ReserveState,
} from './reserve.js';

export interface DebParams extends ReserveParams {
  /** g/h·cm² */
  pAm: number;
  /** cm/h */
  v: number;
  kappaX: number;
  kappaP: number;
  kappaR: number;
  /** g/h·cm³ */
  pM: number;
  /** 1/h */
  kJ: number;
  /** g/cm³ */
  EG: number;
  /** g */
  EHb: number;
  /** g */
  EHp: number;
  /** 1/h² */
  ha: number;
  sG: number;
  /** g/cm³: dry grams per wet cm³ of structure, which AmP assumes for reserve too */
  dV: number;
  /** g */
  E0: number;
  /** cm */
  Lb: number;
  delM: number;
}

export interface DebState extends ReserveState {
  /** cm³ */
  structure: number;
  maturity: number;
  broodBuffer: number;
  /** 1/h² */
  wearLoad: number;
  /** 1/h */
  hazard: number;
}

export const structuralLength = (state: DebState): number => Math.cbrt(state.structure);

export const maxStructuralLength = (p: DebParams): number => (p.kappa * p.pAm) / p.pM;

export const size = (state: DebState, p: DebParams): number =>
  (100 * structuralLength(state)) / maxStructuralLength(p);

export const mature = (state: DebState, p: DebParams): boolean => state.maturity >= p.EHp;

export const organics = (state: DebState, p: DebParams): number =>
  state.reserve + state.broodBuffer + structureOrganics(p) * state.structure;

export const wetMass = (state: DebState, p: DebParams): number =>
  state.structure + (state.reserve + state.broodBuffer) / p.dV;

/** An hour's inputs: τ the pace of what it owes and supply of what it takes in; ω in [0, 1]; healing ≥ 0, grams of reserve to spend on repair at full oxygen. */
export interface DebHour {
  fromGut: number;
  reserveYield: number;
  tau: number;
  supply: number;
  omega: number;
  stress?: Readonly<DebStress>;
  healing?: number;
}

export interface DebBurned {
  maintenance: number;
  development: number;
  growth: number;
  starvation: number;
  healing: number;
}

export interface DebFluxes {
  returned: number;
  assimilated: number;
  feces: number;
  /** Digested and not built into reserve: the meal's excess, released as it is assimilated. */
  excreted: number;
  mobilised: number;
  toStructure: number;
  fromStructure: number;
  burned: DebBurned;
  /** Maintenance due over the hour, somatic and maturity: what a shortfall is a share of. */
  owed: number;
  /** Maintenance its own share of the mobilisation could not pay: somatic from κ, maturity from 1 − κ. */
  shortfall: number;
}

export interface DebStep {
  state: DebState;
  fluxes: DebFluxes;
}

export function assimilationCeiling(
  state: DebState,
  p: DebParams,
  { supply, omega, stress = NO_STRESS }: Pick<DebHour, 'supply' | 'omega' | 'stress'>
): number {
  const L = structuralLength(state);
  return p.pAm * stress.assimilation * L * L * supply * omega;
}

/** One hour of the budget: τ paces every rate but the assimilation ceiling, which runs at the supply pace; ω scales
 * everything it takes in, mobilises and burns, and nothing it owes. */
export function stepDeb(state: DebState, p: DebParams, hour: DebHour): DebStep {
  const { fromGut, reserveYield, tau, omega, stress = NO_STRESS, healing = 0 } = hour;
  const { structure: V, reserve: E, maturity: EH, broodBuffer: ER, wearLoad: q, hazard: h } = state;
  const pMStressed = p.pM * stress.maintenance;
  const EGStressed = p.EG * stress.growthCost;
  const gramsPerCm3 = structureOrganics(p);
  const L = structuralLength(state);
  const adult = mature(state, p);

  const intake = Math.min(fromGut, assimilationCeiling(state, p, hour) / p.kappaX);
  const assimilated = reserveYield * intake;
  const feces = p.kappaP * intake;
  const mobilised =
    V > 0
      ? Math.min(
          E,
          (omega * tau * E * (p.v * EGStressed * L * L + pMStressed * V)) / (EGStressed * V + p.kappa * E)
        )
      : 0;

  const upkeep = { soma: pMStressed * V * tau, branch: p.kJ * tau * EH };
  const {
    somaticPaid,
    somaticUnpaid,
    growth: { invested },
    branchPaid: upkept,
    branchUnpaid: maturityDue,
    somaFromBranch,
    rest: reproduction,
    toBuffer,
    buffer,
    somaFromBuffer,
    fromStructure,
  } = spend(
    mobilised,
    p.kappa,
    upkeep,
    { buffer: ER, structure: gramsPerCm3 * V },
    {
      invest: (surplus) => ({ invested: surplus }),
      deposit: (rest) => (adult ? rest : Math.max(0, EH + rest - p.EHp)),
    },
    omega
  );
  const grown = invested / EGStressed;
  const toStructure = gramsPerCm3 * grown;
  const maturityFromBuffer = Math.min(buffer - somaFromBuffer, Math.max(0, omega * upkeep.branch - upkept));
  const healed = Math.min(omega * healing, E + assimilated - mobilised);

  const nextV = V + grown - fromStructure / gramsPerCm3;
  const dilution = nextV > 0 ? V / nextV : 0;
  const drive = V > 0 ? mobilised / (maxReserveDensity(p) * V) : 0;
  const Vm = maxStructuralLength(p) ** 3;
  const accrual = (q * (V / Vm) * p.sG + p.ha * tau * tau) * drive;

  return {
    state: {
      structure: nextV,
      reserve: E + assimilated - mobilised - healed,
      maturity: adult ? EH : Math.min(p.EHp, EH + reproduction) - (maturityDue - maturityFromBuffer),
      broodBuffer: buffer - somaFromBuffer - maturityFromBuffer,
      wearLoad: (q + accrual) * dilution,
      hazard: (h + q) * dilution,
    },
    fluxes: {
      returned: fromGut - intake,
      assimilated,
      feces,
      excreted: intake - assimilated - feces,
      mobilised,
      toStructure,
      fromStructure,
      burned: {
        maintenance: somaticPaid,
        development: upkept + reproduction - toBuffer,
        growth: invested - toStructure,
        starvation: somaFromBranch + somaFromBuffer + maturityFromBuffer + fromStructure,
        healing: healed,
      },
      owed: upkeep.soma + upkeep.branch,
      shortfall: somaticUnpaid + maturityDue,
    },
  };
}

/** Whole eggs its buffer readies, fewer at an oxygen pace ω short of 1. */
export function eggsReady(state: DebState, p: DebParams, stress: Readonly<DebStress> = NO_STRESS, omega = 1): number {
  return Math.floor((omega * p.kappaR * state.broodBuffer) / (p.E0 * stress.eggCost));
}

export interface Spawn {
  state: DebState;
  eggs: number;
  /** Grams of organics the eggs carry. */
  laid: number;
  overhead: number;
}

export function layEggs(state: DebState, p: DebParams, eggs: number, stress: Readonly<DebStress> = NO_STRESS): Spawn {
  const count = Math.max(0, Math.min(Math.floor(eggs), eggsReady(state, p, stress)));
  const laid = count * p.E0;
  const drawn = Math.min(state.broodBuffer, (laid * stress.eggCost) / p.kappaR);
  return { state: { ...state, broodBuffer: state.broodBuffer - drawn }, eggs: count, laid, overhead: drawn - laid };
}

export function drawBroodBuffer(state: DebState, grams: number): { state: DebState; drawn: number } {
  const drawn = Math.min(grams, state.broodBuffer);
  return { state: { ...state, broodBuffer: state.broodBuffer - drawn }, drawn };
}

export function hatchling(p: DebParams): DebState {
  const structure = p.Lb ** 3;
  return {
    structure,
    reserve: maxReserveDensity(p) * structure,
    maturity: p.EHb,
    broodBuffer: 0,
    wearLoad: 0,
    hazard: 0,
  };
}
