import { useEffect, useMemo, type ReactElement } from 'react';
import type { PresetId } from '../../presets/index.js';
import type { WaterChange } from '../hands/care.js';
import { HANDS } from '../hands/index.js';
import { fittedTo } from '../hands/record.js';
import { lampLit } from '../scene/scene.js';
import { TankView } from '../scene/TankView.js';
import { CAPTIONS } from '../shelf/captions.js';
import { useLab } from '../tank/context.js';
import { clockTime, fahrenheit } from '../figures.js';
import { showsNight } from '../tank/lab.js';
import { freshTank, handled } from '../tank/tank.js';
import { ActBand } from './ActBand.js';
import { Bar } from './Bar.js';
import { Hands } from './Hands.js';
import { KeeperLine } from './KeeperLine.js';
import { DevicesBand, KeeperBand, VerbsBand } from './ListBands.js';
import { Recorder } from './Recorder.js';
import { SpeciesChips } from './SpeciesChips.js';
import { PICTURE, plateShot } from './shot.js';
import { Waterline } from './Waterline.js';
import './plate.css';
import './hands.css';

export function Plate({ id }: { id: PresetId }): ReactElement {
  const { open, pause, show, act, reach: hold } = useLab((lab) => lab);
  const kept = useLab((lab) => lab.tanks[id]);
  const band = useLab((lab) => lab.band);
  const opening = useLab(({ running }) => running?.kind === 'open');
  const nightShows = useLab(({ running, speed }) => showsNight(running, speed));
  const unsaved = useLab((lab) => lab.unsaved);
  const failed = useLab((lab) => lab.failed === id);
  const grown = useMemo(() => freshTank(id), [id]);
  const tank = kept ?? grown;
  const ready = kept !== undefined && !opening;
  const reach = band?.shows === 'act' ? band.reach : null;
  const after = useMemo(() => (reach ? handled(tank, reach) : tank), [tank, reach]);
  const change = reach?.hand === 'waterChange' ? (reach.settings as WaterChange) : null;
  const line = useMemo((): WaterChange | null => {
    if (change) return change;
    const start = HANDS.waterChange.start(tank.state, tank.keeper);
    return reach || !ready || typeof start === 'string' ? null : { ...(start as WaterChange), share: 0 };
  }, [change, reach, ready, tank]);

  useEffect(() => {
    void open(id);
    return (): void => {
      pause();
      show(null);
    };
  }, [id, open, pause, show]);

  useEffect(() => {
    if (!band) return undefined;
    const leave = ({ key }: KeyboardEvent): void => {
      if (key === 'Escape') show(null);
    };
    window.addEventListener('keydown', leave);
    return (): void => window.removeEventListener('keydown', leave);
  }, [band, show]);

  const { state } = change ? tank : after;
  const shot = useMemo(() => plateShot(state.tank.capacity), [state.tank.capacity]);
  const fitted = useMemo(() => fittedTo(id, tank), [id, tank]);
  const dark = kept !== undefined && nightShows && state.equipment.light.enabled && !lampLit({ ...state, tick: tank.state.tick });

  return (
    <main className="plate" data-night={dark || undefined} data-band={band?.shows}>
      <div className="backdrop day" />
      <div className="backdrop night" />
      <TankView state={state} fitted={fitted} shot={shot} {...PICTURE} footing="bench" dark={dark} label={CAPTIONS[id].name} />
      {line && (
        <Waterline state={state} shot={shot} {...PICTURE} share={line.share} isHeld={change !== null} onDrag={(share) => hold({ hand: 'waterChange', settings: { ...line, share } })} />
      )}
      <Bar id={id} state={tank.state} ready={ready} />
      <KeeperLine tank={tank} ready={ready} />
      {unsaved && (
        <p className="unsaved" role="status">
          This browser is not saving the tank. It lasts until you close the page.
        </p>
      )}
      <div className="finding">
        {failed && !reach && (
          <div role="alert">
            <h1>Time stopped here</h1>
            <p>
              {kept
                ? `What comes next could not be worked out. The tank stands as it did at ${clockTime(tank.state)}, and nothing is lost. Press play to try again.`
                : 'This tank could not be brought to the afternoon. Nothing is lost.'}
            </p>
            {!kept && <button onClick={() => void open(id)}>Try again</button>}
          </div>
        )}
        {change && (
          <>
            <h1>Drag the waterline down</h1>
            <p>
              What goes out takes its share of everything dissolved with it. Tap water comes in at {fahrenheit(tank.state.environment.tapWaterTemperature).toFixed(0)} °F.
            </p>
          </>
        )}
      </div>
      {reach ? (
        <ActBand key={reach.hand} tank={tank} after={after} reach={reach} onAct={() => act(id, reach)} />
      ) : band?.shows === 'verbs' ? (
        <VerbsBand id={id} tank={tank} />
      ) : band?.shows === 'devices' ? (
        <DevicesBand id={id} tank={tank} />
      ) : band?.shows === 'keeper' ? (
        <KeeperBand id={id} tank={tank} />
      ) : (
        <>
          <div className="band">
            <SpeciesChips state={tank.state} />
            <Recorder id={id} />
          </div>
          <Hands id={id} tank={tank} ready={ready} />
        </>
      )}
    </main>
  );
}
