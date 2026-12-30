import { describe, it, expect } from 'vitest';
import {
  carbonGases,
  offerCarbon,
  photosynthateOf,
  plantFixer,
  type CarbonFixer,
} from './photosynthesis.js';
import { carbonLeft, type CarbonHour } from './gas-exchange.js';
import { boundCarbon, carbonatePh, inorganicCarbon } from '../core/carbonate.js';
import { freeCarbon } from '../tests/carbon.js';
import { plantsDefaults, type PlantsConfig } from '../config/plants.js';
import type { Plant } from '../state.js';
import type { PlantSpecies } from '../plants/species.js';
import { CO2_TO_CH2O_MASS_RATIO, MW_CO2, MW_O2 } from '../core/chemistry.js';
import { lightSaturationFactor, monodFactor, monodUptake } from '../core/kinetics.js';
import { plantTraits } from '../plants/species.js';
import { saturationIrradiance } from './flora.js';
import { rateUnits } from '../plants/canopy.js';
import { plantRecord } from '../tests/plant.js';

const INJECTED_CO2 = 25;
const PLENTIFUL_CO2 = 1e9;

function plant(size: number, species: PlantSpecies = 'amazon_sword'): Plant {
  return plantRecord({ id: `p-${species}-${size}`, species, size });
}

describe('offerCarbon', () => {
  const waterVolume = 100;
  const light = 50;

  function offered(
    plants: readonly Plant[],
    {
      co2 = INJECTED_CO2,
      volume = waterVolume,
      lightPar = light,
      supply = 1,
      plantsConfig = plantsDefaults,
    }: { co2?: number; volume?: number; lightPar?: number; supply?: number; plantsConfig?: PlantsConfig } = {}
  ): number[] {
    return offerCarbon(
      plants.map((p) => plantFixer(p, lightPar, { supply }, plantsConfig)),
      freeCarbon(co2),
      volume
    );
  }
  const total = (mg: number[]): number => mg.reduce((sum, m) => sum + m, 0);

  const metabolic = (p: Plant, size: number): number => rateUnits({ species: p.species, size }) * plantTraits(p.species).growthRate;

  function expectedCapacity(p: Plant, size: number, plantsConfig = plantsDefaults): number {
    return (
      metabolic(p, size) *
      lightSaturationFactor(light, saturationIrradiance(plantTraits(p.species), plantsConfig)) *
      plantsConfig.basePhotosynthesisRate *
      plantsConfig.co2PerRateUnit
    );
  }

  it('offers nothing without light, plants, water or CO₂', () => {
    expect(total(offered([plant(100)], { lightPar: 0 }))).toBe(0);
    expect(offered([])).toEqual([]);
    expect(total(offered([plant(100)], { volume: 0 }))).toBe(0);
    expect(total(offered([plant(100)], { co2: 0 }))).toBe(0);
  });

  it('draws carbon on the Monod curve read at the CO₂ the tick ends on', () => {
    const fern = plant(100, 'java_fern');
    const k = plantsDefaults.lowCo2HalfSaturation;
    for (const co2 of [0.01, 0.5, k, 10, 1e4]) {
      expect(offered([fern], { co2 })[0]).toBeCloseTo(
        monodUptake(co2 * waterVolume, expectedCapacity(fern, 100), k * waterVolume),
        9
      );
    }
  });

  it('draws every fixer on its own curve, each read at the CO₂ the hour leaves', () => {
    const fern = plant(100, 'java_fern');
    const monte = plant(100, 'monte_carlo');
    const [a, b] = [expectedCapacity(fern, 100), expectedCapacity(monte, 100)];
    const pooled = offered([fern, monte], { co2: 2 });
    const left = 2 - total(pooled) / waterVolume;

    expect(pooled[0]).toBeCloseTo(a * monodFactor(left, plantsDefaults.lowCo2HalfSaturation), 9);
    expect(pooled[1]).toBeCloseTo(b * monodFactor(left, plantsDefaults.highCo2HalfSaturation), 9);
    expect(pooled[0] / pooled[1]).toBeGreaterThan(a / b);
  });

  it('never offers all the carbon the water holds, however dense the planting', () => {
    const nano = 40;
    const ferns = [1, 2, 3, 4].map((i) => ({ ...plant(100, 'java_fern'), id: `fern-${i}` }));
    for (const co2 of [0.3, 1.5, 5]) {
      const drawn = total(offered(ferns, { co2, volume: nano }));
      expect(drawn).toBeGreaterThan(0);
      expect(drawn).toBeLessThan(co2 * nano);
    }
  });

  it('leaves CO₂ in the water however far above the air it starts and however fast it escapes', () => {
    const ferns = Array.from({ length: 200 }, (_, i) => ({ ...plant(100, 'java_fern'), id: `fern-${i}` }));
    const fixers = ferns.map((fern) => plantFixer(fern, light, { supply: 1 }, plantsDefaults));
    for (const rate of [0, 1.32, 5]) {
      const hour = freeCarbon(10, { rate, saturation: 0.6 });
      const drawn = total(offerCarbon(fixers, hour, 40)) / 40;
      expect(drawn).toBeGreaterThan(0.5 * carbonLeft(hour));
      expect(carbonLeft({ ...hour, source: -drawn })).toBeGreaterThan(0);
    }
  });

  it('offers the same carbon mass whatever the tank around the plants, the carbon plentiful', () => {
    const plants = [plant(100, 'java_fern')];
    expect(total(offered(plants, { co2: PLENTIFUL_CO2, volume: 40 }))).toBeCloseTo(
      total(offered(plants, { co2: PLENTIFUL_CO2, volume: 400 })),
      6
    );
  });

  it('scales with its supply pace', () => {
    const plants = [plant(100)];
    expect(total(offered(plants, { co2: PLENTIFUL_CO2, supply: 0.5 }))).toBeCloseTo(
      0.5 * total(offered(plants, { co2: PLENTIFUL_CO2 })),
      9
    );
  });

  it('offers more under a brighter fixture until the light saturates, a shade species first', () => {
    const at = (par: number, species: PlantSpecies): number =>
      total(offered([plant(100, species)], { co2: PLENTIFUL_CO2, lightPar: par }));
    expect(at(40, 'amazon_sword')).toBeGreaterThan(at(20, 'amazon_sword'));
    expect(at(1000, 'amazon_sword') / at(500, 'amazon_sword')).toBeCloseTo(1, 3);
    const shade = at(20, 'anubias') / at(1000, 'anubias');
    const sun = at(20, 'monte_carlo') / at(1000, 'monte_carlo');
    expect(shade).toBeGreaterThan(sun);
  });

  it('scales with leaf area at the species’ growth rate while the carbon is plentiful', () => {
    const at = (size: number): number => total(offered([plant(size)], { co2: PLENTIFUL_CO2 }));
    expect(at(80)).toBeCloseTo(2 * at(40), 9);
    const fixer: CarbonFixer = plantFixer(plant(100, 'monte_carlo'), light, { supply: 1 });
    expect(fixer.capacity).toBeCloseTo(expectedCapacity(plant(100, 'monte_carlo'), 100), 12);
  });
});

