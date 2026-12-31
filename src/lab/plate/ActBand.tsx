import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { getHourOfDay } from '../../index.js';
import type { PresetId } from '../../presets/index.js';
import type { Forecast } from '../hands/forecast.js';
import { GAUGES, edgesOf, pastEdge, readAll, say, type GaugeId } from '../hands/gauges.js';
import { HANDS, reached, titleOf, type Reach } from '../hands/index.js';
import { atWork } from '../hands/record.js';
import { outcome, verdict } from '../hands/verdict.js';
import type { Asked } from '../tank/runner.js';
import { useLab } from '../tank/context.js';
import type { LabTank } from '../tank/tank.js';
import { Controls } from './Controls.js';
import { TwoDays } from './TwoDays.js';

const MANY_CONTROLS = 3;
/** The two days after an act, by how it is set; null where they could not be run. */
type Runs = Record<string, Forecast | null>;
const NONE: Runs = {};

interface Ahead {
  left: Forecast | null;
  done: Forecast | null;
  /** `done` is from the way the act was last set, while this way's two days are still being run. */
  isCatchingUp: boolean;
  isLost: boolean;
}

/** The two days ahead with an act and without it, as far as they have been run. Every way it is set here is run once. */
function useAhead(id: PresetId, tank: LabTank, reach: Reach): Ahead {
  const foresee = useLab((lab) => lab.foresee);
  const [{ of, runs }, setRuns] = useState<{ of: LabTank; runs: Runs }>({ of: tank, runs: {} });
  const seen = of === tank ? runs : NONE;
  const shown = useRef<Forecast | null>(null);
  const key = JSON.stringify(reach);
  const takes = useMemo(() => reached(tank.state, reach) !== tank.state, [tank.state, reach]);

  useEffect(() => {
    const keeper = atWork(tank);
    const ask = (name: string, state: () => LabTank['state']): Asked => ({
      key: [id, tank.state.tick, tank.done.length, ...tank.taken, name].join(),
      state,
      keeper,
      seen: (run): void => setRuns((kept) => ({ of: tank, runs: { ...(kept.of === tank ? kept.runs : NONE), [name]: run } })),
    });
    const askFor = (way: Reach): Asked[] => {
      const name = JSON.stringify(way);
      return name in seen ? [] : [ask(name, (): LabTank['state'] => reached(tank.state, way))];
    };
    const near = HANDS[reach.hand].nearby?.(reach.settings) ?? [];
    foresee([
      ...(takes ? askFor(reach) : []),
      ...('left' in seen ? [] : [ask('left', (): LabTank['state'] => tank.state)]),
      ...near.flatMap((settings) => askFor({ hand: reach.hand, settings })),
    ]);
  }, [foresee, id, tank, reach, takes, seen]);

  useEffect(() => (): void => foresee([]), [foresee]);

  if (!takes) shown.current = null;
  else if (key in seen) shown.current = seen[key]!;
  return { left: seen.left ?? null, done: shown.current, isCatchingUp: takes && !(key in seen), isLost: seen.left === null || (takes && seen[key] === null) };
}

export function ActBand({ id, tank, reach }: { id: PresetId; tank: LabTank; reach: Reach }): ReactElement {
  const { act, show, reach: hold } = useLab((lab) => lab);
  const { state } = tank;
  const hand = HANDS[reach.hand];
  const after = useMemo(() => reached(state, reach), [state, reach]);
  const taken = after !== state;
  const isNewTank = after.tick !== state.tick;
  const [picked, setPicked] = useState<GaugeId | null>(null);
  const { left, done, isCatchingUp, isLost } = useAhead(id, tank, reach);

  const ahead = taken ? done : left;
  const [now, then, edges] = useMemo(() => [readAll(state), readAll(after), edgesOf(after)] as const, [state, after]);
  const ruling = useMemo(
    () => (taken && !isNewTank ? verdict({ now, after: then, edges }, left && done && !isCatchingUp ? { left, done } : null) : null),
    [taken, isNewTank, now, then, edges, left, done, isCatchingUp]
  );
  const gauge = picked ?? hand.follow(reach.settings, state);
  const controls = hand.controls(reach.settings, state);
  const isWide = controls.length >= MANY_CONTROLS || controls.some((control) => control.kind === 'pick' && control.options.length > 4);
  const note = taken ? hand.note(reach.settings, state) : (hand.refusal?.(state, reach.settings) ?? 'The tank does not take that.');
  const fromHour = getHourOfDay(state);

  return (
    <section className="panel act-band" data-wide={isWide || undefined} aria-label={titleOf(reach, state)} data-catching-up={isCatchingUp || undefined}>
      <div className="act">
        <h2>{titleOf(reach, state)}</h2>
        <p>
          {ruling && (
            <b className={ruling.harm ? 'harm' : undefined} role={ruling.harm ? 'alert' : undefined}>
              {ruling.text}
            </b>
          )}
          {(!ruling || controls.length < MANY_CONTROLS) && <span>{note}</span>}
        </p>
        {isNewTank && (
          <p>
            <b className="harm">Everything alive stays behind.</b>
          </p>
        )}
        <Controls controls={controls} onSet={(settings) => hold({ hand: reach.hand, settings })} />
        <div className="act-buttons">
          <button className="do" disabled={!taken} onClick={() => act(id, reach)}>
            {hand.button(reach.settings, state)}
          </button>
          <button className="leave" onClick={() => show(null)}>
            Leave it
          </button>
        </div>
      </div>

      <table className="before-after">
        <thead>
          <tr>
            <th aria-label="Reading" />
            <th className="label">now</th>
            <th className="label">after</th>
            <th className="label">in 2 days</th>
          </tr>
        </thead>
        <tbody>
          {hand.moves.map((each) => {
            const cell = (value: number | null | undefined, isMoved: boolean): ReactElement => (
              <td className="figure" data-past={pastEdge(each, value, edges) !== null || undefined} data-moved={isMoved || undefined}>
                {say(each, value)}
              </td>
            );
            return (
              <tr key={each} data-followed={each === gauge || undefined}>
                <th scope="row">
                  <button aria-pressed={each === gauge} onClick={() => setPicked(each)}>
                    {GAUGES[each].name}
                    {GAUGES[each].unit && <span className="label"> {GAUGES[each].unit}</span>}
                  </button>
                </th>
                {cell(now[each], false)}
                {cell(then[each], say(each, now[each]) !== say(each, then[each]))}
                {cell(isCatchingUp ? null : ahead?.[each].at(-1), ahead !== null && left !== null && say(each, ahead[each].at(-1)) !== say(each, left[each].at(-1)))}
              </tr>
            );
          })}
        </tbody>
      </table>

      <div className="two-days">
        <h3>{GAUGES[gauge].name} over the next two days</h3>
        <p>{left && done && !isCatchingUp ? outcome(gauge, left[gauge], done[gauge], fromHour) : isLost ? 'They could not be worked out.' : taken ? 'Running them…' : ''}</p>
        <TwoDays gauge={gauge} left={left?.[gauge] ?? null} done={done?.[gauge] ?? null} edges={edges} fromHour={fromHour} width={isWide ? 346 : 426} />
      </div>
    </section>
  );
}
