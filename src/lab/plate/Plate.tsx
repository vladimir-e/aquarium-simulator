import { useEffect, useMemo, type ReactElement } from 'react';
import type { PresetId } from '../../presets/index.js';
import { lampLit } from '../scene/scene.js';
import { TankView } from '../scene/TankView.js';
import { CAPTIONS } from '../shelf/captions.js';
import { useLab } from '../tank/context.js';
import { showsNight } from '../tank/lab.js';
import { freshTank } from '../tank/tank.js';
import { Bar } from './Bar.js';
import { Recorder } from './Recorder.js';
import { SpeciesChips } from './SpeciesChips.js';
import { PICTURE, plateShot } from './shot.js';
import './plate.css';

/** One tank, large and alive, with everything read off it and done to it in the band beneath. */
export function Plate({ id }: { id: PresetId }): ReactElement {
  const open = useLab((lab) => lab.open);
  const pause = useLab((lab) => lab.pause);
  const tank = useLab((lab) => lab.tanks[id]);
  const nightShows = useLab(({ running, speed }) => showsNight(running, speed));
  const grown = useMemo(() => freshTank(id), [id]);
  const { state } = tank ?? grown;

  useEffect(() => {
    void open(id);
    return pause;
  }, [id, open, pause]);

  const shot = useMemo(() => plateShot(state.tank.capacity), [state.tank.capacity]);
  const dark = tank !== undefined && nightShows && state.equipment.light.enabled && !lampLit(state);

  return (
    <main className="plate" data-night={dark || undefined}>
      <div className="backdrop day" />
      <div className="backdrop night" />
      <TankView state={state} shot={shot} {...PICTURE} footing="bench" dark={dark} label={CAPTIONS[id].name} />
      <Bar id={id} state={state} />
      <div className="finding" />
      <div className="band">
        <SpeciesChips state={state} />
        <Recorder id={id} />
      </div>
      <section className="panel hands" aria-label="Your hands">
        <h2>Your hands</h2>
      </section>
    </main>
  );
}
