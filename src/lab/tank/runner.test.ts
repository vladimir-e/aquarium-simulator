import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Forecast } from '../hands/forecast.js';
import type { Life } from '../hands/keeping.js';
import { tankOf } from '../testing.js';
import { asking, startForesight, startRunner, type Asked, type Foresee, type Thread } from './runner.js';

const LIFE: Life = { state: tankOf({}), keeper: { schedule: [] } };

describe('a worker that breaks', () => {
  const started: EventTarget[] = [];

  /** A worker that takes what it is asked and never answers. */
  class Silent extends EventTarget {
    postMessage = vi.fn();
    terminate = vi.fn();
    constructor() {
      super();
      started.push(this);
    }
  }

  beforeEach(() => {
    started.length = 0;
    vi.stubGlobal('Worker', Silent);
  });
  afterEach(() => vi.unstubAllGlobals());

  const breakLast = (): void => void started.at(-1)!.dispatchEvent(new Event('error'));

  it('fails the run it was asked for, and the next is asked of another', async () => {
    const run = startRunner();
    const first = run(LIFE, 24);
    breakLast();
    await expect(first).rejects.toThrow('did not load');
    void run(LIFE, 24);
    expect(started).toHaveLength(2);
  });

  it('fails a run asked for after it broke only if the next breaks too', async () => {
    const run = startRunner();
    breakLast();
    const second = run(LIFE, 24);
    breakLast();
    await expect(second).rejects.toThrow();
    expect(started).toHaveLength(2);
  });

  it('says which two days it could not run, and goes on to the next', async () => {
    const foresee = startForesight(undefined, 1);
    const seen = vi.fn();
    const ask = (key: string): Asked => asking(key, (runner) => runner.forecast(LIFE), (run) => seen(key, run));
    foresee([ask('first'), ask('second')]);
    breakLast();
    await vi.waitFor(() => expect(seen).toHaveBeenCalledWith('first', null));
    await vi.waitFor(() => expect(started).toHaveLength(2));
    breakLast();
    await vi.waitFor(() => expect(seen).toHaveBeenCalledWith('second', null));
  });
});

describe('foresight', () => {
  /** Threads that run nothing until told to, and then hand back a forecast that says which it is. */
  function threads(most: number): { foresee: Foresee; asked: string[]; finish: (key: string, how?: 'fails') => Promise<void>; started: () => number } {
    const asked: string[] = [];
    const running = new Map<string, { done: (forecast: Forecast) => void; fail: (why: Error) => void }>();
    let count = 0;
    const start = (): Thread => {
      count++;
      const forecast = (life: Life): Promise<Forecast> =>
        new Promise((done, fail) => {
          const { key } = life as unknown as { key: string };
          asked.push(key);
          running.set(key, { done, fail });
        });
      return (ask) => ask({ forecast } as unknown as Parameters<typeof ask>[0]);
    };
    return {
      foresee: startForesight(start, most),
      asked,
      finish: async (key, how): Promise<void> => {
        const { done, fail } = running.get(key)!;
        if (how) fail(new Error(key));
        else done(forecastOf(key));
        await new Promise((settled) => setTimeout(settled));
      },
      started: (): number => count,
    };
  }

  const forecastOf = (key: string): Forecast => ({ key }) as unknown as Forecast;
  const ask = (key: string, seen: Asked['seen'] = vi.fn()): Asked => asking(key, (runner) => runner.forecast({ ...LIFE, key } as Life), seen);

  it('tells whoever asked last for a run already on its way, and runs it once', async () => {
    const { foresee, asked, finish } = threads(1);
    const [first, second] = [vi.fn(), vi.fn()];
    foresee([ask('a', first)]);
    foresee([]);
    foresee([ask('a', second)]);
    await finish('a');
    expect(asked).toEqual(['a']);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledExactlyOnceWith(forecastOf('a'));
  });

  it('drops what was still waiting when it is asked again', async () => {
    const { foresee, asked, finish } = threads(1);
    foresee([ask('a'), ask('b'), ask('c')]);
    foresee([ask('c')]);
    await finish('a');
    await finish('c');
    expect(asked).toEqual(['a', 'c']);
  });

  it('runs no more at once than it has threads, first asked first', async () => {
    const { foresee, asked, finish, started } = threads(2);
    foresee(['a', 'b', 'c', 'd'].map((key) => ask(key)));
    expect(asked).toEqual(['a', 'b']);
    await finish('b');
    expect(asked).toEqual(['a', 'b', 'c']);
    await finish('a');
    expect(asked).toEqual(['a', 'b', 'c', 'd']);
    expect(started()).toBe(2);
  });

  it('says null for a run that fails, and for a tank that cannot be made ready, and goes on', async () => {
    const { foresee, asked, finish } = threads(1);
    const seen = vi.fn();
    const breaks = asking('breaks', () => { throw new Error('no such tank'); }, (run) => seen('breaks', run));
    foresee([ask('a', (run) => seen('a', run)), breaks, ask('b')]);
    await finish('a', 'fails');
    expect(seen.mock.calls).toEqual([['a', null], ['breaks', null]]);
    expect(asked).toEqual(['a', 'b']);
  });

  it('runs a key again once it is no longer running', async () => {
    const { foresee, asked, finish } = threads(1);
    foresee([ask('a')]);
    await finish('a', 'fails');
    foresee([ask('a')]);
    expect(asked).toEqual(['a', 'a']);
  });
});
