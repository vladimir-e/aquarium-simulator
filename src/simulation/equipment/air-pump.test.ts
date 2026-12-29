import { describe, it, expect } from 'vitest';
import { getAirPumpOutput, getAirPumpFlow, isAirPumpUndersized, AIR_PUMP_SPEC } from './air-pump.js';

const CAPACITIES = [10, 30, 40, 41, 100, 150, 151, 300, 400, 401, 1000];

describe('getAirPumpOutput', () => {
  it('never shrinks as the tank grows, and never passes the pump’s ceiling', () => {
    const outputs = CAPACITIES.map(getAirPumpOutput);
    for (let i = 1; i < outputs.length; i++) expect(outputs[i]).toBeGreaterThanOrEqual(outputs[i - 1]!);
    for (const output of outputs) expect(output).toBeLessThanOrEqual(AIR_PUMP_SPEC.maxOutputLph);
  });

  it('gives a tank under the ceiling the same air per litre, whatever its size', () => {
    const edge = AIR_PUMP_SPEC.maxOutputLph / AIR_PUMP_SPEC.targetAirTurnover;
    for (const capacity of [10, 40, 150, edge / 2]) {
      expect(getAirPumpOutput(capacity) / capacity).toBeCloseTo(AIR_PUMP_SPEC.targetAirTurnover, 12);
    }
  });

  it('has no step anywhere: a litre more tank moves the output by no more than a litre’s air', () => {
    for (let capacity = 1; capacity < 1000; capacity++) {
      const step = getAirPumpOutput(capacity + 1) - getAirPumpOutput(capacity);
      expect(step).toBeGreaterThanOrEqual(0);
      expect(step).toBeLessThanOrEqual(AIR_PUMP_SPEC.targetAirTurnover + 1e-9);
    }
  });
});

describe('getAirPumpFlow', () => {
  it('is the bubble uplift of the air output', () => {
    for (const capacity of CAPACITIES) {
      expect(getAirPumpFlow(capacity)).toBeCloseTo(getAirPumpOutput(capacity) * AIR_PUMP_SPEC.flowPerAirLph, 12);
    }
  });
});

describe('isAirPumpUndersized', () => {
  it('flags only tanks that ask for more air than the pump delivers', () => {
    const edge = AIR_PUMP_SPEC.maxOutputLph / AIR_PUMP_SPEC.targetAirTurnover;
    expect(isAirPumpUndersized(edge / 2)).toBe(false);
    expect(isAirPumpUndersized(edge)).toBe(false);
    expect(isAirPumpUndersized(edge + 1)).toBe(true);
  });
});
