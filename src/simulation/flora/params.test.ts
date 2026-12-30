import { describe, it, expect } from 'vitest';
import { bloomParams, plantParams, unitParams } from './params.js';
import { plantsDefaults, quotaMaxMeta, quotaMinMeta, type PlantsConfig } from '../config/plants.js';
import { NUTRIENTS, type Nutrient, type VectorMeta } from '../config/nutrients.js';
import { CO2_TO_CH2O_MASS_RATIO } from '../core/chemistry.js';
import { maxReserveDensity, structureOrganics } from '../systems/reserve.js';
import { carbonCapacity, offerCarbon, photosynthateOf, plantFixer } from '../systems/photosynthesis.js';
import { HOURS_PER_DAY } from '../core/clock.js';
import { lightSaturationFactor, monodFactor } from '../core/kinetics.js';
import { CARE_SHEET_PHOTOPERIOD, floraStressors, metabolicRateUnits, saturationIrradiance, TISSUE_PER_RATE_UNIT } from '../systems/flora.js';
import { rateUnits, tissueMass } from '../plants/canopy.js';
import { getCo2HalfSaturation, PLANT_SPECIES_DATA, plantTraits, type PlantSpecies } from '../plants/species.js';
import { ALGAE, ALGAE_KINDS, bloomRateUnits, bloomTissue } from '../algae/index.js';
import { plantRecord } from '../tests/plant.js';
import { freeCarbon } from '../tests/carbon.js';
import { droopFactor, fullDroopFactor, stocked, type FloraParams } from '../systems/flora-budget.js';
import { createSimulation } from '../state.js';

const config = plantsDefaults;
const SPECIES = Object.keys(PLANT_SPECIES_DATA) as PlantSpecies[];

/** A unit's tissue in grams, and the rate units it fixes at and owes its upkeep on. */
const units = [
  ...SPECIES.map((species) => ({
    name: species,
    p: plantParams(species, config),
    grams: tissueMass(species, 60),
    rated: metabolicRateUnits(rateUnits({ species, size: 60 }), plantTraits(species)),
    owing: rateUnits({ species, size: 60 }) * plantTraits(species).upkeepRate,
  })),
  ...ALGAE_KINDS.map((kind) => ({
    name: kind,
    p: bloomParams(kind, config),
    grams: bloomTissue(40, 120, ALGAE[kind]),
    rated: bloomRateUnits(bloomTissue(40, 120, ALGAE[kind]), ALGAE[kind]),
    owing: (bloomTissue(40, 120, ALGAE[kind]) / TISSUE_PER_RATE_UNIT) * ALGAE[kind].upkeepRate,
  })),
];

const PACE = { supply: 1.4 };

const close = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-9 * Math.abs(b);

