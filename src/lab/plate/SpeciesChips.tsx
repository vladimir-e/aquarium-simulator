import { memo, type ReactElement } from 'react';
import { isOut } from '../bands/bands.js';
import { proportion, type Species } from '../draw/catalogue.js';
import { Portrait } from '../page/Portrait.js';
import { ROW_OF_CHIPS, type Counted } from '../lenses/species.js';

const HEIGHT = 36;
const NARROWEST = 32;

const SAYS = { watch: 'not doing well', alert: 'in danger of dying' } as const;

export const SpeciesChips = memo(function SpeciesChips({ chips, onGo }: { chips: Counted[]; onGo: (species: Species) => void }): ReactElement | null {
  if (chips.length === 0) return null;
  const crowded = chips.length > ROW_OF_CHIPS;
  const widest = crowded ? 34 : 44;
  return (
    <ul className="chips" aria-label="What lives here" data-rows={crowded ? 2 : 1} data-few={chips.length < 5 || undefined} style={{ ['--across' as string]: Math.ceil(chips.length / 2) }}>
      {chips.map(({ species, count, name, severity }) => (
        <li key={species}>
          <button onClick={() => onGo(species)}>
            <Portrait species={species} width={Math.max(NARROWEST, Math.min(widest, HEIGHT * proportion(species)))} height={HEIGHT} />
            <span>
              <b className="figure">{count}</b>
              <span className="label">{name}</span>
            </span>
            {isOut(severity) && <i className="stain" data-severity={severity} role="img" aria-label={SAYS[severity]} />}
          </button>
        </li>
      ))}
    </ul>
  );
});
