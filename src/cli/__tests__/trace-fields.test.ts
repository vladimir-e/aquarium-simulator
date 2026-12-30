import { describe, it, expect } from 'vitest';
import { createSimulation } from '../../simulation/index.js';
import { DEFAULT_CONFIG } from '../../simulation/config/index.js';
import { READING_IDS } from '../../readings/index.js';
import { renderTrace, TRACE_FIELDS } from '../format.js';
import { carrySession, createSession } from '../session.js';

const { history } = carrySession(createSession(createSimulation({ tankCapacity: 40 }), DEFAULT_CONFIG), 48);

describe('a trace', () => {
  it('offers the tick and every reading the history records', () => {
    expect(TRACE_FIELDS).toEqual(['tick', ...READING_IDS]);
    const [header, row] = renderTrace(history, { fields: [...TRACE_FIELDS] }).split('\n');
    expect(header!.split(',')).toEqual(TRACE_FIELDS);
    expect(row!.split(',')).toHaveLength(TRACE_FIELDS.length);
  });

  it('reads the hours asked for, a reading the tank has nothing to give left blank', () => {
    expect(renderTrace(history, { fields: ['fish', 'fish_health'], every: 24 })).toBe('tick,fish,fish_health\n0,0,\n24,0,\n48,0,');
    expect(renderTrace(history, { fields: ['fish'], every: 24, last: 24 })).toBe('tick,fish\n48,0');
  });

  it('refuses a field it does not have and names those it does, on an empty history too', () => {
    const empty = { ...history, ticks: [] };
    for (const run of [history, empty]) {
      expect(() => renderTrace(run, { fields: ['ph', 'nonsense'] })).toThrow(/Unknown trace field "nonsense".*no3/);
    }
  });
});
