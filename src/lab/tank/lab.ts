import { createStore, type StoreApi } from 'zustand/vanilla';
import { SAMPLE_HOUR, type Chore } from '../../keeper/index.js';
import type { PresetId } from '../../presets/index.js';
import { HANDS } from '../hands/index.js';
import { lifeOf } from '../hands/keeping.js';
import type { HandId, LabTank, Reach } from '../terms.js';
import type { Foresee, RunTank } from './runner.js';
import type { SavedTanks, Saves } from './saves.js';
import { carried, freshTank, handled } from './tank.js';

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

/** What the band under the large tank is given over to, where it is not showing the tank's systems. */
export type Band = { shows: 'act'; reach: Reach } | { shows: 'verbs' | 'devices' | 'keeper' } | null;

export interface Lab {
  /** Tanks in progress. One not here still stands as it was grown. */
  tanks: SavedTanks;
  running: Running;
  /** The tank whose next hours could not be run. It stands where it last did, until it is carried on again. */
  failed: PresetId | null;
  /** The browser would not keep the tanks as they stood when last written: they last as long as the page does. */
  unsaved: boolean;
  speed: Speed;
  band: Band;
  foresee: Foresee;
  /** Opens a tank where it was left; one never opened is carried on from midnight, when it was grown, to the afternoon. */
  open: (id: PresetId) => Promise<void>;
  play: (id: PresetId) => Promise<void>;
  step: (id: PresetId) => Promise<void>;
  forward: (id: PresetId, days: Forward) => Promise<void>;
  pause: () => void;
  setSpeed: (speed: Speed) => void;
  /** Holds a hand over a tank, or changes how it is held. The clock stops for it. */
  reach: (reach: Reach) => void;
  /** Holds one over a tank as it opens there; nothing where it has nothing to do. */
  reachFor: (id: PresetId, hand: HandId) => void;
  show: (band: Exclude<Band, { shows: 'act' }>) => void;
  /** Lays a hand on a tank. Whether the tank took it. */
  act: (id: PresetId, reach: Reach) => boolean;
  takeOver: (id: PresetId, chore: Chore['type'], mine: boolean) => void;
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

export function createLab(run: RunTank, foresee: Foresee, saves: Saves, saved: SavedTanks = {}): StoreApi<Lab> {
  return createStore<Lab>()((set, get) => {
    const keep = (id: PresetId, tank: LabTank): void => {
      set(({ tanks }) => ({ tanks: { ...tanks, [id]: tank } }));
      saves.keep(id, tank);
    };

    /** Carries a tank on beat by beat until `until`, or until something else is started or it is paused. */
    const carry = async (kind: NonNullable<Running>['kind'], id: PresetId, until: number, beat: () => Beat): Promise<void> => {
      const running = { id, kind };
      set({ running, band: null, failed: null });
      try {
        for (;;) {
          const tank = get().tanks[id] ?? freshTank(id);
          if (get().running !== running || tank.state.tick >= until) return;
          const started = performance.now();
          const { hours, every } = beat();
          const result = await run(lifeOf(tank), Math.min(until, tank.state.tick + hours));
          if (get().running !== running) return;
          keep(id, carried(tank, result));
          await wait(every - (performance.now() - started));
        }
      } catch (error) {
        // eslint-disable-next-line no-console
        console.error(error);
        if (get().running === running) set({ failed: id });
      } finally {
        if (get().running === running) set({ running: null });
      }
    };

    const untilAfternoon = (id: PresetId): Promise<void> => {
      const { tick } = (get().tanks[id] ?? freshTank(id)).state;
      return carry('open', id, tick + ((SAMPLE_HOUR - (tick % DAY) + DAY) % DAY), () => ({ hours: DAY, every: 0 }));
    };

    const tickOf = (id: PresetId): number | undefined => get().tanks[id]?.state.tick;

    return {
      tanks: saved,
      running: null,
      failed: null,
      unsaved: false,
      speed: 6,
      band: null,
      foresee,
      open: async (id): Promise<void> => {
        set({ failed: null });
        if (!get().tanks[id]) await untilAfternoon(id);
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
      reach: (reach) => set({ band: { shows: 'act', reach }, running: null }),
      reachFor: (id, hand): void => {
        const tank = get().tanks[id];
        if (!tank || get().running?.kind === 'open') return;
        const settings = HANDS[hand].start(tank.state, tank.keeper);
        if (typeof settings !== 'string') get().reach({ hand, settings });
      },
      show: (band): void => {
        if (!band) set({ band });
        else if (get().running?.kind !== 'open') set({ band, running: null });
      },
      act: (id, reach): boolean => {
        const tank = get().tanks[id];
        const after = tank && handled(tank, reach);
        if (!after || after === tank) return false;
        set({ running: null, band: null });
        keep(id, after);
        if (HANDS[reach.hand].leavesBehind) void untilAfternoon(id);
        return true;
      },
      takeOver: (id, chore, mine): void => {
        const tank = get().tanks[id];
        if (tank) keep(id, { ...tank, taken: [...tank.taken.filter((each) => each !== chore), ...(mine ? [chore] : [])] });
      },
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
