import { useEffect, useState } from 'react';
import type { PresetId } from '../../presets/index.js';
import type { LabTank } from '../terms.js';
import { openFresh, openedFresh } from '../grow/fresh.js';

/** A preset with its record, loaded the first time it is asked for: null on its way, `lost` where it did not come. */
export function useFresh(id: PresetId): LabTank | 'lost' | null {
  const [isLost, setLost] = useState(false);
  const [, setOpen] = useState(false);
  const tank = openedFresh(id);
  useEffect(() => {
    if (tank) return undefined;
    let isGone = false;
    openFresh(id).then(
      () => !isGone && setOpen(true),
      () => !isGone && setLost(true)
    );
    return (): void => {
      isGone = true;
    };
  }, [id, tank]);
  return tank ?? (isLost ? 'lost' : null);
}
