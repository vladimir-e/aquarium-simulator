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

  const write = async (): Promise<void> => {
    clearTimeout(due);
    due = undefined;
    if (waiting.size === 0) return;
    const asked = [...waiting];
    const written = await Promise.allSettled(asked.map(([id, tank]) => writeOne(id, tank)));
    const fails = written.some(({ status }) => status === 'rejected');
    const isKept = asked.some(([, tank]) => tank !== null);
    if (fails !== isFailing && (fails || isKept)) onChange((isFailing = fails));
    if (waiting.size > 0) due ??= setTimeout(() => void write(), fails ? TRY_AGAIN_MS : WRITE_EVERY_MS);
  };
  window.addEventListener('pagehide', () => void write());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void write();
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
      due ??= setTimeout(() => void write(), WRITE_EVERY_MS);
    },
    forget: (id): void => {
      waiting.set(id, null);
      void write();
    },
  };
}