describe('carbon taken as bicarbonate', () => {
  const LITRES = 100;
  const fixer = (bicarbonateAffinity: number, capacity = 300): CarbonFixer => ({ capacity, co2HalfSaturation: 3, bicarbonateAffinity });
  const water = (dkh: number, level = 1): CarbonHour => ({ rate: 0.3, level, saturation: 1.2, dkh, source: 0 });
  const taken = (affinity: number, hour: CarbonHour, capacity?: number): number =>
    offerCarbon([fixer(affinity, capacity)], hour, LITRES)[0]!;

  it('lets a user out-fix a non-user in hard water poor in CO₂, by next to nothing in soft or in rich', () => {
    const edge = (hour: CarbonHour): number => taken(0.05, hour) / taken(0, hour);
    expect(edge(water(10))).toBeGreaterThan(1.5);
    expect(edge(water(0.1))).toBeLessThan(1.1);
    expect(edge(water(10, 60))).toBeLessThan(1.1);
  });

  it('is the two-substrate curve: a bicarbonate counts as its affinity’s share of a CO₂', () => {
    const hour = water(6);
    const drawn = taken(0.05, hour);
    const { co2, bicarbonate } = inorganicCarbon(carbonLeft({ ...hour, source: -drawn / LITRES }), 6);
    const [free, bound] = [co2 / 3, (0.05 * bicarbonate) / 3];
    expect(drawn / ((300 * (free + bound)) / (1 + free + bound))).toBeCloseTo(1, 9);
  });

  it('draws more than the CO₂ the water holds, out of the bicarbonate, never more carbon than there is, and raises its pH', () => {
    const sealed = { ...water(5), rate: 0 };
    const held = sealed.level + boundCarbon(sealed.level, 5);
    let last = carbonatePh(sealed.level, 5);
    for (const capacity of [100, 1000, 1e5, 1e7]) {
      const drawn = taken(0.05, sealed, capacity) / LITRES;
      const left = carbonLeft({ ...sealed, source: -drawn });
      expect(drawn).toBeLessThan(held);
      expect((drawn + left + boundCarbon(left, 5)) / held).toBeCloseTo(1, 9);
      expect(carbonatePh(left, 5)).toBeGreaterThan(last);
      last = carbonatePh(left, 5);
    }
    expect(taken(0.05, sealed, 1000) / LITRES).toBeGreaterThan(sealed.level);
  });
});

describe('the carbon yield', () => {
  it('fixes a mg of CO₂ into its CH₂O, and fixing or burning a gram of it moves a mole of O₂ per mole of CO₂', () => {
    expect(photosynthateOf(1000)).toBeCloseTo(CO2_TO_CH2O_MASS_RATIO, 12);
    const { co2, oxygen } = carbonGases(photosynthateOf(440));
    expect(co2).toBeCloseTo(440, 9);
    expect(oxygen / MW_O2).toBeCloseTo(co2 / MW_CO2, 12);
  });
});
