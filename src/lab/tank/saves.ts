import { createStore, del, getMany, set } from 'idb-keyval';
import { PRESETS, type PresetId } from '../../presets/index.js';
import type { LabTank } from '../terms.js';
import { fromSave, toSave, type SavedTank } from './tank.js';

export type SavedTanks = Partial<Record<PresetId, LabTank>>;

export interface Stored {
  tanks: SavedTanks;
  /** The tanks whose saves another version of the lab or the engine wrote: they cannot be carried on. */
  outdated: PresetId[];
}

export interface Saves {
  load: () => Promise<Stored>;
  keep: (id: PresetId, tank: LabTank) => void;
  forget: (id: PresetId) => void;
}

/** A playing tank changes several times a second; what is written is where it stands about once in one. */
const WRITE_EVERY_MS = 1000;
const TRY_AGAIN_MS = 5000;

/** A full or closed store costs the reader the reload, never the tank in front of them. `onChange` is told when what is written starts failing, and when it takes again. */
export function browserSaves(onChange: (unsaved: boolean) => void): Saves {
  const store = createStore('aquarium-lab', 'tanks');
  /** What the store does not hold yet: a tank as it stands, or null for one to be forgotten. */
  const waiting = new Map<PresetId, LabTank | null>();
  let due: ReturnType<typeof setTimeout> | undefined;
  let isFailing = false;

  const writeOne = async (id: PresetId, tank: LabTank | null): Promise<void> => {
    await (tank ? set(id, toSave(tank), store) : del(id, store));
    if (waiting.get(id) === tank) waiting.delete(id);
  };

  const write = async (asked: [PresetId, LabTank | null][]): Promise<void> => {
    const written = await Promise.allSettled(asked.map(([id, tank]) => writeOne(id, tank)));
    const fails = written.some(({ status }, i) => status === 'rejected' && waiting.has(asked[i]![0]));
    const isKept = !fails && asked.some(([, tank]) => tank !== null);
    const wasFailing = isFailing;
    isFailing = fails || (wasFailing && !isKept && waiting.size > 0);
    if (isFailing !== wasFailing) onChange(isFailing);
    if (fails) clearTimeout(due);
    if (fails || (waiting.size > 0 && due === undefined)) book();
  };

  const writeAll = (): void => {
    clearTimeout(due);
    due = undefined;
    void write([...waiting]);
  };
  const book = (): void => {
    due = setTimeout(writeAll, isFailing ? TRY_AGAIN_MS : WRITE_EVERY_MS);
  };
  window.addEventListener('pagehide', writeAll);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') writeAll();
  });

  return {
    load: async (): Promise<Stored> => {
      const ids = PRESETS.map(({ id }) => id);
      const saved = await getMany<SavedTank | undefined>(ids, store);
      const read = ids.map((id, i) => ({ id, isSaved: saved[i] !== undefined, tank: fromSave(saved[i]) }));
      return {
        tanks: Object.fromEntries(read.flatMap(({ id, tank }) => (tank ? [[id, tank]] : []))),
        outdated: read.filter(({ isSaved, tank }) => isSaved && !tank).map(({ id }) => id),
      };
    },
    keep: (id, tank): void => {
      waiting.set(id, tank);
      if (due === undefined) book();
    },
    forget: (id): void => {
      waiting.set(id, null);
      void write([[id, null]]);
    },
  };
}
