import { ChevronDown, Pause, Play, SkipForward } from 'lucide-react';
import type { ReactElement } from 'react';
import { Link } from 'wouter';
import { getHourOfDay, type SimulationState } from '../../index.js';
import type { PresetId } from '../../presets/index.js';
import { NAMES } from '../shelf/captions.js';
import { useLab } from '../tank/context.js';
import { age, clockTime, day, gallons } from '../figures.js';
import { SPEEDS, type Speed } from '../tank/lab.js';
import { Mark } from '../theme/Mark.js';
import { Dial } from './Dial.js';

const SPEED_NAMES: Record<Speed, readonly [short: string, long: string]> = {
  1: ['1 h', 'One hour a second'],
  6: ['6 h', 'Six hours a second'],
  24: ['1 d', 'One day a second'],
};

export function Bar({ id, state, ready }: { id: PresetId; state: SimulationState; ready: boolean }): ReactElement {
  const { play, pause, step, setSpeed, speed } = useLab((lab) => lab);
  const going = useLab(({ running }) => running?.kind === 'play' || running?.kind === 'forward');
  const old = age(state.tick);
  return (
    <header className="bar">
      <span className="maker">
        <Mark />
        <i className="rule" />
      </span>
      <Link href="/" className="tank-name" aria-label={`${NAMES[id]}, back to the shelf`}>
        <b>{NAMES[id]}</b>
        <span>
          {gallons(state.tank.capacity)}, {old === 'new' ? old : `${old} old`}
        </span>
        <ChevronDown size={18} strokeWidth={1.6} />
      </Link>
      <div className="clock figure">
        <Dial hour={getHourOfDay(state)} light={state.equipment.light} />
        <b>Day {day(state)}</b>
        <span>{clockTime(state)}</span>
      </div>
      <div className="transport">
        <button className="step" aria-label="Step one hour" disabled={!ready || going} onClick={() => void step(id)}>
          <SkipForward size={20} strokeWidth={1.6} />
        </button>
        <button className="play" aria-label={going ? 'Pause' : 'Play'} disabled={!ready} onClick={() => (going ? pause() : void play(id))}>
          {going ? <Pause size={20} strokeWidth={0} fill="currentColor" /> : <Play size={20} strokeWidth={0} fill="currentColor" />}
        </button>
        <div className="speeds" role="group" aria-label="Speed">
          {SPEEDS.map((each) => (
            <button key={each} aria-label={SPEED_NAMES[each][1]} aria-pressed={each === speed} onClick={() => setSpeed(each)}>
              {SPEED_NAMES[each][0]}
            </button>
          ))}
        </div>
      </div>
    </header>
  );
}
