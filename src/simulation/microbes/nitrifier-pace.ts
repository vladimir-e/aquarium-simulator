/**
 * How hard a nitrifier works where it sits: the paces the temperature sets, and
 * the shares of them the oxygen, the acid, the nitrous acid and the free NH₃
 * around it leave it.
 */

import { NH3_TO_NO2_MASS_RATIO } from '../base/chemistry.js';
import { monodFactor, thermalPace, type ThermalPace } from '../base/kinetics.js';
import { unionizedAmmoniaFraction } from '../base/acid-base.js';
import { mapNitrifiers, type AmmoniaOxidiser, type Nitrifier } from '../tank/resources/index.js';
import { ACID_SLOPE, NITRIFIER_THERMAL, NITRIFIER_TRAITS, SURVIVAL_OXYGEN_HALF_SATURATION, type NitrifierTraits } from './nitrifiers.js';

/**
 * The paces nitrifiers live at in water this warm: `supply`, what they oxidise
 * and grow at, on their thermal curve, and `tau`, what they die at, on its rise
 * alone. Past the warm edge growth falls away while death climbs, so a colony
 * shrinks; the utilization it rests at rises as the two part.
 */
export const nitrifierPace = (temperature: number): ThermalPace => thermalPace(temperature, NITRIFIER_THERMAL);

/**
 * How fast a nitrifier colony works at this oxygen level, against the
 * saturating water its rates are quoted in.
 *
 * Scales oxidation and growth alike — a colony cannot divide on a reaction it
 * cannot run. What it does to death is `colonyRates`' to say.
 */
export function nitrifierOxygenFactor(kind: Nitrifier, oxygen: number): number {
  return monodFactor(oxygen, NITRIFIER_TRAITS[kind].oxygenHalfSaturation);
}

/**
 * Share of its pace a nitrifier keeps in water this acid — what the acid does to
 * the cells, apart from what it does to their substrate and to the nitrous acid
 * around them. A one-sided limb: no kind loses anything at the alkaline end of
 * what a tank reaches.
 */
export function nitrifierAcidFactor(kind: Nitrifier, ph: number): number {
  return 1 / (1 + Math.pow(10, ACID_SLOPE * (NITRIFIER_TRAITS[kind].acidHalfPh - ph)));
}

/** What slows a colony that has food and air, where it sits. */
export interface Inhibitors {
  /** Free NH₃, ppm. */
  freeAmmonia: number;
  /** HNO₂, ppm. */
  nitrousAcid: number;
  /** The pH the cells answer to; `Infinity` is water no acid reaches. */
  ph: number;
}

export const UNINHIBITED: Inhibitors = { freeAmmonia: 0, nitrousAcid: 0, ph: Infinity };

const kept = (level: number, halving: number): number => 1 / (1 + level / halving);

/**
 * Share of its oxidising a kind keeps in water this acid, on its cells and
 * through the nitrous acid in it: all kinds lose by that, NOB at far less of it.
 * It works non-competitively, lowering the maximum and leaving the
 * half-saturation where it was.
 */
export const besideAcid = (kind: Nitrifier, { nitrousAcid, ph }: Omit<Inhibitors, 'freeAmmonia'>): number =>
  nitrifierAcidFactor(kind, ph) * kept(nitrousAcid, NITRIFIER_TRAITS[kind].nitrousAcidInhibition);

/** Share of its pace a kind keeps beside this much free NH₃, which works non-competitively too, and on NOB alone. */
export function besideAmmonia(kind: Nitrifier, freeAmmonia: number): number {
  const { ammoniaInhibition }: NitrifierTraits = NITRIFIER_TRAITS[kind];
  return ammoniaInhibition === undefined ? 1 : kept(freeAmmonia, ammoniaInhibition);
}

/** Share of its growth a kind keeps beside these, in place of the share of its oxidising: nitrous acid stops cells dividing before it stops them oxidising. */
export function nitrifierGrowthInhibition(
  kind: Nitrifier,
  { freeAmmonia, nitrousAcid, ph }: Inhibitors
): number {
  const { nitrousAcidInhibition, nitrousAcidGrowthInhibition = nitrousAcidInhibition }: NitrifierTraits = NITRIFIER_TRAITS[kind];
  return nitrifierAcidFactor(kind, ph) * kept(nitrousAcid, nitrousAcidGrowthInhibition) * besideAmmonia(kind, freeAmmonia);
}

/** Share of its aerobic pace a colony's upkeep runs at on this oxygen, mg/L; the rest of it dies at the anoxic pace. */
export const survivalOxygenFactor = (oxygen: number): number =>
  monodFactor(oxygen, SURVIVAL_OXYGEN_HALF_SATURATION);

/** mg of NO₂⁻ each kind can carry on itself for each mg of NH₃ it can oxidise. */
export const SECOND_STEP: Readonly<Record<Nitrifier, number>> = mapNitrifiers((kind) => {
  const { nitriteShare = 0 }: NitrifierTraits = NITRIFIER_TRAITS[kind];
  return NH3_TO_NO2_MASS_RATIO * nitriteShare;
});

/**
 * Total ammonia, ppm, at which a kind runs at half rate in water this acid and
 * this warm. They take up the unionized form, so the less of the ammonia stands
 * as NH₃ the more of it has to stand to feed them as well.
 */
export function totalAmmoniaHalfSaturation(kind: AmmoniaOxidiser, ph: number, temperature: number): number {
  return NITRIFIER_TRAITS[kind].halfSaturation / unionizedAmmoniaFraction(ph, temperature);
}
