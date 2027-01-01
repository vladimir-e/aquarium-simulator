import { describe, it, expect } from 'vitest';
import { bloomParams, plantParams, unitParams, UPKEEP_EXPONENT, BASE_RESPIRATION_RATE, RESERVE_CAPACITY } from './params.js';
import { NUTRIENTS } from '../core/nutrients.js';
import { CO2_TO_CH2O_MASS_RATIO } from '../core/chemistry.js';
import { maxReserveDensity, structureOrganics } from '../systems/reserve.js';
import { carbonCapacity, offerCarbon, photosynthateOf, plantFixer, CO2_PER_RATE_UNIT } from '../systems/photosynthesis.js';
import { HOURS_PER_DAY } from '../core/clock.js';
import { lightSaturationFactor, monodFactor } from '../core/kinetics.js';
import {
  CARE_SHEET_PHOTOPERIOD,
  metabolicRateUnits,
  saturationIrradiance,
  TISSUE_PER_RATE_UNIT,
} from '../systems/flora.js';
import { floraStressors } from '../systems/flora-vitality.js';
import { rateUnits, tissueMass } from '../plants/canopy.js';
import { getCo2HalfSaturation, PLANT_SPECIES_DATA, plantTraits, type PlantSpecies } from '../plants/species.js';
import { ALGAE, ALGAE_KINDS, bloomRateUnits, bloomTissue } from '../algae/index.js';
import { plantRecord } from '../tests/plant.js';
import { freeCarbon } from '../tests/carbon.js';
import { droopFactor, fullDroopFactor, stocked, type FloraParams } from '../systems/flora-budget.js';
import { createSimulation } from '../create-simulation.js';
import { getPh } from '../core/carbonate.js';

const SPECIES = Object.keys(PLANT_SPECIES_DATA) as PlantSpecies[];

/** A unit's tissue in grams, and the rate units it fixes at and owes its upkeep on. */
const units = [
  ...SPECIES.map((species) => ({
    name: species,
    p: plantParams(species),
    grams: tissueMass(species, 60),
    rated: metabolicRateUnits(rateUnits({ species, size: 60 }), plantTraits(species)),
    owing: rateUnits({ species, size: 60 }) * plantTraits(species).growthRate ** UPKEEP_EXPONENT,
  })),
  ...ALGAE_KINDS.map((kind) => ({
    name: kind,
    p: bloomParams(kind),
    grams: bloomTissue(40, 120, ALGAE[kind]),
    rated: bloomRateUnits(bloomTissue(40, 120, ALGAE[kind]), ALGAE[kind]),
    owing: (bloomTissue(40, 120, ALGAE[kind]) / TISSUE_PER_RATE_UNIT) * ALGAE[kind].upkeepRate,
  })),
];

const PACE = { supply: 1.4 };

const close = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-9 * Math.abs(b);

describe.each(units)('$name', ({ p, grams, rated, owing }) => {
  it('assimilates at saturation the photosynthate its rate units fix', () => {
    const [offered] = offerCarbon([{ capacity: carbonCapacity(rated, 1, PACE), co2HalfSaturation: 0, bicarbonateAffinity: 0 }], freeCarbon(1e9), 100);
    expect(close(PACE.supply * p.pAm * grams, photosynthateOf(offered))).toBe(true);
  });

  it('owes in maintenance the base respiration rate on the rate units it owes on', () => {
    const fixed = owing * CO2_PER_RATE_UNIT * BASE_RESPIRATION_RATE;
    expect(close(p.pM * grams, (fixed * CO2_TO_CH2O_MASS_RATIO) / 1000)).toBe(true);
  });

  it('holds a gram of organics in a gram of structure, built at κ_G of what it costs', () => {
    expect(structureOrganics(p)).toBeCloseTo(1, 12);
    expect(p.kappaG).toBeLessThan(1);
  });

  it('has room in every store above its structure’s own content', () => {
    expect(NUTRIENTS.every((n) => p.qMax[n] > p.qMin[n] && p.qMin[n] > 0 && p.storeFillRate[n] > 0)).toBe(true);
  });
});

