import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import type { Session } from '../session.js';
import { main } from '../sim.js';

const store = vi.hoisted((): { session?: unknown } => ({}));

vi.mock('../session.js', async (original) => ({
  ...(await original<typeof import('../session.js')>()),
  loadSession: (): unknown => store.session,
  saveSession: (session: unknown): void => void (store.session = session),
}));

const session = (): Session => store.session as Session;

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
