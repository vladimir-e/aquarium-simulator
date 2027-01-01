import { Minus, Plus } from 'lucide-react';
import type { ReactElement } from 'react';
import type { Control } from '../hands/hand.js';
import { Portrait } from '../page/Portrait.js';

const within = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

export function Controls({ controls, onSet }: { controls: Control<object>[]; onSet: (settings: object) => void }): ReactElement {
  return (
    <div className="controls">
      {controls.map((control) => {
        const { label } = control;
        switch (control.kind) {
          case 'amount': {
            const { value, min, max, step, says, to } = control;
            const along = `${((within(value, min, max) - min) / (max - min)) * 100}%`;
            return (
              <label key={label} className="amount">
                <span className="label">{label}</span>
                <input
                  type="range"
                  aria-label={label}
                  aria-valuetext={says}
                  {...{ min, max, step }}
                  value={value}
                  style={{ ['--along' as string]: along }}
                  onChange={({ target }) => onSet(to(Number(target.value)))}
                />
                <b className="figure">{says}</b>
              </label>
            );
          }
          case 'count': {
            const { value, min, max, to } = control;
            return (
              <div key={label} className="count" role="group" aria-label={label}>
                <span className="label">{label}</span>
                <button aria-label="One fewer" disabled={value <= min} onClick={() => onSet(to(value - 1))}>
                  <Minus size={18} strokeWidth={2} />
                </button>
                <b className="figure" aria-live="polite">
                  {value}
                </b>
                <button aria-label="One more" disabled={value >= max} onClick={() => onSet(to(value + 1))}>
                  <Plus size={18} strokeWidth={2} />
                </button>
              </div>
            );
          }
          case 'pick': {
            const pictured = control.options.some(({ species }) => species);
            return (
              <div key={label} className={pictured ? 'pick pictured' : 'pick'} role="group" aria-label={label}>
                {!pictured && <span className="label">{label}</span>}
                <div>
                  {control.options.map(({ label: name, species, chosen, to }) => (
                    <button key={name} aria-pressed={chosen} onClick={() => onSet(to)}>
                      {species && <Portrait species={species} width={36} height={24} />}
                      <span>{name}</span>
                    </button>
                  ))}
                </div>
              </div>
            );
          }
        }
      })}
    </div>
  );
}
