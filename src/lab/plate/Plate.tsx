import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Maximize2 } from 'lucide-react';
import { isPowered, toFahrenheit } from '../../index.js';
import type { PresetId } from '../../presets/index.js';
import type { WaterChange } from '../hands/care.js';
import { HANDS } from '../hands/index.js';
import { gaugeOf, type GaugeId } from '../bands/gauges.js';
import { fittedTo } from '../hands/fitted.js';
import { findingOf, type Finding as Found } from '../lenses/finding.js';
import { lensOf, type LensId } from '../lenses/lenses.js';
import { useHeld, useStill } from '../page/held.js';
import { FaultLine, FaultPanel } from '../page/Fault.js';
import { Index } from '../page/Index.js';
import { Page } from '../page/Page.js';
import { headOf, isSpecies, placeOf, placeOfLeader, type Place } from '../page/places.js';
import { measureIn, painter, ringer } from '../lenses/paint.js';
import { pictureOf, type Measure, type Picture, type PlacedLeader } from '../lenses/picture.js';
import { ROW_OF_CHIPS, chipsFor, conditionGauge, speciesHeld } from '../lenses/species.js';
import { lampLit, layScene } from '../scene/scene.js';
import { TankView } from '../scene/TankView.js';
import { NAMES } from '../shelf/captions.js';
import { useLab } from '../tank/context.js';
import { clockTime } from '../figures.js';
import { showsNight } from '../tank/lab.js';
import { freshTank } from '../grow/fresh.js';
import { layHand, type Laid } from '../tank/tank.js';
import type { LabTank, Reach } from '../terms.js';
import { ActBand } from './ActBand.js';
import { Bar } from './Bar.js';
import { Finding } from './Finding.js';
import { Hands } from './Hands.js';
import { KeeperLine } from './KeeperLine.js';
import { LensGlass } from './LensGlass.js';
import { DevicesBand, KeeperBand, VerbsBand } from './ListBands.js';
import { Recorder } from './Recorder.js';
import { SpeciesChips } from './SpeciesChips.js';
import { CORNER_ROOM, CORNER_SCALE, PICTURE, ROOM, plateShot } from './shot.js';
import { Waterline } from './Waterline.js';
import { useFlight, useMoving } from './useFlight.js';
import { useFocus } from './useFocus.js';
import { useGoing } from './useGoing.js';
import '../page/page.css';
import './plate.css';
import './hands.css';
import './lens.css';
import './going.css';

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

