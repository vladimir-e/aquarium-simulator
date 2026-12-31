import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { getHourOfDay } from '../../index.js';
import type { Forecast } from '../hands/forecast.js';
import { edgesOf, severityOf, type Severity } from '../bands/bands.js';
import { GAUGES, readAll, say, sayWithUnit, type GaugeId } from '../bands/gauges.js';
import type { Control } from '../hands/hand.js';
import { HANDS, titleOf } from '../hands/index.js';
import { lifeOf } from '../hands/keeping.js';
import { outcome, verdict, type Stand } from '../hands/verdict.js';
import { useLab } from '../tank/context.js';
import { asking, type Asked } from '../tank/runner.js';
import { handled, nameOf } from '../tank/tank.js';
import type { LabTank, Reach } from '../terms.js';
import { Controls } from './Controls.js';
import { TwoDays } from './TwoDays.js';

const MANY_CONTROLS = 3;
/** The two days after an act, by how it is set; null where they could not be run. */
type Runs = Record<string, Forecast | null>;
const NONE: Runs = {};

interface Ahead {
  /** The two days with nothing done; none where the act starts a new tank, which has nothing to be held against. */
  left: Forecast | null;
  done: Forecast | null;
  /** `done` is from the way the act was last set, while this way's two days are still being run. */
  isCatchingUp: boolean;
  isLost: boolean;
}

/** The two days ahead with an act and without it, as far as they have been run. Every way it is set here is run once. */
function useAhead(tank: LabTank, after: LabTank, reach: Reach): Ahead {
  const foresee = useLab((lab) => lab.foresee);
  const [{ of, runs }, setRuns] = useState<{ of: LabTank; runs: Runs }>({ of: tank, runs: {} });
  const seen = of === tank ? runs : NONE;
  const shown = useRef<Forecast | null>(null);
  const key = JSON.stringify(reach);
  const takes = after !== tank;
  const compares = !HANDS[reach.hand].leavesBehind;

  useEffect(() => {
    const ask = (name: string, ahead: () => LabTank): Asked[] =>
      name in seen
        ? []
        : [
            asking(
              `${nameOf(tank)} ${name}`,
              async (runner) => runner.forecast(lifeOf(ahead())),
              (run): void => setRuns((kept) => ({ of: tank, runs: { ...(kept.of === tank ? kept.runs : NONE), [name]: run } }))
            ),
          ];
    const near = HANDS[reach.hand].nearby?.(reach.settings) ?? [];
    foresee([
      ...(takes ? ask(key, () => after) : []),
      ...(compares ? ask('left', () => tank) : []),
      ...near.flatMap((settings) => {
        const way = { hand: reach.hand, settings };
        return ask(JSON.stringify(way), () => handled(tank, way));
      }),
    ]);
  }, [foresee, tank, after, reach, key, takes, compares, seen]);

  useEffect(() => (): void => foresee([]), [foresee]);

  if (!takes) shown.current = null;
  else if (key in seen) shown.current = seen[key]!;
  return { left: seen.left ?? null, done: shown.current, isCatchingUp: takes && !(key in seen), isLost: seen.left === null || (takes && seen[key] === null) };
}

const isTitled = (control: Control<object>): boolean => control.kind === 'pick' && control.isTitled === true;

/** Letters a curve has room for beside it. */
const CURVE_NAME = 16;

function curveOf(reach: Reach, state: LabTank['state']): string {
  const hand = HANDS[reach.hand];
  const title = titleOf(reach, state);
  const name = hand.curve?.(reach.settings) ?? (title.length <= CURVE_NAME ? title : hand.button(reach.settings, state));
  return name[0]!.toLowerCase() + name.slice(1);
}

const standOf = ({ state }: LabTank): Stand => ({ reads: readAll(state), edges: edgesOf(state) });

const SAYS: Record<Severity, string | undefined> = { safe: undefined, watch: 'out of the safe range', alert: 'dangerous' };

