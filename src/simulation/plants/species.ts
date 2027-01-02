import { floraThermal } from '../flora/thermal.js';
import type { FloraTraits } from '../systems/flora.js';

/** Dissolved CO2 (mg/L) at which a species of each need photosynthesises at half rate. */
// Submerged plants that take only free CO2 half-saturate at roughly 2–9
// mg/L. A low-need epiphyte runs at 44 % of its rate on the 1.2 mg/L a
// room's air alone holds and a carpet at 19 %; at an injected 25 mg/L the two
// read 94 % and 83 %. Each is set by hand, the epiphyte's a
// little under that range and the other two inside it. What moves with
// the carpet's is how far it gets without CO2: from 2 to 12 mg/L a carpet
// under injection closes inside growers' 4–8 weeks whichever it is, and one
// on a room's air alone covers from two thirds of its floor down to a quarter
// in ten months.
const CO2_HALF_SATURATION: Record<Co2Requirement, number> = { low: 1.5, medium: 3, high: 5 };

/**
 * Plant species types.
 * Each species has different light/CO2 requirements and growth rates.
 */
export type PlantSpecies =
  | 'java_fern'
  | 'anubias'
  | 'amazon_sword'
  | 'dwarf_hairgrass'
  | 'monte_carlo';

/**
 * How a species builds one unit — a carpet patch, a rosette specimen, a rhizome
 * clump. A plant's size is how full that unit is, so the form fixes what size
 * 100 means: how tall it stands, how much floor it claims and how much leaf it
 * carries over it. It also says where the plant feeds, and at what size its
 * offshoot buffer buys a unit, though every form buys it the same way.
 */
export type GrowthForm = 'carpet' | 'rosette' | 'attached';

export interface GrowthFormData {
  heightCm: number;
  /** Height runs as size^heightExponent: 0 grows across, ⅓ grows isometrically. */
  heightExponent: number;
  footprintCm2: number;
  leafAreaIndex: number;
  /** Share of its nutrients the plant draws through its roots from the bed; the rest comes from the water. */
  rootShare: number;
  /** % of one full unit an offshoot is born at. */
  offshootSize: number;
  offshootVerb: string;
}

/**
 * One full unit of each form. Heights are the care-sheet ones — monte carlo
 * 2–5 cm, amazon sword 30–50, java fern and anubias 15–30. A carpet cup covers
 * about 10 × 10 cm, a sword is given 30 cm across, and an epiphyte clump takes
 * a hand's width of rock. Leaf area index is leaf over footprint: herb mats run
 * 2–4, a sword is some 25 leaves of 55 cm² over its 700, a fern clump a dozen
 * fronds of 40 cm² over its 200. A sword draws most of its food through its
 * roots; a carpet roots a dense mat into the bed but lies spread under the
 * water, so it takes half from each; an epiphyte on wood has no roots in the bed.
 * An offshoot is a unit that stands on its own: a sword's runner plantlet
 * carries a few leaves of a grown unit's two dozen, about a tenth of it; a
 * rhizome branch is cut loose on three or four of a clump's dozen-odd fronds,
 * a quarter of it; and a carpet's runner roots a tuft at a node, a twentieth
 * of a patch. The sizes are Tune's.
 */
export const GROWTH_FORMS: Record<GrowthForm, GrowthFormData> = {
  carpet: { heightCm: 5, heightExponent: 0, footprintCm2: 100, leafAreaIndex: 2.5, rootShare: 0.5, offshootSize: 5, offshootVerb: 'sent a runner' },
  rosette: { heightCm: 40, heightExponent: 1 / 3, footprintCm2: 700, leafAreaIndex: 2.0, rootShare: 0.7, offshootSize: 10, offshootVerb: 'threw a plantlet' },
  attached: { heightCm: 20, heightExponent: 1 / 3, footprintCm2: 200, leafAreaIndex: 2.5, rootShare: 0, offshootSize: 25, offshootVerb: 'branched at the rhizome' },
};

/**
 * How rich the water has to be for a plant to feed at its full pace: scales its
 * half-saturation, per nutrient. What its tissue needs is the same in every tier.
 */
export type NutrientDemand = 'low' | 'medium' | 'high';

export type Co2Requirement = 'low' | 'medium' | 'high';

/**
 * Plant species characteristics.
 */
export interface PlantSpeciesData {
  /** Display name */
  name: string;
  /** Carbon need: picks the half-saturation its photosynthesis runs on */
  co2Requirement: Co2Requirement;
  /**
   * What a bicarbonate is worth to its photosynthesis beside a free CO₂, mole
   * for mole; 0 takes free CO₂ alone, as ferns, aroids and most carpets do.
   * Elodea and vallisneria, strong users, run about 0.05–0.1, and a weak one
   * about 0.01. Set by hand.
   */
  bicarbonateAffinity: number;
  /** Relative growth rate: the pace its leaf fixes carbon at, and through `UPKEEP_EXPONENT` what it owes. */
  growthRate: number;
  nutrientDemand: NutrientDemand;
  /** How one unit of the species is built — see {@link GROWTH_FORMS}. */
  growthForm: GrowthForm;
  /**
   * Hardiness 0–1. Scales most stressors by `1 − hardiness` and carries the
   * nitrate edge out — higher = species tolerates poor conditions better.
   * Anubias / Java Fern sit around 0.7 (forgiving), high-tech carpet species
   * at 0.3 (fussy).
   */
  hardiness: number;
  /**
   * Tolerable PAR range (µmol/m²/s) on the plant's own leaves, as care sheets
   * quote it for the flora law's care-sheet day. The low end held
   * that long is the day the species is rated to live on (see
   * {@link plantTraits}); past the high end the light-excessive stressor
   * burns the top of its crown while the lamps are on. The hobby's published
   * tiers are low 15-30, medium 30-50, high 50-80+.
   */
  tolerableLight: [number, number];
  /** Tolerable temperature range in °C: past it what the plant takes in falls away from what it owes. */
  tolerableTemp: [number, number];
  /** Tolerable pH range — outside is stress. Set by hand; soft-water carpets stop short of the rest. */
  tolerablePH: [number, number];
  /** Tolerable general hardness in dGH — outside is stress. */
  tolerableGH: [number, number];
}