describe.each(units)('$name', ({ p, grams, rated, owing }) => {
  it('assimilates at saturation the photosynthate its rate units fix', () => {
    const [offered] = offerCarbon([{ capacity: carbonCapacity(rated, 1, PACE, config), co2HalfSaturation: 0, bicarbonateAffinity: 0 }], freeCarbon(1e9), 100);
    expect(close(PACE.supply * p.pAm * grams, photosynthateOf(offered))).toBe(true);
  });

  it('owes in maintenance the base respiration rate on the rate units it owes on', () => {
    const fixed = owing * config.co2PerRateUnit * config.baseRespirationRate;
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
  const slow = plantParams('anubias', config);
  const fast = plantParams('monte_carlo', config);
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

  it('owes a quarter the upkeep at a twenty-fifth of the photosynthesis, as submerged leaves do', () => {
    const upkeep = (species: PlantSpecies): number => Math.log(plantTraits(species).upkeepRate);
    const growth = (species: PlantSpecies): number => Math.log(plantTraits(species).growthRate);
    const slope = (upkeep('monte_carlo') - upkeep('anubias')) / (growth('monte_carlo') - growth('anubias'));
    expect(25 ** slope).toBeCloseTo(4, 10);
  });

  it('fills every kind’s reserve to the plants’ E_m', () => {
    const everyKind = (plantsConfig: PlantsConfig): FloraParams[] => [
      plantParams('anubias', plantsConfig),
      ...ALGAE_KINDS.map((kind) => bloomParams(kind, plantsConfig)),
    ];
    const fills = (plantsConfig: PlantsConfig): boolean =>
      everyKind(plantsConfig).every((p) => close(maxReserveDensity(p), plantsConfig.reserveCapacity));
    expect(fills(config)).toBe(true);
    expect(fills({ ...config, reserveCapacity: 2 * config.reserveCapacity })).toBe(true);
  });
});

describe.each(SPECIES)('%s breaking even', (species) => {
  const p = plantParams(species, config);
  const traits = plantTraits(species);
  /** What a care-sheet day fixes over what the whole day burns. */
  const dayPaid = (par: number, co2: number): number =>
    (CARE_SHEET_PHOTOPERIOD *
      p.pAm *
      lightSaturationFactor(par, saturationIrradiance(traits, config)) *
      monodFactor(co2, getCo2HalfSaturation(species, config))) /
    (HOURS_PER_DAY * p.pM);

  it('pays its upkeep at the low end of its band on the CO₂ a room’s air alone holds, and not at a third of it', () => {
    const ROOM_AIR = 1.2;
    expect(dayPaid(traits.lowLight, ROOM_AIR)).toBeGreaterThan(1);
    expect(dayPaid(traits.lowLight / 3, ROOM_AIR)).toBeLessThan(1);
  });
});

describe('vigour', () => {
  const vigour = 0.1;
  const own = unitParams({ species: 'amazon_sword', vigour }, config);
  const species = plantParams('amazon_sword', config);

  it('lifts a unit’s assimilation ceiling by 1 + vigour, its reserve filling to the same E_m on the same upkeep', () => {
    expect(close(own.pAm, (1 + vigour) * species.pAm)).toBe(true);
    expect(close(maxReserveDensity(own), maxReserveDensity(species))).toBe(true);
    expect(own.pM).toBe(species.pM);
  });

  it('is offered at saturation the photosynthate its own ceiling holds', () => {
    const unit = plantRecord({ id: 'sword', species: 'amazon_sword', size: 60, vigour });
    const [offered] = offerCarbon([{ ...plantFixer(unit, 1e9, PACE, config), co2HalfSaturation: 0, bicarbonateAffinity: 0 }], freeCarbon(1e9), 100);
    expect(close(PACE.supply * own.pAm * unit.budget.structure, photosynthateOf(offered))).toBe(true);
  });
});

describe('quotas', () => {
  it('come off the plants’ config for a plant and off its kind for a bloom', () => {
    const richer = { ...config, quotaMin: { ...config.quotaMin, nitrate: 2 * config.quotaMin.nitrate } };
    expect(close(plantParams('anubias', richer).qMin.nitrate, 2 * plantParams('anubias', config).qMin.nitrate)).toBe(true);
    expect(ALGAE_KINDS.every((kind) => bloomParams(kind, richer).qMin.nitrate === bloomParams(kind, config).qMin.nitrate)).toBe(
      true
    );
  });

  const range = (meta: VectorMeta<Nutrient>[], n: Nutrient): VectorMeta<Nutrient> => meta.find((m) => m.key === n)!;

  it('leave a store room above Q_min at every setting: each floor’s range sits below its ceiling’s', () => {
    expect(NUTRIENTS.every((n) => range(quotaMinMeta, n).max < range(quotaMaxMeta, n).min)).toBe(true);
  });

  it('leave full stores unharmed at the shipped Droop edge, at every corner of their bounds', () => {
    const ends = (meta: VectorMeta<Nutrient>[], n: Nutrient): number[] => [range(meta, n).min, range(meta, n).max];
    const corners = NUTRIENTS.reduce<PlantsConfig[]>(
      (configs, n) =>
        configs.flatMap((c) =>
          ends(quotaMinMeta, n).flatMap((least) =>
            ends(quotaMaxMeta, n).map((most) => ({
              ...c,
              quotaMin: { ...c.quotaMin, [n]: least },
              quotaMax: { ...c.quotaMax, [n]: most },
            }))
          )
        ),
      [config]
    );
    const harm = (p: FloraParams, plantsConfig: PlantsConfig): number =>
      floraStressors({
        traits: plantTraits('amazon_sword'),
        resources: createSimulation({ tankCapacity: 100 }).resources,
        plantsConfig: plantsConfig,
        wellFed: 1,
        droop: droopFactor(stocked(1, p), p),
        fullDroop: fullDroopFactor(p),
        starvation: 0,
        co2HalfSaturation: 0,
      }).find(({ key }) => key === 'nutrients')!.amount;

    expect(corners).toHaveLength(4 ** NUTRIENTS.length);
    expect(corners.every((c) => SPECIES.every((species) => harm(plantParams(species, c), c) === 0))).toBe(true);
    expect(Math.min(...corners.map((c) => fullDroopFactor(plantParams('amazon_sword', c))))).toBeLessThan(config.droopEdge);
  });
});

describe('the soma share', () => {
  it('leaves a plant a share for offshoots and a bloom none: its growth is its reproduction', () => {
    expect(SPECIES.every((species) => plantParams(species, config).kappa < 1)).toBe(true);
    expect(ALGAE_KINDS.every((kind) => bloomParams(kind, config).kappa === 1)).toBe(true);
  });
});