/** `heldFor` is the figure the act was opened for, where it was for one. */
export function ActBand({ tank, after, reach, heldFor, onAct }: { tank: LabTank; after: LabTank; reach: Reach; heldFor?: GaugeId | undefined; onAct: () => void }): ReactElement {
  const { show, reach: hold } = useLab((lab) => lab);
  const { state } = tank;
  const hand = HANDS[reach.hand];
  const taken = after !== tank;
  const [picked, setPicked] = useState<GaugeId | null>(heldFor ?? null);
  const { left, done, isCatchingUp, isLost } = useAhead(tank, after, reach);

  const ahead = taken ? done : left;
  const [now, then] = useMemo(() => [standOf(tank), standOf(after)] as const, [tank, after]);
  const ruling = useMemo(
    () => (taken && !hand.leavesBehind ? verdict(now, then, left && done && !isCatchingUp ? { left, done } : null) : null),
    [taken, hand, now, then, left, done, isCatchingUp]
  );
  const gauge = picked ?? hand.follow(reach.settings, state);
  const moves = heldFor && !hand.moves.includes(heldFor) ? [heldFor, ...hand.moves.slice(0, -1)] : hand.moves;
  const all = hand.controls(reach.settings, state);
  const [titled, controls] = [all.filter(isTitled), all.filter((control) => !isTitled(control))];
  const set = (settings: object): void => hold({ hand: reach.hand, settings });
  const isWide = controls.length >= MANY_CONTROLS || controls.some((control) => control.kind === 'pick' && control.options.length > 3);
  const note = taken ? hand.note(reach.settings, state) : (hand.refusal?.(state, reach.settings) ?? 'The tank does not take that.');
  const fromHour = getHourOfDay(after.state);
  const inTwoDays = (): string => {
    if (isLost) return 'The two days ahead did not run.';
    if (!taken) return '';
    if (isCatchingUp || !done || !(left || hand.leavesBehind)) return 'Trying it two days ahead…';
    return left ? outcome(gauge, left[gauge], done[gauge], fromHour) : `In two days ${sayWithUnit(gauge, done[gauge].at(-1)!)}.`;
  };

  return (
    <section className="panel act-band" data-wide={isWide || undefined} aria-label={titleOf(reach, state)} data-catching-up={isCatchingUp || undefined}>
      <div className="act">
        <header>
          <h2>{(isWide && hand.heading?.(reach.settings, state)) || titleOf(reach, state)}</h2>
          {titled.length > 0 && <Controls controls={titled} onSet={set} />}
        </header>
        <p>
          {ruling && (
            <b className={ruling.harm ? 'harm' : undefined} role={ruling.harm ? 'alert' : undefined}>
              {ruling.text}
            </b>
          )}
          {taken && hand.leavesBehind && <b className="harm">{hand.leavesBehind}</b>}
          {(!ruling || controls.length < MANY_CONTROLS) && <span>{note}</span>}
        </p>
        {controls.length > 0 && <Controls controls={controls} onSet={set} />}
        <div className="act-buttons">
          <button className="do" disabled={!taken} onClick={onAct}>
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
          {moves.map((each) => {
            const inEnd = ahead?.[each].at(-1);
            const isOutSomewhere = ([[now.reads[each], now], [then.reads[each], then], [inEnd, then]] as const).some(([value, { edges }]) => ['watch', 'alert'].includes(severityOf(each, value, edges) ?? ''));
            const cell = (value: number | null | undefined, { edges }: Stand, isMoved: boolean): ReactElement => {
              const severity = severityOf(each, value, edges);
              return (
                <td className="figure" data-moved={isMoved || undefined} data-severity={severity ?? undefined}>
                  {severity && isOutSomewhere && <i {...(SAYS[severity] ? { role: 'img', 'aria-label': SAYS[severity] } : { 'aria-hidden': true })} />}
                  {say(each, value)}
                </td>
              );
            };
            const otherwise = hand.leavesBehind ? then.reads[each] : left?.[each].at(-1);
            return (
              <tr key={each} data-followed={each === gauge || undefined}>
                <th scope="row">
                  <button aria-pressed={each === gauge} onClick={() => setPicked(each)}>
                    {GAUGES[each].name}
                    {GAUGES[each].unit && <span className="label"> {GAUGES[each].unit}</span>}
                  </button>
                </th>
                {cell(now.reads[each], now, false)}
                {cell(then.reads[each], then, say(each, now.reads[each]) !== say(each, then.reads[each]))}
                {cell(isCatchingUp ? null : inEnd, then, inEnd !== undefined && otherwise !== undefined && say(each, inEnd) !== say(each, otherwise))}
              </tr>
            );
          })}
        </tbody>
      </table>

      <div className="two-days">
        <h3>{GAUGES[gauge].name} over the next two days</h3>
        <p>{inTwoDays()}</p>
        <TwoDays gauge={gauge} left={left?.[gauge] ?? null} done={done?.[gauge] ?? null} doing={curveOf(reach, state)} edges={then.edges} fromHour={fromHour} width={isWide ? 346 : 426} />
      </div>
    </section>
  );
}
