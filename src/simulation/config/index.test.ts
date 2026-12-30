import { describe, it, expect } from 'vitest';
import {
  DEFAULT_CONFIG,
  cloneConfig,
  configRange,
  tunableAt,
  withTunable,
  isModified,
  isSectionModified,
  isConfigModified,
  countModified,
  decompositionDefaults,
  nitrogenCycleDefaults,
  gasExchangeDefaults,
  temperatureDefaults,
  evaporationDefaults,
  algaeDefaults,
  opticsDefaults,
  waterChemistryDefaults,
  plantsDefaults,
  nutrientsDefaults,
  livestockDefaults,
} from './index.js';
import { leaves } from '../tests/leaves.js';

describe('DEFAULT_CONFIG', () => {
  it('uses the correct defaults for each system', () => {
    expect(DEFAULT_CONFIG.decomposition).toEqual(decompositionDefaults);
    expect(DEFAULT_CONFIG.nitrogenCycle).toEqual(nitrogenCycleDefaults);
    expect(DEFAULT_CONFIG.gasExchange).toEqual(gasExchangeDefaults);
    expect(DEFAULT_CONFIG.temperature).toEqual(temperatureDefaults);
    expect(DEFAULT_CONFIG.evaporation).toEqual(evaporationDefaults);
    expect(DEFAULT_CONFIG.algae).toEqual(algaeDefaults);
    expect(DEFAULT_CONFIG.optics).toEqual(opticsDefaults);
    expect(DEFAULT_CONFIG.waterChemistry).toEqual(waterChemistryDefaults);
    expect(DEFAULT_CONFIG.plants).toEqual(plantsDefaults);
    expect(DEFAULT_CONFIG.nutrients).toEqual(nutrientsDefaults);
    expect(DEFAULT_CONFIG.livestock).toEqual(livestockDefaults);
  });
});

describe('cloneConfig', () => {
  it('creates a deep copy', () => {
    const clone = cloneConfig(DEFAULT_CONFIG);
    expect(clone).toEqual(DEFAULT_CONFIG);
    expect(clone).not.toBe(DEFAULT_CONFIG);
    expect(clone.decomposition).not.toBe(DEFAULT_CONFIG.decomposition);
  });

  it('changes to clone do not affect original', () => {
    const clone = cloneConfig(DEFAULT_CONFIG);
    clone.decomposition.oxygenHalfSaturation = 999;
    expect(DEFAULT_CONFIG.decomposition.oxygenHalfSaturation).not.toBe(999);
  });
});

describe('isModified', () => {
  it('returns false for default values', () => {
    expect(isModified(DEFAULT_CONFIG, 'decomposition', 'oxygenHalfSaturation')).toBe(false);
    expect(isModified(DEFAULT_CONFIG, 'temperature', 'coolingCoefficient')).toBe(false);
  });

  it('returns true for modified values', () => {
    const modified = cloneConfig(DEFAULT_CONFIG);
    modified.decomposition.oxygenHalfSaturation = 3.0;
    expect(isModified(modified, 'decomposition', 'oxygenHalfSaturation')).toBe(true);
  });

  it('returns false for other values when one is modified', () => {
    const modified = cloneConfig(DEFAULT_CONFIG);
    modified.decomposition.oxygenHalfSaturation = 3.0;
    expect(isModified(modified, 'decomposition', 'anaerobicShare')).toBe(false);
  });
});

describe('isSectionModified', () => {
  it('returns false for default section', () => {
    expect(isSectionModified(DEFAULT_CONFIG, 'decomposition')).toBe(false);
    expect(isSectionModified(DEFAULT_CONFIG, 'waterChemistry')).toBe(false);
  });

  it('returns true when any value in section is modified', () => {
    const modified = cloneConfig(DEFAULT_CONFIG);
    modified.decomposition.oxygenHalfSaturation = 3.0;
    expect(isSectionModified(modified, 'decomposition')).toBe(true);
  });

  it('returns false for other sections when one is modified', () => {
    const modified = cloneConfig(DEFAULT_CONFIG);
    modified.decomposition.oxygenHalfSaturation = 3.0;
    expect(isSectionModified(modified, 'temperature')).toBe(false);
  });
});

describe('countModified', () => {
  it('counts nothing on an untouched config', () => {
    expect(countModified(DEFAULT_CONFIG)).toBe(0);
  });

  it('counts each touched value once, across sections', () => {
    const modified = cloneConfig(DEFAULT_CONFIG);
    modified.decomposition.oxygenHalfSaturation = 3.0;
    modified.waterChemistry.calciteDissolutionRate = DEFAULT_CONFIG.waterChemistry.calciteDissolutionRate + 1;
    expect(countModified(modified)).toBe(2);
  });

  it('reaches the leaves of a nested value', () => {
    const modified = cloneConfig(DEFAULT_CONFIG);
    modified.nutrients.fertilizerFormula.nitrate += 1;
    modified.nutrients.fertilizerFormula.phosphate += 1;
    expect(countModified(modified)).toBe(2);
  });
});

