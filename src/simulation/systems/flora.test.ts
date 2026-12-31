import { describe, it, expect } from 'vitest';
import {
  CARE_SHEET_PHOTOPERIOD,
  dailyLightEdge,
  floraBenefits,
  floraPace,
  floraRepair,
  floraStressors,
  growthTaper,
  loseFlora,
  metabolicRateUnits,
  saturationIrradiance,
  shedShare,
  type FloraVitalityInput,
} from './flora.js';
import { BAND_EDGE_LOSS, monodFactor, REFERENCE_TEMPERATURE } from '../core/kinetics.js';
import { floraNutrients, floraOrganics, stocked } from './flora-budget.js';
import { plantParams } from '../flora/params.js';
import { addOrganics } from '../core/organics.js';
import { parHoursToDli } from '../equipment/light.js';
import { plantsDefaults } from '../config/plants.js';
import { PLANT_SPECIES_DATA, plantTraits, type PlantSpecies } from '../plants/species.js';
import { ALGAE } from '../algae/traits.js';
import { getKhMass } from '../resources/helpers.js';
import { createSimulation } from '../state.js';

const config = plantsDefaults;
const ROSTER = Object.keys(PLANT_SPECIES_DATA) as PlantSpecies[];

describe('saturationIrradiance', () => {
  it('orders the roster the way the bands do', () => {
    for (const one of ROSTER) {
      for (const other of ROSTER) {
        if (PLANT_SPECIES_DATA[one].tolerableLight[0] < PLANT_SPECIES_DATA[other].tolerableLight[0]) {
          expect(saturationIrradiance(plantTraits(one), config)).toBeLessThan(saturationIrradiance(plantTraits(other), config));
        }
      }
    }
  });

  it('is the tuned multiple of the low end of the band, for a bloom as for a plant', () => {
    const at = (saturationIrradianceFactor: number): number =>
      saturationIrradiance(plantTraits('java_fern'), { ...config, saturationIrradianceFactor });
    expect(at(3)).toBeCloseTo(2 * at(1.5), 10);
    for (const traits of Object.values(ALGAE)) {
      expect(saturationIrradiance(traits, config)).toBe(config.saturationIrradianceFactor * traits.lowLight);
    }
  });
});

describe('dailyLightEdge', () => {
  it('holds the low end of the band for a care-sheet day', () => {
    for (const traits of Object.values(ALGAE)) {
      expect(dailyLightEdge(traits)).toBe(parHoursToDli(traits.lowLight, CARE_SHEET_PHOTOPERIOD));
    }
    expect(dailyLightEdge(plantTraits('monte_carlo'))).toBeGreaterThan(dailyLightEdge(plantTraits('anubias')));
  });
});

describe('floraPace', () => {
  const everyFlora = [...ROSTER.map(plantTraits), ...Object.values(ALGAE)];

  it('owes at one pace for every flora, 1 at the reference temperature and rising without end', () => {
    for (const traits of everyFlora) {
      expect(floraPace(traits, REFERENCE_TEMPERATURE).tau).toBe(1);
      expect(floraPace(traits, 40).tau).toBeGreaterThan(floraPace(traits, 30).tau);
      expect(floraPace(traits, 33).tau).toBe(floraPace(everyFlora[0], 33).tau);
    }
  });

  it('takes in never faster than it owes, a tenth less at either edge of its band and falling away past it', () => {
    for (const traits of everyFlora) {
      const share = (temperature: number): number => {
        const { supply, tau } = floraPace(traits, temperature);
        return supply / tau;
      };
      const [low, high] = traits.tolerableTemp;
      expect(share(low)).toBeCloseTo(1 - BAND_EDGE_LOSS, 6);
      expect(share(high)).toBeCloseTo(1 - BAND_EDGE_LOSS, 6);
      expect(share((low + high) / 2)).toBeGreaterThan(1 - BAND_EDGE_LOSS);
      expect(share((low + high) / 2)).toBeLessThan(1);
      expect(share(low - 5)).toBeLessThan(share(low - 2));
      expect(share(high + 5)).toBeLessThan(share(high + 2));
      expect(floraPace(traits, high + 5).supply).toBeLessThan(floraPace(traits, high).supply);
    }
  });
});

