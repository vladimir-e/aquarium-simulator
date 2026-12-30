import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { SimulationState } from '../../simulation/index.js';
import { presetOf, type PresetId } from '../../presets/authoring.js';
import { presetLoadMessage } from '../build/index.js';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';

export interface PresetLoad {
  current: PresetId;
  /** Ask to open a preset. Asking for the one already open puts it back as it was opened. */
  request: (id: PresetId) => void;
}

const PresetLoadContext = createContext<PresetLoad | null>(null);

/**
 * The preset selector sits in the top bar and the preset picker sits on Setup;
 * both come through here, so a load is confirmed once, in one wording, wherever
 * it was asked for.
 */
export function PresetLoadProvider({
  current,
  state,
  untouched,
  onLoad,
  children,
}: {
  current: PresetId;
  state: SimulationState;
  /** The tank stands as its preset opened it, so opening another costs nothing to ask about. */
  untouched: boolean;
  onLoad: (id: PresetId) => void;
  children: React.ReactNode;
}): React.JSX.Element {
  const [pending, setPending] = useState<PresetId | null>(null);

  const request = useCallback(
    (id: PresetId) => {
      if (untouched) onLoad(id);
      else setPending(id);
    },
    [untouched, onLoad]
  );
  const value = useMemo<PresetLoad>(() => ({ current, request }), [current, request]);

  return (
    <PresetLoadContext.Provider value={value}>
      {children}
      <ConfirmDialog
        isOpen={pending !== null}
        title="Open a preset?"
        message={pending === null ? '' : presetLoadMessage(presetOf(pending), state)}
        confirmLabel="Open"
        onConfirm={() => {
          if (pending !== null) onLoad(pending);
          setPending(null);
        }}
        onCancel={() => setPending(null)}
      />
    </PresetLoadContext.Provider>
  );
}

export function usePresetLoad(): PresetLoad {
  const value = useContext(PresetLoadContext);
  if (!value) {
    throw new Error('usePresetLoad must be used inside a PresetLoadProvider');
  }
  return value;
}