describe('isConfigModified', () => {
  it('returns false for default config', () => {
    expect(isConfigModified(DEFAULT_CONFIG)).toBe(false);
  });

  it('returns true when any value is modified', () => {
    const modified = cloneConfig(DEFAULT_CONFIG);
    modified.decomposition.oxygenHalfSaturation = 3.0;
    expect(isConfigModified(modified)).toBe(true);
  });
});

describe('configRange', () => {
  const tunables = leaves<number>(DEFAULT_CONFIG);
  const paths = tunables.map(([path]) => path);

  it('answers nothing for a path the config does not have', () => {
    expect(configRange('optics.attenuation')).toBeUndefined();
    expect(configRange('optiks.waterAttenuationPerCm')).toBeUndefined();
    expect(configRange('__proto__.pwned')).toBeUndefined();
  });

  it('brackets the shipped default of every tunable it bounds', () => {
    const excluded = tunables.filter(([path, value]) => {
      const range = configRange(path);
      return range !== undefined && (value < range.min || value > range.max);
    });
    expect(excluded).toEqual([]);
  });

  it('bounds every tunable outside the nitrogen cycle', () => {
    const unbounded = paths.filter(
      (path) => !path.startsWith('nitrogenCycle.') && configRange(path) === undefined
    );
    expect(unbounded).toEqual([]);
  });

  it('bounds the nitrogen cycle’s half-saturation, inhibition, acid, throughput, biomass, detachment and delivery constants and nothing else', () => {
    const bounded = paths.filter(
      (path) => path.startsWith('nitrogenCycle.') && configRange(path) !== undefined
    );
    expect(bounded).toEqual([
      'nitrogenCycle.detachmentRate',
      'nitrogenCycle.survivalOxygenHalfSaturation',
      'nitrogenCycle.bacteriaOxygenDemand',
      'nitrogenCycle.stillFilm',
      'nitrogenCycle.briskFilm',
      'nitrogenCycle.briskTurnover',
      'nitrogenCycle.porewaterExchange',
      'nitrogenCycle.acidSlope',
      'nitrogenCycle.nitrosomonas.halfSaturation',
      'nitrogenCycle.nitrosomonas.throughput',
      'nitrogenCycle.nitrosomonas.oxygenHalfSaturation',
      'nitrogenCycle.nitrosomonas.acidHalfPh',
      'nitrogenCycle.nitrosomonas.nitrousAcidInhibition',
      'nitrogenCycle.nitrosomonas.nitrousAcidGrowthInhibition',
      'nitrogenCycle.comammox.halfSaturation',
      'nitrogenCycle.comammox.throughput',
      'nitrogenCycle.comammox.oxygenHalfSaturation',
      'nitrogenCycle.comammox.acidHalfPh',
      'nitrogenCycle.comammox.nitrousAcidInhibition',
      'nitrogenCycle.comammox.nitrousAcidGrowthInhibition',
      'nitrogenCycle.comammox.nitriteHalfSaturation',
      'nitrogenCycle.comammox.nitriteShare',
      'nitrogenCycle.nob.halfSaturation',
      'nitrogenCycle.nob.throughput',
      'nitrogenCycle.nob.oxygenHalfSaturation',
      'nitrogenCycle.nob.acidHalfPh',
      'nitrogenCycle.nob.nitrousAcidInhibition',
      'nitrogenCycle.nob.ammoniaInhibition',
    ]);
  });
});

describe('tunableAt', () => {
  it('reads the leaf a dotted path names', () => {
    expect(tunableAt(DEFAULT_CONFIG, 'waterChemistry.calciteDissolutionRate')).toBe(
      DEFAULT_CONFIG.waterChemistry.calciteDissolutionRate
    );
  });

  it('names nothing numeric, and says so', () => {
    expect(tunableAt(DEFAULT_CONFIG, 'waterChemistry')).toBeUndefined();
    expect(tunableAt(DEFAULT_CONFIG, 'waterChemistry.nothing')).toBeUndefined();
    expect(tunableAt(DEFAULT_CONFIG, 'nothing.at.all')).toBeUndefined();
    expect(tunableAt(DEFAULT_CONFIG, 'toString')).toBeUndefined();
    expect(tunableAt(DEFAULT_CONFIG, 'constructor.name')).toBeUndefined();
  });
});

describe('withTunable', () => {
  it('sets the leaf and leaves the config it was given alone', () => {
    const was = DEFAULT_CONFIG.waterChemistry.calciteDissolutionRate;
    const next = withTunable(DEFAULT_CONFIG, 'waterChemistry.calciteDissolutionRate', 6.4);

    expect(tunableAt(next, 'waterChemistry.calciteDissolutionRate')).toBe(6.4);
    expect(DEFAULT_CONFIG.waterChemistry.calciteDissolutionRate).toBe(was);
    expect(next.temperature).toEqual(DEFAULT_CONFIG.temperature);
  });

  it('throws on a path that names no tunable, rather than writing one', () => {
    expect(() => withTunable(DEFAULT_CONFIG, 'waterChemistry.nothing', 1)).toThrow(
      'Unknown config path "waterChemistry.nothing".'
    );
    expect(() => withTunable(DEFAULT_CONFIG, 'waterChemistry', 1)).toThrow();
    expect(() => withTunable(DEFAULT_CONFIG, 'toString', 1)).toThrow();
  });
});
