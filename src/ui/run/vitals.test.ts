import { describe, it, expect } from 'vitest';
import { alertLines, CO2_EDGE } from '../../simulation/livestock/tolerance.js';
import { classifyAmmonia, classifyLevel, classifyVital } from './vitals';

const LINES = alertLines({ fish: [], colonies: [] });

describe('classifyAmmonia', () => {
  it('alerts only past the line it is handed', () => {
    expect(classifyAmmonia(0.5, 1)).toBe('ok');
    expect(classifyAmmonia(1.5, 1)).toBe('alert');
  });
});

describe('classifyVital', () => {
  it('alerts on a toxin only past its own threshold', () => {
    expect(classifyVital('nitrite', 0.5, LINES)).toBe('ok');
    expect(classifyVital('nitrite', 1.5, LINES)).toBe('alert');
  });

  it('alerts on nitrate past its line, and leaves a low one to the plants’ own reading', () => {
    expect(classifyVital('nitrate', 0, LINES)).toBe('ok');
    expect(classifyVital('nitrate', 20, LINES)).toBe('ok');
    expect(classifyVital('nitrate', 100, LINES)).toBe('alert');
  });

  it('keeps pH and temperature quiet regardless of value', () => {
    expect(classifyVital('ph', 6.0, LINES)).toBe('neutral');
    expect(classifyVital('ph', 8.5, LINES)).toBe('neutral');
    expect(classifyVital('temperature', 18, LINES)).toBe('neutral');
    expect(classifyVital('temperature', 30, LINES)).toBe('neutral');
  });

  it('grades oxygen: alerts when starved, neutral when marginal, ok when comfortable', () => {
    expect(classifyVital('oxygen', 3, LINES)).toBe('alert');
    expect(classifyVital('oxygen', 5, LINES)).toBe('neutral');
    expect(classifyVital('oxygen', 8, LINES)).toBe('ok');
  });

  it('alerts on CO₂ only past the line the engine alerts on, quiet otherwise', () => {
    expect(classifyVital('co2', CO2_EDGE, LINES)).toBe('neutral');
    expect(classifyVital('co2', CO2_EDGE + 0.1, LINES)).toBe('alert');
  });
});

describe('classifyLevel', () => {
  it('alerts only under the line it is handed', () => {
    expect(classifyLevel(49, 50)).toBe('alert');
    expect(classifyLevel(50, 50)).toBe('ok');
  });
});