describe('growthTaper', () => {
  it('is whole when empty, closed when full or past it, and linear in between', () => {
    expect(growthTaper(0)).toBe(1);
    expect(growthTaper(100)).toBe(0);
    expect(growthTaper(130)).toBe(0);
    expect(growthTaper(25)).toBe(0.75);
    expect(growthTaper(75)).toBe(0.25);
  });
});

describe('metabolicRateUnits', () => {
  it('runs the rate units its tissue is at its growth rate, a plant’s as a bloom’s', () => {
    for (const traits of [...ROSTER.map(plantTraits), ...Object.values(ALGAE)]) {
      expect(metabolicRateUnits(3, traits)).toBe(3 * traits.growthRate);
      expect(metabolicRateUnits(3, { ...traits, growthRate: 2 * traits.growthRate })).toBe(2 * metabolicRateUnits(3, traits));
    }
  });
});

describe('shedShare', () => {
  it('is nothing at full condition and maxSheddingRate at 0', () => {
    expect(shedShare(100, config)).toBe(0);
    expect(shedShare(0, config)).toBe(config.maxSheddingRate);
  });

  it('follows the cube of the condition deficit', () => {
    expect(shedShare(50, config)).toBeCloseTo(shedShare(0, config) / 8, 12);
    expect(shedShare(90, config)).toBeCloseTo(shedShare(0, config) / 1000, 12);
  });

  it('leaves a flora merely short of food losing a thousandth of what a melting one does', () => {
    expect(shedShare(80, config) / shedShare(0, config)).toBeLessThan(0.01);
  });

  it('is smooth in condition: no step anywhere, and flat as it leaves 100', () => {
    const top = config.maxSheddingRate;
    let previous = shedShare(100, config);
    for (let condition = 99.9; condition > 0; condition -= 0.1) {
      const now = shedShare(condition, config);
      expect(now).toBeGreaterThan(previous);
      expect(now - previous).toBeLessThan(top * 0.0031);
      previous = now;
    }
    expect(shedShare(99.9, config) / top).toBeLessThan(1e-5);
  });
});

describe('loseFlora', () => {
  const p = plantParams('java_fern', config);
  const budget = stocked(2, p);

  it('sheds nothing at full condition and its shedShare of the structure below it', () => {
    expect(loseFlora(budget, p, 100, config).shed.grams).toBe(0);
    const loss = loseFlora(budget, p, 50, config);
    expect(loss.survivor!.structure).toBeCloseTo(2 * (1 - shedShare(50, config)), 15);
  });

  it('sinks whole cells: their share of every pool, stores with it', () => {
    const { survivor, settled, shed } = loseFlora(budget, p, 100, config, 0.25);
    expect(shed.grams).toBe(0);
    expect(settled.grams).toBeCloseTo(0.25 * floraOrganics(budget), 12);
    expect(settled.nutrients.nitrate).toBeCloseTo(0.25 * floraNutrients(budget, p).nitrate, 12);
    expect(survivor!.stores.nitrate).toBeCloseTo(0.75 * budget.stores.nitrate, 12);
  });

  it('kills at condition 0, leaving every gram and every store as waste', () => {
    const loss = loseFlora(budget, p, 0, config);
    const lost = addOrganics(loss.shed, loss.died);
    expect(loss.survivor).toBeNull();
    expect(lost.grams).toBeCloseTo(budget.structure + budget.reserve + budget.offshootBuffer, 12);
    for (const n of ['nitrate', 'phosphate', 'potassium', 'iron'] as const) {
      expect(lost.nutrients[n]).toBeCloseTo(p.qMin[n] * budget.structure + budget.stores[n], 9);
    }
  });
});