describe('pace', () => {
  const slow = plantParams('anubias');
  const fast = plantParams('monte_carlo');
  const ratio = PLANT_SPECIES_DATA.monte_carlo.growthRate / PLANT_SPECIES_DATA.anubias.growthRate;
  const paced = ['pAm', 'v'] as const;
  const unpaced: readonly (keyof FloraParams)[] = ['kappa', 'EG', 'kappaG', 'qMin', 'qMax', 'storeFillRate'];

  it('fixes and mobilises faster by its growth rate, and paces nothing else but its upkeep by it', () => {
    expect(paced.every((key) => close(fast[key], ratio * slow[key]))).toBe(true);
    expect(close(maxReserveDensity(fast), maxReserveDensity(slow))).toBe(true);
    expect(unpaced.every((key) => JSON.stringify(fast[key]) === JSON.stringify(slow[key]))).toBe(true);
  });

  it('owes more upkeep the faster it grows, and less of what it fixes', () => {
    expect(fast.pM).toBeGreaterThan(slow.pM);
    expect(fast.pM / fast.pAm).toBeLessThan(slow.pM / slow.pAm);
  });

  it('owes upkeep by its growth rate to the upkeep exponent', () => {
    expect(fast.pM / slow.pM).toBeCloseTo(ratio ** UPKEEP_EXPONENT, 10);
  });

  it('fills every kind’s reserve to the plants’ E_m', () => {
    const everyKind = (): FloraParams[] => [
      plantParams('anubias'),
      ...ALGAE_KINDS.map((kind) => bloomParams(kind)),
    ];
    expect(everyKind().every((p) => close(maxReserveDensity(p), RESERVE_CAPACITY))).toBe(true);
  });
});

describe.each(SPECIES)('%s breaking even', (species) => {
  const p = plantParams(species);
  const traits = plantTraits(species);
  /** What a care-sheet day fixes over what the whole day burns. */
  const dayPaid = (par: number, co2: number): number =>
    (CARE_SHEET_PHOTOPERIOD *
      p.pAm *
      lightSaturationFactor(par, saturationIrradiance(traits)) *
      monodFactor(co2, getCo2HalfSaturation(species))) /
    (HOURS_PER_DAY * p.pM);

  it('pays its upkeep at the low end of its band on the CO₂ a room’s air alone holds, and not at a third of it', () => {
    const ROOM_AIR = 1.2;
    expect(dayPaid(traits.lowLight, ROOM_AIR)).toBeGreaterThan(1);
    expect(dayPaid(traits.lowLight / 3, ROOM_AIR)).toBeLessThan(1);
  });
});

describe('vigour', () => {
  const vigour = 0.1;
  const own = unitParams({ species: 'amazon_sword', vigour });
  const species = plantParams('amazon_sword');

  it('lifts a unit’s assimilation ceiling by 1 + vigour, its reserve filling to the same E_m on the same upkeep', () => {
    expect(close(own.pAm, (1 + vigour) * species.pAm)).toBe(true);
    expect(close(maxReserveDensity(own), maxReserveDensity(species))).toBe(true);
    expect(own.pM).toBe(species.pM);
  });

  it('is offered at saturation the photosynthate its own ceiling holds', () => {
    const unit = plantRecord({ id: 'sword', species: 'amazon_sword', size: 60, vigour });
    const [offered] = offerCarbon([{ ...plantFixer(unit, 1e9, PACE), co2HalfSaturation: 0, bicarbonateAffinity: 0 }], freeCarbon(1e9), 100);
    expect(close(PACE.supply * own.pAm * unit.budget.structure, photosynthateOf(offered))).toBe(true);
  });
});

describe('quotas', () => {
  it.each(SPECIES)('leave %s with full stores unharmed at the Droop edge', (species) => {
    const p = plantParams(species);
    const { resources } = createSimulation({ tankCapacity: 100 });
    const harm = floraStressors({
      traits: plantTraits(species),
      resources,
      ph: getPh(resources),
      wellFed: 1,
      droop: droopFactor(stocked(1, p), p),
      fullDroop: fullDroopFactor(p),
      starvation: 0,
      co2HalfSaturation: 0,
    }).find(({ key }) => key === 'nutrients')!.amount;
    expect(harm).toBe(0);
  });
});

describe('the soma share', () => {
  it('leaves a plant a share for offshoots and a bloom none: its growth is its reproduction', () => {
    expect(SPECIES.every((species) => plantParams(species).kappa < 1)).toBe(true);
    expect(ALGAE_KINDS.every((kind) => bloomParams(kind).kappa === 1)).toBe(true);
  });
});
