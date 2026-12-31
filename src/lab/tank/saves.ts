import { createStore, del, getMany, set } from 'idb-keyval';
import { PRESETS, type PresetId } from '../../presets/index.js';
import { fromSave, toSave, type LabTank, type SavedTank } from './tank.js';

export type SavedTanks = Partial<Record<PresetId, LabTank>>;

export interface Saves {
  load: () => Promise<SavedTanks>;
  keep: (id: PresetId, tank: LabTank) => void;
  forget: (id: PresetId) => void;
}

/** A playing tank changes several times a second; what is written is where it stands about once in one. */
const WRITE_EVERY_MS = 1000;

/** A full or closed store costs the reader the reload, never the tank in front of them. */
const notKept = (): void => undefined;

export function browserSaves(): Saves {
  const store = createStore('aquarium-lab', 'tanks');
  const waiting = new Map<PresetId, LabTank>();
  let due: ReturnType<typeof setTimeout> | undefined;

  const write = (): void => {
    clearTimeout(due);
    due = undefined;
    for (const [id, tank] of waiting) set(id, toSave(tank), store).catch(notKept);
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
      del(id, store).catch(notKept);
    },
  };
}