/** The large tank with its systems under it; and gone in at the place `asked` for, the same tank in the corner with the page beside it. An act is done on the large one, whichever it was asked for from. */
export function Plate({ id, asked }: { id: PresetId; asked: Place | null }): ReactElement {
  const { pause, show, act, dismiss, reach: hold } = useLab((lab) => lab);
  const kept = useLab((lab) => lab.tanks[id]);
  const band = useLab((lab) => lab.band);
  const opening = useLab(({ running }) => running?.kind === 'open');
  const isRunning = useLab(({ running }) => running !== null);
  const nightShows = useLab(({ running, speed }) => showsNight(running, speed));
  const unsaved = useLab((lab) => lab.unsaved);
  const failed = useLab((lab) => lab.failed === id);
  const now = kept ?? freshTank(id);
  const isHere = (there: Place): boolean => !isSpecies(there) || speciesHeld(now).some(({ species }) => species === there);
  const { page, isLaidOut, at, isAtHead, place, goIn, goOut, onReach } = useGoing(id, asked, isHere, (lens) => headOf(lens, now), band === null);
  const isIn = place !== null && band === null;
  const isMoving = useMoving(isIn);
  const isAway = isIn === isMoving;
  const tank = useStill(now, isMoving);
  const main = useRef<HTMLElement>(null);
  const { lens, finding } = useFollowed(tank);
  const ready = !opening;
  const reach = band?.shows === 'act' ? band.reach : null;
  const laid = useMemo((): Laid => (reach ? layHand(tank, reach) : { after: tank, faults: [] }), [tank, reach]);
  const { after } = laid;
  const change = reach?.hand === 'waterChange' ? (reach.settings as WaterChange) : null;
  const line = useMemo((): WaterChange | null => {
    if (change) return change;
    const start = HANDS.waterChange.start(tank.state, tank.keeper);
    return reach || !ready || isIn || typeof start === 'string' ? null : { ...(start as WaterChange), share: 0 };
  }, [change, reach, ready, isIn, tank]);

  useEffect(
    () => (): void => {
      pause();
      show(null);
    },
    [pause, show]
  );

  useEffect(() => {
    if (!band && !isIn) return undefined;
    const leave = ({ key }: KeyboardEvent): void => {
      if (key !== 'Escape') return;
      if (band) show(null);
      else goOut();
    };
    window.addEventListener('keydown', leave);
    return (): void => window.removeEventListener('keydown', leave);
  }, [band, isIn, show, goOut]);

  const { state, hour } = change ? tank : after;
  const shot = useMemo(() => plateShot(state.tank.capacity), [state.tank.capacity]);
  const fitted = useMemo(() => fittedTo(id, tank), [id, tank]);
  const dark = nightShows && isPowered(state.equipment.light) && !lampLit({ ...state, tick: tank.state.tick });

  const measure = useMeasure();
  const ringed = isIn && at !== null && isSpecies(at) ? at : null;
  const picture = useMemo(
    () => (reach || ringed ? null : pictureOf({ lens: lensOf(lens), tank, scene: layScene(tank.state, fitted, tank.hour), shot, room: isIn ? CORNER_ROOM : ROOM, measure })),
    [reach, ringed, lens, tank, fitted, shot, isIn, measure]
  );
  const over = useMemo(() => (ringed ? ringer(ringed, layScene(tank.state, fitted, tank.hour), CORNER_SCALE) : picture && painter(picture)), [ringed, tank, fitted, picture]);
  const glasses = { large: useHeld<Picture | null>(isIn ? null : picture, !isIn), corner: useHeld<Picture | null>(isIn ? picture : null, isIn) };

  const seen = useHeld({ tank, lens, finding }, !isIn);
  const chips = useMemo(() => chipsFor(speciesHeld(seen.tank)), [seen.tank]);
  const hadSystems = useRef(!isIn && !band);
  const hasSystems = band === null && (!isIn || hadSystems.current);
  useFocus(main, isIn, place !== null, isAway, isLaidOut);
  useFlight(main, isIn, hasSystems && hadSystems.current !== false);
  useEffect(() => {
    hadSystems.current = hasSystems;
  });

  const placeOfFinding = ({ at: found, lens: of }: Found): Place => found?.species ?? (found ? placeOf(found.gauge, tank.state) : headOf(of ?? seen.lens, tank));

  const read = useDeferredValue(useStill(useHeld(tank, isIn), isMoving));
  const goAt = useCallback((there: Place): void => goIn(there), [goIn]);
  const onAct = useCallback((asked: Reach, from: Place): void => hold(asked, isSpecies(from) ? conditionGauge(tank.state, from) : gaugeOf(from)), [hold, tank.state]);
  const faultsLead = { tank, onGo: goAt, onDismiss: (): void => dismiss(id) };
  const glassOf = { onVessel: (gauge: GaugeId): void => goIn(placeOf(gauge, tank.state)), onLeader: (leader: PlacedLeader): void => goIn(placeOfLeader(leader)) };

  return (
    <main ref={main} tabIndex={-1} className="plate" data-in={isIn || undefined} data-left={(place !== null && band !== null) || undefined} data-night={dark || undefined} data-band={band?.shows} data-fault={tank.faults.length > 0 || undefined}>
      <div className="backdrop day" />
      <div className="backdrop night" />
      <div className="camera" onClick={isIn ? ({ target }): void => void ((target as HTMLElement).closest('[role=button]') ?? goOut()) : undefined}>
        <TankView state={state} fitted={fitted} hour={hour} shot={shot} {...PICTURE} footing="bench" dark={dark} {...(over && { over })} {...(!isIn && !band && ready && { onPick: goAt })} label={NAMES[id]} />
        <div className="large">{glasses.large && <LensGlass picture={glasses.large} name={lensOf(seen.lens).name} {...glassOf} />}</div>
        <div className="corner">{glasses.corner && <LensGlass picture={glasses.corner} name={lensOf(lens).name} isBare scale={CORNER_ROOM.scale} {...glassOf} />}</div>
      </div>
      {line && !isMoving && (
        <Waterline state={state} shot={shot} {...PICTURE} share={line.share} isHeld={change !== null} onDrag={(share) => hold({ hand: 'waterChange', settings: { ...line, share } })} />
      )}
      <Bar id={id} state={tank.state} ready={ready} />
      <button className="whole-tank" onClick={goOut}>
        <Maximize2 size={17} strokeWidth={1.7} />
        Whole tank
      </button>
      <KeeperLine tank={tank} ready={ready} />
      {unsaved && (
        <p className="unsaved" role="status">
          This browser is not saving the tank. It is gone once you close the page.
        </p>
      )}
      <div className="finding">
        {!failed && !change && <Finding finding={seen.finding} into={lensOf(seen.finding.lens ?? seen.lens).name} isBrief={tank.faults.length > 0} onGo={() => goIn(placeOfFinding(seen.finding))} />}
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
              What goes out takes its share of everything dissolved in it. Tap water comes in at {toFahrenheit(tank.state.environment.tapWaterTemperature).toFixed(0)} °F.
            </p>
          </>
        )}
        <FaultPanel {...faultsLead} />
      </div>
      {reach && <ActBand key={reach.hand} tank={tank} laid={laid} reach={reach} heldFor={band?.shows === 'act' ? band.gauge : undefined} onAct={() => act(id, reach)} />}
      {band?.shows === 'verbs' && <VerbsBand id={id} tank={tank} />}
      {band?.shows === 'devices' && <DevicesBand id={id} tank={tank} />}
      {band?.shows === 'keeper' && <KeeperBand id={id} tank={tank} />}
      {hasSystems && (
        <div className="systems">
          <div className="band">
            <SpeciesChips chips={chips} onGo={goAt} />
            <Recorder id={id} tank={seen.tank} followed={seen.lens} rowHeight={chips.length > ROW_OF_CHIPS ? SHORT_ROW : chips.length === 0 ? TALL_ROW : ROW} onGo={goAt} />
          </div>
          <Hands id={id} tank={seen.tank} ready={ready} isLive={!isIn} onGo={goAt} />
        </div>
      )}
      {(isIn || isLaidOut) && <Index tank={read} lens={lens} at={at} onGo={goIn} />}
      {isIn && <FaultLine {...faultsLead} at={at} />}
      {isLaidOut && (
        <Page ref={page} tank={read} isAway={isAway} isOpen={isIn && !isMoving} isRunning={isRunning} opensAt={at} opensAtHead={isAtHead} onReach={onReach} onGo={goAt} onAct={onAct} />
      )}
    </main>
  );
}
