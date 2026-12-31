import { useMemo, type ReactElement } from 'react';
import type { SimulationState } from '../../index.js';
import { Portrait } from './Portrait.js';
import { ROW_OF_CHIPS, chipsFor, speciesHeld } from './species.js';

export function SpeciesChips({ state }: { state: SimulationState }): ReactElement | null {
  const chips = useMemo(() => chipsFor(speciesHeld(state)), [state]);
  if (chips.length === 0) return null;
  const crowded = chips.length > ROW_OF_CHIPS;
  return (
    <ul className="chips" aria-label="What lives here" data-rows={crowded ? 2 : 1}>
      {chips.map(({ species, count, name }) => (
        <li key={species}>
          <Portrait species={species} width={species === 'angelfish' ? 32 : crowded ? 34 : 44} height={36} />
          <span>
            <b className="figure">{count}</b>
            <span className="label">{name}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
