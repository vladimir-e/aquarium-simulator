import { describe, expect, it } from 'vitest';
import { applyAction, createSimulation, tick, type Cause } from '../simulation/index.js';
import { ledger, passHour, replay, type LedgerRow } from './index.js';

const total = (rows: readonly LedgerRow[]): number => rows.reduce((sum, { amount }) => sum + amount, 0);
const parts = (rows: readonly LedgerRow[], cause: Cause): (string | undefined)[] =>
  rows.filter((row) => row.cause === cause).map(({ part }) => part).sort();

const start = applyAction(createSimulation({ tankCapacity: 60 }, 1), { type: 'addFish', species: 'neon_tetra' }).state;

describe('a ledger', () => {
  it('tells a colony’s gills from a fish’s', () => {
    const tank = applyAction(start, { type: 'addColony', species: 'cherry_shrimp', count: 10 }).state;
    expect(parts(ledger('ammonia', passHour(tank)).feeds, 'gill-excretion')).toEqual(['colonies', 'fish']);
  });

  it('counts what evaporates and what tops it off', () => {
    const tank = createSimulation({ tankCapacity: 60, ato: { enabled: true } }, 1);
    const low = { ...tank, resources: { ...tank.resources, water: 50 } };
    const water = ledger('water', passHour(low));
    expect(water.feeds.map(({ cause }) => cause)).toEqual(['ato']);
    expect(water.drains.map(({ cause }) => cause)).toEqual(['evaporation']);
    expect(total(water.feeds) - total(water.drains)).toBeCloseTo(water.after - water.before, 12);
  });

  it('leaves in the open what no transfer names', () => {
    const hour = passHour(start);
    const missing = hour.transfers.filter(({ cause }) => cause !== 'gill-excretion');
    const { unaccounted } = ledger('ammonia', { ...hour, transfers: missing });
    const gills = total(ledger('ammonia', hour).feeds.filter(({ cause }) => cause === 'gill-excretion'));
    expect(unaccounted).toBeCloseTo(gills, 10);
  });
});

describe('a replay', () => {
  it('passes the hours a tick passes', () => {
    const { after } = passHour(start);
    expect(after).toEqual(tick(start));
  });

  it('gives only the hours asked for, off the nearest state before them', () => {
    const later = tick(tick(start));
    const ran = [...replay([later, start], { from: 3, until: 5 })];
    expect(ran.map(({ before }) => before.tick)).toEqual([3, 4]);
    expect(ran[0]!.before).toEqual(tick(later));
  });

  it('refuses hours before anything was stored', () => {
    expect(() => replay([start], { from: start.tick - 1, until: start.tick }).next()).toThrow(RangeError);
  });
});
