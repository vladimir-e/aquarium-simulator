import { createStore, del, getMany, set } from 'idb-keyval';
import { PRESETS, type PresetId } from '../../presets/index.js';
import type { LabTank } from '../terms.js';
import { fromSave, toSave, type SavedTank } from './tank.js';

export type SavedTanks = Partial<Record<PresetId, LabTank>>;

export interface Saves {
  load: () => Promise<SavedTanks>;
  keep: (id: PresetId, tank: LabTank) => void;
  forget: (id: PresetId) => void;
}

/** A playing tank changes several times a second; what is written is where it stands about once in one. */
const WRITE_EVERY_MS = 1000;

/** A full or closed store costs the reader the reload, never the tank in front of them. `onChange` is told when what is written starts failing, and when it takes again. */
export function browserSaves(onChange: (unsaved: boolean) => void): Saves {
  const store = createStore('aquarium-lab', 'tanks');
  const waiting = new Map<PresetId, LabTank>();
  let due: ReturnType<typeof setTimeout> | undefined;

  let failing = false;
  const settle = (written: Promise<unknown>): void => {
    const tell = (fails: boolean): void => {
      if (fails !== failing) onChange((failing = fails));
    };
    written.then(
      () => tell(false),
      () => tell(true)
    );
  };

  const write = (): void => {
    clearTimeout(due);
    due = undefined;
    settle(Promise.all([...waiting].map(([id, tank]) => set(id, toSave(tank), store))));
    waiting.clear();
  };
  window.addEventListener('pagehide', write);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') write();
  });

  return {
    load: async (): Promise<SavedTanks> => {
      const ids = PRESETS.map(({ id }) => id);
      const saved = await getMany<SavedTank | undefined>(ids, store);
      return Object.fromEntries(
        ids.flatMap((id, i) => {
          const tank = fromSave(saved[i]);
          return tank ? [[id, tank]] : [];
        })
      );
    },
    keep: (id, tank): void => {
      waiting.set(id, tank);
      due ??= setTimeout(write, WRITE_EVERY_MS);
    },
    forget: (id): void => {
      waiting.delete(id);
      settle(del(id, store));
    },
  };
}
