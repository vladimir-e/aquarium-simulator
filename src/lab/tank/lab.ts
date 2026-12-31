import { createStore, type StoreApi } from 'zustand/vanilla';
import { SAMPLE_HOUR } from '../../keeper/index.js';
import type { PresetId } from '../../presets/index.js';
import type { RunTank } from './runner.js';
import type { SavedTanks, Saves } from './saves.js';
import { carried, freshTank, type LabTank } from './tank.js';

const DAY = 24;

/** Hours of the tank's to a second of the reader's. */
export const SPEEDS = [1, 6, 24] as const;
export type Speed = (typeof SPEEDS)[number];

/** Days the keeper can be left to carry a tank on. */
export const FORWARDS = [1, 7, 30, 90] as const;
export type Forward = (typeof FORWARDS)[number];

const BEATS_PER_SECOND = 6;
/** Steps a long way forward is shown in, at most. */
const FORWARD_STEPS = 30;

export type Running = { id: PresetId; kind: 'open' | 'step' | 'play' | 'forward' } | null;

export interface Lab {
  /** Tanks in progress. One not here still stands as it was grown. */
  tanks: SavedTanks;
  running: Running;
  speed: Speed;
  /** Opens a tank where it was left; one never opened is carried on from midnight, when it was grown, to the afternoon. */
  open: (id: PresetId) => Promise<void>;
  play: (id: PresetId) => Promise<void>;
  step: (id: PresetId) => Promise<void>;
  forward: (id: PresetId, days: Forward) => Promise<void>;
  pause: () => void;
  setSpeed: (speed: Speed) => void;
  /** Puts a tank back to how it was grown. */
  startOver: (id: PresetId) => void;
}

const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, Math.max(0, ms)));

interface Beat {
  hours: number;
  /** Milliseconds from the start of this beat to the next. */
  every: number;
}

const playing = (speed: Speed): Beat => {
  const beats = Math.min(BEATS_PER_SECOND, speed);
  return { hours: speed / beats, every: 1000 / beats };
};

export function createLab(run: RunTank, saves: Saves, saved: SavedTanks = {}): StoreApi<Lab> {
  return createStore<Lab>()((set, get) => {
    const keep = (id: PresetId, tank: LabTank): void => {
      set(({ tanks }) => ({ tanks: { ...tanks, [id]: tank } }));
      saves.keep(id, tank);
    };

    /** Carries a tank on beat by beat until `until`, or until something else is started or it is paused. */
    const carry = async (kind: NonNullable<Running>['kind'], id: PresetId, until: number, beat: () => Beat): Promise<void> => {
      const running = { id, kind };
      set({ running });
      try {
        for (;;) {
          const tank = get().tanks[id] ?? freshTank(id);
          if (get().running !== running || tank.state.tick >= until) return;
          const started = performance.now();
          const { hours, every } = beat();
          const result = await run(tank.state, tank.keeper, Math.min(until, tank.state.tick + hours));
          if (get().running !== running) return;
          keep(id, carried(tank, result));
          await wait(every - (performance.now() - started));
        }
      } finally {
        if (get().running === running) set({ running: null });
      }
    };

    const tickOf = (id: PresetId): number | undefined => get().tanks[id]?.state.tick;

    return {
      tanks: saved,
      running: null,
      speed: 6,
      open: async (id): Promise<void> => {
        if (get().tanks[id]) return;
        const { tick } = freshTank(id).state;
        const until = tick + ((SAMPLE_HOUR - (tick % DAY) + DAY) % DAY);
        await carry('open', id, until, () => ({ hours: DAY, every: 0 }));
      },
      play: (id) => carry('play', id, Infinity, () => playing(get().speed)),
      step: async (id): Promise<void> => {
        const tick = tickOf(id);
        if (tick === undefined || get().running?.kind === 'step') return;
        await carry('step', id, tick + 1, () => ({ hours: 1, every: 0 }));
      },
      forward: async (id, days): Promise<void> => {
        const tick = tickOf(id);
        if (tick === undefined) return;
        const hours = Math.ceil(days / FORWARD_STEPS) * DAY;
        await carry('forward', id, tick + days * DAY, () => ({ hours, every: 0 }));
      },
      pause: () => set({ running: null }),
      setSpeed: (speed) => set({ speed }),
      startOver: (id): void => {
        set(({ tanks: { [id]: _, ...tanks } }) => ({ tanks, running: null }));
        saves.forget(id);
      },
    };
  });
}

/** Whether the lamp's going out shows. A tank carried on by the day would only flicker. */
export const showsNight = (running: Running, speed: Speed): boolean =>
  !(running?.kind === 'open' || running?.kind === 'forward' || (running?.kind === 'play' && speed === 24));