describe('the channels a plant and a bloom share', () => {
  const resources = { ...createSimulation({ tankCapacity: 100 }).resources, temperature: 25, co2: 4 };
  const input = (overrides: Partial<FloraVitalityInput> = {}): FloraVitalityInput => ({
    traits: plantTraits('amazon_sword'),
    resources,
    plantsConfig: config,
    wellFed: 1,
    droop: 1,
    fullDroop: 1,
    starvation: 0,
    co2HalfSaturation: 3,
    ...overrides,
  });
  const amount = (factors: { key: string; amount: number }[], key: string): number =>
    factors.find((f) => f.key === key)!.amount;

  it('charges starvation in proportion to the share of upkeep unpaid', () => {
    expect(amount(floraStressors(input()), 'starvation')).toBe(0);
    expect(amount(floraStressors(input({ starvation: 0.4 })), 'starvation')).toBeCloseTo(0.4 * config.starvationSeverity, 15);
  });

  it('charges nutrient deficiency on the Droop limit under its edge’s share of full stores’, linear to full at an empty store', () => {
    const full = 0.8;
    const edge = config.droopEdge * full;
    const charged = (droop: number): number => amount(floraStressors(input({ droop, fullDroop: full })), 'nutrients');
    expect(charged(full)).toBe(0);
    expect(charged(edge)).toBe(0);
    expect(charged(edge / 2)).toBeCloseTo(config.nutrientDeficiencySeverity / 2, 15);
    expect(charged(0)).toBeCloseTo(config.nutrientDeficiencySeverity, 15);
  });

  it('earns on reserve density and the share of its full stores’ Droop limit, and CO₂ on the feeder’s own half-saturation', () => {
    const acid = { ...resources, kh: -1e15 };
    const earned = (overrides: Partial<FloraVitalityInput>): number =>
      amount(floraBenefits(input({ resources: acid, ...overrides })), 'co2');
    expect(earned({})).toBeCloseTo(config.co2BenefitPeak * monodFactor(4, 3), 12);
    expect(earned({ wellFed: 0.5, droop: 0.6 })).toBeCloseTo(earned({}) * 0.5 * 0.6, 12);
    for (const full of [0.57, 0.73]) {
      expect(earned({ droop: full, fullDroop: full })).toBeCloseTo(earned({}), 12);
      expect(earned({ droop: full / 2, fullDroop: full })).toBeCloseTo(earned({}) / 2, 12);
    }
    expect(earned({ co2HalfSaturation: 0.3 })).toBeCloseTo((earned({}) * monodFactor(4, 0.3)) / monodFactor(4, 3), 12);
    expect(earned({ wellFed: 0 })).toBe(0);
  });

  it('earns on bicarbonate at the feeder’s affinity for it, and a feeder without one on free CO₂ alone', () => {
    const earned = (bicarbonateAffinity: number, dkh: number): number =>
      amount(
        floraBenefits(
          input({ traits: { ...plantTraits('amazon_sword'), bicarbonateAffinity }, resources: { ...resources, kh: getKhMass(dkh, resources.water) } })
        ),
        'co2'
      );
    expect(earned(0, 10)).toBeCloseTo(earned(0, 0), 12);
    expect(earned(0.05, 10)).toBeGreaterThan(earned(0.05, 2));
    expect(earned(0.05, 2)).toBeGreaterThan(earned(0, 2));
  });
});

describe('floraRepair', () => {
  it('paces a flora’s repair by its own growth rate, keeping the price', () => {
    const slow = floraRepair(plantTraits('anubias'), plantsDefaults);
    const quick = floraRepair(plantTraits('monte_carlo'), plantsDefaults);
    expect(slow.healingRate).toBeCloseTo(plantsDefaults.healingRate * PLANT_SPECIES_DATA.anubias.growthRate, 12);
    expect(quick.healingRate / slow.healingRate).toBeCloseTo(
      PLANT_SPECIES_DATA.monte_carlo.growthRate / PLANT_SPECIES_DATA.anubias.growthRate,
      12
    );
    expect(slow.healingCost).toBe(plantsDefaults.healingCost);
  });

  it('mends a bloom faster than any plant on the roster', () => {
    const fastest = Math.max(...Object.values(PLANT_SPECIES_DATA).map((species) => species.growthRate));
    expect(floraRepair(ALGAE.film, plantsDefaults).healingRate).toBeGreaterThan(
      floraRepair({ growthRate: fastest }, plantsDefaults).healingRate
    );
  });
});
