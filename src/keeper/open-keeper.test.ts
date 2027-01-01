import { describe, expect, it, vi } from 'vitest';
import { createSimulation } from '../simulation/index.js';
import { KEEPER_HOUR, openKeeper, type Schedule } from './index.js';

const tank = { ...createSimulation({ tankCapacity: 60 }, 1), tick: KEEPER_HOUR };
const schedule: Schedule = [
  { on: 1, action: { type: 'dose', amountMl: 1 } },
  { on: 1, action: { type: 'waterChange', amount: 0 } },
];

describe('openKeeper', () => {
  it('tells each chore with what came of it, its own transfers among that', () => {
    const onChore = vi.fn();
    const { transfers } = openKeeper({ schedule }, onChore)(tank);
    expect(onChore.mock.calls).toEqual([
      [expect.objectContaining({ tick: KEEPER_HOUR, type: 'dose' }), expect.objectContaining({ outcome: 'done', transfers })],
      [expect.objectContaining({ tick: KEEPER_HOUR, type: 'waterChange' }), expect.objectContaining({ outcome: 'refused', transfers: [] })],
    ]);
    expect(transfers.length).toBeGreaterThan(0);
  });

  it('does the same chores with nobody to tell', () => {
    const { state: tended } = openKeeper({ schedule })(tank);
    expect(tended.resources.nitrate).toBeGreaterThan(tank.resources.nitrate);
    expect(tended.resources).toEqual(openKeeper({ schedule }, vi.fn())(tank).state.resources);
  });

  it('refuses an hour no day has', () => {
    for (const hour of [-1, 24, 7.5, NaN]) expect(() => openKeeper({ schedule, hour })).toThrow(RangeError);
  });

  it('refuses a period no chore can keep', () => {
    for (const every of [0, -7, 1.5, NaN]) {
      expect(() => openKeeper({ schedule: [{ every, action: { type: 'topOff' } }] })).toThrow(RangeError);
    }
  });
});
