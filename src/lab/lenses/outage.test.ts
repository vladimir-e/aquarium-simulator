import { describe, expect, it } from 'vitest';
import { applyAction, getMassFromPpm, type PoweredDevice } from '../../index.js';
import { edgesOf } from '../bands/bands.js';
import { candidatesFor } from '../hands/candidates.js';
import { choreSays } from '../hands/chores.js';
import { isRunning } from '../hands/devices.js';
import { fittedTo } from '../hands/fitted.js';
import { isFitting, titleOf } from '../hands/record.js';
import { SETS } from '../page/sets.js';
import { rack } from '../plate/Hands.js';
import { handled } from '../tank/tank.js';
import type { LabTank } from '../terms.js';
import { BUSY_ID, fishOf, labTankOf, livedOn, setTo, tankOf } from '../testing.js';
import { findingOf } from './finding.js';
import { leadAtOnce } from './lead.js';
import { leadersOf } from './leaders.js';
import { filterStops } from './record.js';

const RUNNING = labTankOf(
  tankOf(
    { initialTemperature: 25, roomTemperature: 18, heater: { enabled: true }, filter: { enabled: true, type: 'canister' }, light: { enabled: true, schedule: { startHour: 8, duration: 12 } } },
    ...fishOf(4, 'neon_tetra'),
    { type: 'addPlant', species: 'anubias', initialSize: 60 }
  )
);
const out = (device: PoweredDevice, tank = RUNNING): LabTank => ({ ...tank, state: applyAction(tank.state, { type: 'cutPower', device, hours: 48 }).state });
const poisoned = (tank: LabTank): LabTank => {
  const { state } = tank;
  return { ...tank, state: { ...state, resources: { ...state.resources, nitrite: getMassFromPpm(edgesOf(state).nitrite!.high!.alert * 2, state.resources.water) } } };
};
const filterLeader = (tank: LabTank): object => leadersOf(['filterFlow'], tank, {})[0]!;

describe('a tank whose filter is out', () => {
  const later = livedOn(out('filter', livedOn(RUNNING, 3)), 6);

  it('is found with no power, for as long as it has had none', () => {
    expect(findingOf(poisoned(out('filter', livedOn(RUNNING, 3)))).lines.join(' ')).toContain('The filter just lost its power.');
    expect(filterStops(later)).toHaveLength(1);
    expect(findingOf(poisoned(later)).lines.join(' ')).toMatch(/The filter has had no power for \d+ hours\./);
  });

  it('is shown so by its leader, its page and its chip', () => {
    expect(filterLeader(RUNNING)).toMatchObject({ title: 'Filter running' });
    expect(filterLeader(later)).toMatchObject({ title: 'Filter without power', line: 'no water passes through it' });
    expect(SETS.filter_flow!(later)).toEqual(['the filter has no power']);
    expect(rack(BUSY_ID, later).find(({ device }) => device === 'filter')).toMatchObject({ reads: 'Out', is: 'off' });
  });

  it('stood still until the tick its outage ended', () => {
    const start = livedOn(RUNNING, 3);
    const cut: LabTank = { ...start, state: applyAction(start.state, { type: 'cutPower', device: 'filter', hours: 6 }).state };
    expect(filterStops(livedOn(cut, 9))).toMatchObject([{ until: start.state.tick + 6 }]);
  });

  it('leads to its power where nobody lives in it', () => {
    const empty = out('filter', labTankOf(tankOf({ filter: { enabled: true } })));
    expect(leadAtOnce(empty)).toMatchObject({ reach: { hand: 'filter' }, title: 'Restore power to the filter' });
  });
});

describe('a device that is out', () => {
  it.each(['filter', 'light', 'heater'] as const)('is a %s the tank has, and giving it its power back is worth trying', (device) => {
    const tank = out(device);
    const reach = candidatesFor(tank).find(({ hand }) => hand === device)!;
    expect(fittedTo(BUSY_ID, tank)).toContain(device);
    expect([isFitting(tank, reach), titleOf(reach, tank)]).toEqual([false, `Restore power to the ${device === 'light' ? 'lamp' : device}`]);
    const back = handled(tank, reach);
    expect(isRunning(back.state, device)).toBe(true);
    expect(back.state.equipment).toEqual(RUNNING.state.equipment);
  });

  it('runs once it is started, where it was switched off as well', () => {
    const off = setTo(out('filter'), 'filter', { enabled: false });
    expect(isRunning(setTo(off, 'filter', { enabled: true }).state, 'filter')).toBe(true);
  });

  it('has its power in a tank started over, and nothing on its record of having been off', () => {
    const { state, done } = handled(out('filter'), { hand: 'size', settings: { gallons: 75 } });
    expect(isRunning(state, 'filter')).toBe(true);
    expect(done.map(({ hand }) => hand)).toEqual(['size']);
  });

  it('is no lamp that waits for its hour, and no heater the tank lacks', () => {
    expect(findingOf(out('light'), 'light').sentence).toBe('The lamp has no power');
    expect(findingOf(out('heater'), 'water').lines.join(' ')).toContain('The heater has no power: the water follows the room');
  });

  it('is cut and restored in the keeper’s words too', () => {
    const says = (hours: number): string => choreSays({ type: 'cutPower', device: 'light', hours }, RUNNING.state);
    expect([says(5), says(0)]).toEqual(['Cut the power to the lamp', 'Restore power to the lamp']);
  });
});
