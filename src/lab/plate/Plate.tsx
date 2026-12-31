import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import type { PresetId } from '../../presets/index.js';
import type { WaterChange } from '../hands/care.js';
import { HANDS } from '../hands/index.js';
import { fittedTo } from '../hands/record.js';
import { findingOf, type Finding as Found } from '../lenses/finding.js';
import { lensOf, type LensId } from '../lenses/lenses.js';
import { measureIn, painter } from '../lenses/paint.js';
import { pictureOf, type Measure } from '../lenses/picture.js';
import { ROW_OF_CHIPS, chipsFor, speciesHeld } from '../lenses/species.js';
import { lampLit, layScene } from '../scene/scene.js';
import { TankView } from '../scene/TankView.js';
import { NAMES } from '../shelf/captions.js';
import { useLab } from '../tank/context.js';
import { clockTime, fahrenheit } from '../figures.js';
import { showsNight } from '../tank/lab.js';
import { freshTank } from '../grow/fresh.js';
import { handled } from '../tank/tank.js';
import type { LabTank } from '../terms.js';
import { ActBand } from './ActBand.js';
import { Bar } from './Bar.js';
import { Finding } from './Finding.js';
import { Hands } from './Hands.js';
import { KeeperLine } from './KeeperLine.js';
import { LensGlass } from './LensGlass.js';
import { DevicesBand, KeeperBand, VerbsBand } from './ListBands.js';
import { Recorder } from './Recorder.js';
import { SpeciesChips } from './SpeciesChips.js';
import { PICTURE, ROOM, plateShot } from './shot.js';
import { Waterline } from './Waterline.js';
import './plate.css';
import './hands.css';
import './lens.css';

/** Pixels to a row of the recorder, under one row of chips, under two and under none. */
const ROW = 35;
const SHORT_ROW = 26.5;
const TALL_ROW = 42;

/** The overlay's type measured: again once its fonts have come. */
function useMeasure(): Measure {
  const fresh = (): Measure => measureIn(document.createElement('canvas').getContext('2d')!);
  const [measure, setMeasure] = useState<Measure>(fresh);
  useEffect(() => {
    let isGone = false;
    void document.fonts.ready.then(() => {
      if (!isGone) setMeasure(fresh);
    });
    return (): void => {
      isGone = true;
    };
  }, []);
  return measure;
}

/** The lens on the tank and what it finds: the one the reader picked, or else that of what is most wrong, which waits for the clock to stop before it moves. */
function useFollowed(tank: LabTank): { lens: LensId; finding: Found } {
  const picked = useLab((lab) => lab.lens);
  const isRunning = useLab(({ running }) => running !== null);
  const most = useMemo(() => findingOf(tank), [tank]);
  const led = useRef<LensId>(most.lens ?? 'cycle');
  if (!isRunning && most.lens) led.current = most.lens;
  const lens = picked ?? led.current;
  const isMost = picked === null && (most.lens === null || most.lens === lens);
  const finding = useMemo(() => (isMost ? most : findingOf(tank, lens)), [isMost, most, tank, lens]);
  return { lens, finding };
}

export function Plate({ id }: { id: PresetId }): ReactElement {
  const { pause, show, act, reach: hold } = useLab((lab) => lab);
  const kept = useLab((lab) => lab.tanks[id]);
  const band = useLab((lab) => lab.band);
  const opening = useLab(({ running }) => running?.kind === 'open');
  const nightShows = useLab(({ running, speed }) => showsNight(running, speed));
  const unsaved = useLab((lab) => lab.unsaved);
  const failed = useLab((lab) => lab.failed === id);
  const tank = kept ?? freshTank(id);
  const { lens, finding } = useFollowed(tank);
  const ready = !opening;
  const reach = band?.shows === 'act' ? band.reach : null;
  const after = useMemo(() => (reach ? handled(tank, reach) : tank), [tank, reach]);
  const change = reach?.hand === 'waterChange' ? (reach.settings as WaterChange) : null;
  const line = useMemo((): WaterChange | null => {
    if (change) return change;
    const start = HANDS.waterChange.start(tank.state, tank.keeper);
    return reach || !ready || typeof start === 'string' ? null : { ...(start as WaterChange), share: 0 };
  }, [change, reach, ready, tank]);

  useEffect(
    () => (): void => {
      pause();
      show(null);
    },
    [pause, show]
  );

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
  const dark = nightShows && state.equipment.light.enabled && !lampLit({ ...state, tick: tank.state.tick });

  const chips = useMemo(() => chipsFor(speciesHeld(tank)), [tank]);
  const measure = useMeasure();
  const picture = useMemo(
    () => (reach ? null : pictureOf({ lens: lensOf(lens), tank, scene: layScene(tank.state, fitted), shot, room: ROOM, measure })),
    [reach, lens, tank, fitted, shot, measure]
  );
  const over = useMemo(() => picture && painter(picture), [picture]);

  return (
    <main className="plate" data-night={dark || undefined} data-band={band?.shows}>
      <div className="backdrop day" />
      <div className="backdrop night" />
      <TankView state={state} fitted={fitted} shot={shot} {...PICTURE} footing="bench" dark={dark} {...(over && { over })} label={NAMES[id]} />
      {picture && <LensGlass picture={picture} name={lensOf(lens).name} />}
      {line && (
        <Waterline state={state} shot={shot} {...PICTURE} share={line.share} isHeld={change !== null} onDrag={(share) => hold({ hand: 'waterChange', settings: { ...line, share } })} />
      )}
      <Bar id={id} state={tank.state} ready={ready} />
      <KeeperLine tank={tank} ready={ready} />
      {unsaved && (
        <p className="unsaved" role="status">
          This browser is not saving the tank. It is gone once you close the page.
        </p>
      )}
      <div className="finding">
        {!failed && !change && <Finding finding={finding} />}
        {failed && !change && (
          <div role="alert">
            <h1>Time stopped here</h1>
            <p>
              The next hour did not run. The tank is as it was at {clockTime(tank.state)}, and nothing is lost. Press play to try again.
            </p>
          </div>
        )}
        {change && (
          <>
            <h1>Drag the waterline down</h1>
            <p>
              What goes out takes its share of everything dissolved in it. Tap water comes in at {fahrenheit(tank.state.environment.tapWaterTemperature).toFixed(0)} °F.
            </p>
          </>
        )}
      </div>
      {reach ? (
        <ActBand key={reach.hand} tank={tank} after={after} reach={reach} heldFor={band?.shows === 'act' ? band.gauge : undefined} onAct={() => act(id, reach)} />
      ) : band?.shows === 'verbs' ? (
        <VerbsBand id={id} tank={tank} />
      ) : band?.shows === 'devices' ? (
        <DevicesBand id={id} tank={tank} />
      ) : band?.shows === 'keeper' ? (
        <KeeperBand id={id} tank={tank} />
      ) : (
        <>
          <div className="band">
            <SpeciesChips chips={chips} />
            <Recorder id={id} tank={tank} followed={lens} rowHeight={chips.length > ROW_OF_CHIPS ? SHORT_ROW : chips.length === 0 ? TALL_ROW : ROW} />
          </div>
          <Hands id={id} tank={tank} ready={ready} />
        </>
      )}
    </main>
  );
}
