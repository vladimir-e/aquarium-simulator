import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, createSimulation } from '../simulation/index.js';
import { KEEPER_HOUR, openKeeper, type Schedule } from './index.js';

const config = DEFAULT_CONFIG;
const tank = { ...createSimulation({ tankCapacity: 60 }, 1), tick: KEEPER_HOUR };
const schedule: Schedule = [
  { on: 1, action: { type: 'dose', amountMl: 1 } },
  { on: 1, action: { type: 'waterChange', amount: 0 } },
];

describe('openKeeper', () => {
  it('tells each chore with whether the tank refused it', () => {
    const onChore = vi.fn();
    openKeeper(tank, { schedule }, config, onChore)(tank);
    expect(onChore.mock.calls).toEqual([
      [expect.objectContaining({ tick: KEEPER_HOUR, type: 'dose' }), false],
      [expect.objectContaining({ tick: KEEPER_HOUR, type: 'waterChange' }), true],
    ]);
  });

  it('does the same chores with nobody to tell', () => {
    const tended = openKeeper(tank, { schedule }, config)(tank);
    expect(tended.resources.nitrate).toBeGreaterThan(tank.resources.nitrate);
    expect(tended.resources).toEqual(openKeeper(tank, { schedule }, config, vi.fn())(tank).resources);
  });

  it('refuses an hour no day has', () => {
    for (const hour of [-1, 24, 7.5, NaN]) expect(() => openKeeper(tank, { schedule, hour }, config)).toThrow(RangeError);
  });

  it('refuses a period no chore can keep', () => {
    for (const every of [0, -7, 1.5, NaN]) {
      expect(() => openKeeper(tank, { schedule: [{ every, action: { type: 'topOff' } }] }, config)).toThrow(RangeError);
    }
  });
});
