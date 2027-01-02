import { createStore, type StoreApi } from 'zustand/vanilla';
import { SAMPLE_HOUR, type Chore } from '../../keeper/index.js';
import type { PresetId } from '../../presets/index.js';
import { HANDS, laidOn } from '../hands/index.js';
import { lifeOf } from '../hands/keeping.js';
import type { GaugeId } from '../bands/gauges.js';
import type { LensId } from '../lenses/lenses.js';
import type { HandId, LabTank, Reach } from '../terms.js';
import type { Foresee, RunTank } from './runner.js';
import type { SavedTanks, Saves, Stored } from './saves.js';
import { DAY } from '../figures.js';
import { freshTank } from '../grow/fresh.js';
import { dismissed } from '../run/faults.js';
import { carried, handled, report } from './tank.js';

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
export type Band = { shows: 'act'; reach: Reach; gauge?: GaugeId } | { shows: 'verbs' | 'devices' | 'keeper' } | null;

export interface Lab {
  /** Tanks in progress. One not here still stands as it was grown. */
  tanks: SavedTanks;
  /** Those kept under another version of the simulation, which stand as they were grown until something is done to them. */
  outdated: PresetId[];
  running: Running;
  /** The tank whose next hours could not be run. It stands where it last did, until it is carried on again. */
  failed: PresetId | null;
  /** The browser would not keep the tanks as they stood when last written: they last as long as the page does. */
  unsaved: boolean;
  speed: Speed;
  /** The system the reader picked to follow; none until they do, and what is most wrong with a tank picks it. */
  lens: LensId | null;
  band: Band;
  foresee: Foresee;
  play: (id: PresetId) => Promise<void>;
  step: (id: PresetId) => Promise<void>;
  forward: (id: PresetId, days: Forward) => Promise<void>;
  pause: () => void;
  setSpeed: (speed: Speed) => void;
  follow: (lens: LensId) => void;
  /** Holds a hand over a tank, or changes how it is held. The clock stops for it. `gauge` is the figure it is held for, kept while the hand is. */
  reach: (reach: Reach, gauge?: GaugeId) => void;
  /** Holds one over a tank as it opens there; nothing where it has nothing to do. */
  reachFor: (id: PresetId, hand: HandId) => void;
  show: (band: Exclude<Band, { shows: 'act' }>) => void;
  /** Lays a hand on a tank. Whether the tank took it. */
  act: (id: PresetId, reach: Reach) => boolean;
  /** Clears what is told of the days a tank was run ahead. */
  dismiss: (id: PresetId) => void;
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

export function createLab(run: RunTank, foresee: Foresee, saves: Saves, { tanks, outdated }: Stored = { tanks: {}, outdated: [] }): StoreApi<Lab> {
  return createStore<Lab>()((set, get) => {
    const tankOf = (id: PresetId): LabTank => get().tanks[id] ?? freshTank(id);
    const put = (id: PresetId, tank: LabTank): void => set(({ tanks }) => ({ tanks: { ...tanks, [id]: tank } }));
    const keep = (id: PresetId, tank: LabTank): void => {
      put(id, tank);
      set(({ outdated }) => (outdated.includes(id) ? { outdated: outdated.filter((each) => each !== id) } : {}));
      saves.keep(id, tank);
    };

    /** Carries a tank on beat by beat until `until`, or until something else is started or it is paused. One being opened gets there whatever else is. */
    const carry = async (kind: NonNullable<Running>['kind'], id: PresetId, until: number, beat: () => Beat): Promise<void> => {
      const running = { id, kind };
      const isOver = (): boolean => kind !== 'open' && get().running !== running;
      set({ running, band: null, failed: null });
      try {
        for (;;) {
          const tank = tankOf(id);
          if (isOver() || tank.state.tick >= until) return;
          const started = performance.now();
          const { hours, every } = beat();
          const result = await run(lifeOf(tank), Math.min(until, tank.state.tick + hours));
          if (isOver()) return;
          if (tankOf(id) !== tank) continue;
          report(result.faults);
          keep(id, carried(tank, result, { isAhead: kind === 'forward' }));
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

    /** Opens a tank just begun, on the afternoon of its first day. It is kept from there on, and nothing but its opening leaves it before. */
    const begin = (id: PresetId, tank: LabTank): Promise<void> => {
      put(id, tank);
      return carry('open', id, tank.state.tick + ((SAMPLE_HOUR - (tank.state.tick % DAY) + DAY) % DAY), () => ({ hours: DAY, every: 0 }));
    };

    return {
      tanks,
      outdated,
      running: null,
      failed: null,
      unsaved: false,
      speed: 6,
      lens: null,
      band: null,
      foresee,
      play: (id) => carry('play', id, Infinity, () => playing(get().speed)),
      step: async (id): Promise<void> => {
        if (get().running?.kind === 'step') return;
        await carry('step', id, tankOf(id).state.tick + 1, () => ({ hours: 1, every: 0 }));
      },
      forward: (id, days): Promise<void> => {
        const hours = Math.ceil(days / FORWARD_STEPS) * DAY;
        return carry('forward', id, tankOf(id).state.tick + days * DAY, () => ({ hours, every: 0 }));
      },
      pause: () => set(({ running }) => ({ running: running?.kind === 'open' ? running : null, failed: null })),
      setSpeed: (speed) => set({ speed }),
      follow: (lens) => set({ lens }),
      reach: (reach, gauge): void =>
        set(({ band }) => {
          const isFor = gauge ?? (band?.shows === 'act' && band.reach.hand === reach.hand ? band.gauge : undefined);
          return { band: { shows: 'act', reach, ...(isFor && { gauge: isFor }) }, running: null };
        }),
      reachFor: (id, hand): void => {
        if (get().running?.kind === 'open') return;
        const tank = tankOf(id);
        const settings = HANDS[hand].start(tank.state, tank.keeper);
        if (typeof settings !== 'string') get().reach({ hand, settings });
      },
      show: (band): void => {
        if (!band) set({ band });
        else if (get().running?.kind !== 'open') set({ band, running: null });
      },
      act: (id, reach): boolean => {
        const tank = tankOf(id);
        const after = handled(tank, reach);
        if (after === tank) return false;
        report(laidOn(tank.state, reach).faults);
        set({ running: null, band: null });
        if (HANDS[reach.hand].leavesBehind) void begin(id, after);
        else keep(id, after);
        return true;
      },
      dismiss: (id): void => {
        const tank = tankOf(id);
        keep(id, { ...tank, faults: dismissed(tank.state.tick, tank.faults) });
      },
      takeOver: (id, chore, mine): void => {
        const tank = tankOf(id);
        keep(id, { ...tank, taken: [...tank.taken.filter((each) => each !== chore), ...(mine ? [chore] : [])] });
      },
      startOver: (id): void => {
        set(({ tanks: { [id]: _, ...rest } }) => ({ tanks: rest, running: null }));
        saves.forget(id);
      },
    };
  });
}

/** Whether the lamp's going out shows. A tank carried on by the day would only flicker. */
export const showsNight = (running: Running, speed: Speed): boolean =>
  !(running?.kind === 'open' || running?.kind === 'forward' || (running?.kind === 'play' && speed === 24));