/**
 * Species catalog with characteristics for each plant type.
 */
export const PLANT_SPECIES_DATA: Record<PlantSpecies, PlantSpeciesData> = {
  java_fern: {
    name: 'Java Fern',
    growthForm: 'attached',
    co2Requirement: 'low',
    bicarbonateAffinity: 0,
    growthRate: 0.5,
    nutrientDemand: 'low', // Can survive on fish waste alone
    hardiness: 0.7, // Forgiving — survives most beginner setups
    // Alive at 10 PAR — below anything the hobby calls low light — and
    // bleaches past 90, which takes the brightest fixture in the catalog.
    tolerableLight: [10, 90],
    tolerableTemp: [18, 30],
    tolerablePH: [5.0, 8.5],
    tolerableGH: [1, 20],
  },
  anubias: {
    name: 'Anubias',
    growthForm: 'attached',
    co2Requirement: 'low',
    bicarbonateAffinity: 0,
    growthRate: 0.3,
    nutrientDemand: 'low', // Can survive on fish waste alone
    hardiness: 0.75, // Hardiest of the bunch — bombproof
    // Deepest-shade tolerance of the five — 8 PAR is the understory of a
    // stocked scape. Its thick slow leaves scorch past 70.
    tolerableLight: [8, 70],
    tolerableTemp: [18, 30],
    tolerablePH: [5.0, 8.5],
    tolerableGH: [1, 20],
  },
  amazon_sword: {
    name: 'Amazon Sword',
    growthForm: 'rosette',
    co2Requirement: 'medium',
    bicarbonateAffinity: 0.01,
    growthRate: 1.0,
    nutrientDemand: 'medium', // Benefits from dosing
    hardiness: 0.5,
    // Medium-light plant, and a big one: it holds on at 20 PAR but only
    // fills out toward the middle of the band, and 120 is past anything
    // a sword is asked to take.
    tolerableLight: [20, 120],
    tolerableTemp: [20, 30],
    tolerablePH: [5.5, 8.5],
    tolerableGH: [2, 20],
  },
  dwarf_hairgrass: {
    name: 'Dwarf Hairgrass',
    growthForm: 'carpet',
    co2Requirement: 'high',
    bicarbonateAffinity: 0,
    growthRate: 1.5,
    nutrientDemand: 'high', // Requires regular dosing
    hardiness: 0.3, // Fussy — needs everything dialled in
    // High-light carpet — it wants 25 PAR on its leaves, and tolerates the
    // 200 PAR a high-tech scape runs.
    tolerableLight: [25, 200],
    tolerableTemp: [15, 28],
    tolerablePH: [5.0, 8.0],
    tolerableGH: [1, 18],
  },
  monte_carlo: {
    name: 'Monte Carlo',
    growthForm: 'carpet',
    co2Requirement: 'high',
    bicarbonateAffinity: 0,
    growthRate: 1.8,
    nutrientDemand: 'high', // Requires regular dosing
    hardiness: 0.3, // Fussy — same band as hairgrass
    // Hungrier for light than hairgrass — 30 PAR on its leaves is the usual
    // advice for a carpet that actually carpets.
    tolerableLight: [30, 200],
    tolerableTemp: [20, 26],
    tolerablePH: [5.0, 8.0],
    tolerableGH: [1, 15],
  },
};

export function growthFormOf(species: PlantSpecies): GrowthFormData {
  return GROWTH_FORMS[PLANT_SPECIES_DATA[species].growthForm];
}

function readTraits(species: PlantSpecies): FloraTraits {
  const { growthRate, tolerableLight, tolerableTemp, tolerablePH, bicarbonateAffinity } = PLANT_SPECIES_DATA[species];
  return {
    growthRate,
    lowLight: tolerableLight[0],
    tolerableTemp,
    thermal: floraThermal(tolerableTemp),
    tolerablePH,
    bicarbonateAffinity,
  };
}

const traits: Partial<Record<PlantSpecies, FloraTraits>> = {};

/**
 * A species in the terms the flora law reads. The low end of its PAR band,
 * held over a care-sheet day, is the day it is rated to live on, and at
 * `SATURATION_IRRADIANCE_FACTOR ×` it the `Ik` it saturates at: anubias 16, java
 * fern 20, amazon sword 40, dwarf hairgrass 50, monte carlo 60. That is inside
 * the published macrophyte range — shade species saturate at 10–30 µmol/m²/s,
 * sun species at 50–150 — and at the shipped factor a plant at its lower bound
 * runs at 46 % of its rate.
 */
export const plantTraits = (species: PlantSpecies): Readonly<FloraTraits> => (traits[species] ??= readTraits(species));

export function getCo2HalfSaturation(species: PlantSpecies): number {
  return CO2_HALF_SATURATION[PLANT_SPECIES_DATA[species].co2Requirement];
}
