import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import type * as Sessions from '../session.js';
import { buildAction, main } from '../sim.js';

const store = vi.hoisted((): { session?: unknown } => ({}));

vi.mock('../session.js', async (original) => ({
  ...(await original<typeof Sessions>()),
  loadSession: (): unknown => store.session,
  saveSession: (session: unknown): void => void (store.session = session),
}));

const session = (): Sessions.Session => store.session as Sessions.Session;

/** What a command line prints. */
function sim(line: string): string {
  const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  main(line.split(' '));
  const printed = write.mock.calls.map(([chunk]) => String(chunk)).join('');
  write.mockRestore();
  return printed;
}

describe('a session on the command line', () => {
  beforeEach(() => void sim('new --preset=bare --empty --name=kitchen'));
  afterEach(() => vi.restoreAllMocks());

  it('opens on a tank and its first hour', () => {
    expect(session()).toMatchObject({ name: 'kitchen', state: { tick: 0 }, history: { ticks: [0] } });
    expect(sim('observe')).toContain('"kitchen"');
  });

  it('traces the hours ticked, and what was done to the tank at the hour it was done', () => {
    sim('tick 3h');
    sim('action doseAmmonia 2');
    const [header, ...rows] = sim('trace --fields=tan --every=1').trim().split('\n');
    expect(header).toBe('tick,tan');
    expect(rows.map((row) => row.split(',').map(Number)[0])).toEqual([0, 1, 2, 3]);
    expect(rows.map((row) => Number(row.split(',')[1]))).toEqual([0, 0, 0, expect.closeTo(2, 1)]);
  });

  it('sets a device, the room and the tap, each on the log', () => {
    sim('action setDevice filter enabled=true type=canister');
    sim('action setDevice light schedule=10:6');
    sim('action setRoom roomTemperature=18');
    sim('action setTap tapKh=9');
    const { equipment, environment, logs } = session().state;
    expect(equipment.filter).toMatchObject({ enabled: true, type: 'canister' });
    expect(equipment.light.schedule).toEqual({ startHour: 10, duration: 6 });
    expect(environment).toMatchObject({ roomTemperature: 18, tapKh: 9 });
    expect(logs.slice(-4)).toMatchObject([
      { event: 'device-set', device: 'filter' },
      { event: 'device-set', device: 'light' },
      { event: 'room-set', changes: [{ setting: 'roomTemperature', to: 18 }] },
      { event: 'tap-set', changes: [{ setting: 'tapKh', to: 9 }] },
    ]);
  });

  it('switches a device by the word', () => {
    const isOn = (): boolean => session().state.equipment.heater.enabled;
    for (const [word, on] of [['off', false], ['on', true], ['false', false], ['true', true]] as const) {
      sim(`action setDevice heater enabled=${word}`);
      expect(isOn()).toBe(on);
    }
    for (const word of ['TRUE', '1', 'no']) expect(() => sim(`action setDevice heater enabled=${word}`)).toThrow(/on or off/);
  });

  it('cuts a device’s power for so many hours, and gives it back', () => {
    sim('action setDevice filter enabled=on');
    sim('action cutPower filter 5');
    const { tick, equipment, logs } = session().state;
    expect(equipment.filter).toMatchObject({ enabled: true, outUntil: tick + 5 });
    expect(logs.at(-1)).toMatchObject({ event: 'power-cut', device: 'filter', until: tick + 5 });
    sim('action cutPower filter 0');
    expect(session().state.equipment.filter).not.toHaveProperty('outUntil');
  });

  it('builds the tank, and changes its water with water of its own', () => {
    sim('action layBed aqua_soil');
    sim('action placeHardscape driftwood wood');
    sim('action placeHardscape neutral_rock rock');
    sim('action liftHardscape rock');
    sim('action resetHardscape');
    sim('action waterChange 40 tapKh=17');
    const { equipment, logs } = session().state;
    expect(equipment.substrate.type).toBe('aqua_soil');
    expect(equipment.hardscape.items).toMatchObject([{ id: 'wood', type: 'driftwood' }]);
    expect(logs.slice(-6)).toMatchObject([
      { event: 'bed-laid', to: 'aqua_soil' },
      { event: 'hardscape-placed', pieces: [{ id: 'wood', type: 'driftwood' }] },
      { event: 'hardscape-placed', pieces: [{ id: 'rock', type: 'neutral_rock' }] },
      { event: 'hardscape-lifted', pieces: [{ id: 'rock' }] },
      { event: 'hardscape-reset', pieces: [{ id: 'wood' }] },
      { event: 'water-changed', tapKh: 17 },
    ]);
    expect(() => sim('action liftHardscape rock')).toThrow(/wood/);
  });

  it.each([
    'setDevice light schedule=:8',
    'setDevice light schedule=10:',
    'setDevice light schedule=10:8:5',
    'setDevice light schedule=10',
    'setDevice heater wattage=',
    'setDevice heater enabled=on enabled=off',
    'setDevice heater wattage=100 wattage=100',
    'cutPower heater',
    'cutPower heater soon',
    'cutPower lid 5',
    'waterChange 40 8',
    'waterChange 40 tapGh=8',
    'waterChange 40 tapKh=8 vacuum=1',
    'waterChange 40 tapKh=hard',
    'layBed',
    'layBed sand gravel',
    'placeHardscape driftwood',
    'liftHardscape',
    'resetHardscape wood',
  ])('takes no %s', (line) => {
    const { state } = session();
    expect(() => sim(`action ${line}`)).toThrow();
    expect(session().state).toBe(state);
  });

  it('takes no blank for a number', () => {
    expect(() => buildAction('setDevice', ['heater', 'wattage= '])).toThrow(/setting/);
  });

  it('leaves the tank as it was where a setting makes no sense', () => {
    const { state } = session();
    expect(() => sim('action setDevice heater wattage=lots')).toThrow(/wattage/);
    expect(() => sim('action setDevice skimmer enabled=true')).toThrow(/No such device/);
    expect(session().state).toBe(state);
    expect(() => sim('action setTap 9')).toThrow(/setting/);
  });

  it('fails on what the tank refuses, and not on what stands so already', () => {
    for (const line of ['action dose 1000', 'add plant --species=toString', 'remove fish gone', 'add colony --species=nerite --count=0']) {
      const { state } = session();
      expect(() => sim(line), line).toThrow();
      expect(session().state).toBe(state);
    }
    expect(sim('action topOff')).toMatch(/already at capacity/);
  });

  it('keeps the fish that went in before the one refused, and says how many', () => {
    expect(sim('add fish --species=guppy --count=2')).toMatch(/Added 2 guppy/);
    expect(() => sim('add fish --species=angelfish --count=100000')).toThrow(/Added \d+ of 100000 angelfish \(stopped: .*capacity/);
    expect(session().state.fish.length).toBeGreaterThan(2);
    expect(() => sim('add fish --species=toString')).toThrow(/Added 0 of 1 .*Unknown/);
  });

  it('traces a day a row where no spacing is asked for', () => {
    sim('tick 2d');
    expect(sim('trace --fields=level').trim().split('\n').map((row) => row.split(',')[0])).toEqual(['tick', '0', '24', '48']);
  });

  it('observes a tank with no water as dashes', () => {
    const { state } = session();
    store.session = { ...session(), state: { ...state, resources: { ...state.resources, water: 0 } } };
    expect(sim('observe')).toMatch(/—/);
  });
});
