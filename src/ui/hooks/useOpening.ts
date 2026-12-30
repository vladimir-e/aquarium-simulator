import { useEffect, useState } from 'react';
import type { SimulationState } from '../../simulation/index.js';
import { createLog } from '../../simulation/core/logging.js';
import type { PresetId } from '../../presets/authoring.js';
import { usePersistence, type PersistedSimulation } from '../persistence/index.js';

/** What a reader with no tank of their own opens on. */
const FIRST_PRESET: PresetId = 'community';

/** The tank a run starts from. */
export interface Opening {
  preset: PresetId;
  state: SimulationState;
  /** Picked up from the last visit, rather than opened off its preset just now. */
  resumed: boolean;
}

/** A preset's tank as it was grown. The grown tanks are a chunk of their own, fetched the first time one is opened. */
export async function openTank(preset: PresetId): Promise<SimulationState> {
  const { openPreset } = await import('../../presets/index.js');
  return openPreset(preset).state;
}

export function resume({ currentPreset, ...saved }: PersistedSimulation): Opening {
  return {
    preset: currentPreset,
    state: { ...saved, logs: [createLog(saved.tick, 'simulation', 'info', 'Session restored')] },
    resumed: true,
  };
}

/** The tank left standing at the last visit, or the first preset; null while that is on its way. */
export function useOpening(): Opening | null {
  const { initialSimulation } = usePersistence();
  const [opening, setOpening] = useState(() => initialSimulation && resume(initialSimulation));

  useEffect(() => {
    if (opening !== null) return;
    openTank(FIRST_PRESET).then(
      (state) => setOpening({ preset: FIRST_PRESET, state, resumed: false }),
      (error: unknown) =>
        setOpening(() => {
          throw error;
        })
    );
  }, [opening]);

  return opening;
}
