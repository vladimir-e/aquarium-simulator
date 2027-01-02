import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { getHourOfDay } from '../../index.js';
import type { Forecast } from '../hands/forecast.js';
import { OUT_IS, edgesOf, isOut, severityOf } from '../bands/bands.js';
import { GAUGES, readAll, say, sayWithUnit, type GaugeId } from '../bands/gauges.js';
import { uncapital } from '../figures.js';
import type { Control } from '../hands/hand.js';
import { HANDS } from '../hands/index.js';
import { isFitting, titleOf } from '../hands/record.js';
import { outcome, verdict, type Stand } from '../hands/verdict.js';
import { gravestFirst } from '../lenses/faults.js';
import { seenBy } from '../run/faults.js';
import { useLab } from '../tank/context.js';
import { handled, type Laid } from '../tank/tank.js';
import { askFor, useRuns } from '../tank/useRuns.js';
import type { LabTank, Reach } from '../terms.js';
import { FaultAhead } from '../page/Fault.js';
import { Controls } from './Controls.js';
import { TwoDays } from './TwoDays.js';

const MANY_CONTROLS = 3;

/** Pixels the two days are drawn in, and what is left them over the notice of a fault. */
const CURVE = 178;
const CURVE_OVER_FAULT = 120;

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
  const seen = useRuns(tank);
  const shown = useRef<Forecast | null>(null);
  const key = JSON.stringify(reach);
  const takes = after !== tank;
  const compares = !HANDS[reach.hand].leavesBehind;

  useEffect(() => {
    const near = HANDS[reach.hand].nearby?.(reach.settings) ?? [];
    foresee([
      ...(takes ? askFor(tank, key, () => after) : []),
      ...(compares ? askFor(tank, 'left', () => tank) : []),
      ...near.flatMap((settings) => {
        const way = { hand: reach.hand, settings };
        return askFor(tank, JSON.stringify(way), () => handled(tank, way));
      }),
    ]);
  }, [foresee, tank, after, reach, key, takes, compares]);

  useEffect(() => (): void => foresee([]), [foresee]);

  if (!takes) shown.current = null;
  else if (key in seen) shown.current = seen[key]!;
  return { left: (compares && seen.left) || null, done: shown.current, isCatchingUp: takes && !(key in seen), isLost: (compares && seen.left === null) || (takes && seen[key] === null) };
}

const isTitled = (control: Control<object>): boolean => control.kind === 'pick' && control.isTitled === true;

/** Letters a curve has room for beside it. */
const CURVE_NAME = 16;

function curveOf(reach: Reach, tank: LabTank): string {
  const hand = HANDS[reach.hand];
  const title = titleOf(reach, tank);
  const name = hand.curve?.(reach.settings) ?? (title.length <= CURVE_NAME ? title : hand.button(reach.settings, tank.state, isFitting(tank, reach)));
  return uncapital(name);
}

const standOf = ({ state }: LabTank): Stand => ({ reads: readAll(state), edges: edgesOf(state) });

/** `heldFor` is the figure the act was opened for, where it was for one. */
export function ActBand({ tank, laid: { after, faults }, reach, heldFor, onAct }: { tank: LabTank; laid: Laid; reach: Reach; heldFor?: GaugeId | undefined; onAct: () => void }): ReactElement {
  const { show, reach: hold } = useLab((lab) => lab);
  const { state } = tank;
  const hand = HANDS[reach.hand];
  const taken = after !== tank;
  const [title, isNew] = useMemo(() => [titleOf(reach, tank), isFitting(tank, reach)] as const, [reach, tank]);
  const [picked, setPicked] = useState<GaugeId | null>(heldFor ?? null);
  const { left, done, isCatchingUp, isLost } = useAhead(tank, after, reach);

  const ahead = taken ? done : left;
  const [now, then] = useMemo(() => [standOf(tank), standOf(after)] as const, [tank, after]);
  const ruling = useMemo(
    () => (taken && !hand.leavesBehind ? verdict(now, then, left && done && !isCatchingUp ? { left, done } : null) : null),
    [taken, hand, now, then, left, done, isCatchingUp]
  );
  const [overrun] = useMemo(() => gravestFirst(seenBy(tank.state.tick, [], faults, { byHand: true })), [tank, faults]);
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
    <section className="panel act-band" data-wide={isWide || undefined} aria-label={title} data-catching-up={isCatchingUp || undefined}>
      <div className="act">
        <header>
          <h2>{(isWide && hand.heading?.(reach.settings, state, isNew)) || title}</h2>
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
            {hand.button(reach.settings, state, isNew)}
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
            const isOutSomewhere = ([[now.reads[each], now], [then.reads[each], then], [inEnd, then]] as const).some(([value, { edges }]) => isOut(severityOf(each, value, edges)));
            const cell = (value: number | null | undefined, { edges }: Stand, isMoved: boolean): ReactElement => {
              const severity = severityOf(each, value, edges);
              return (
                <td className="figure" data-moved={isMoved || undefined} data-severity={severity ?? undefined}>
                  {severity && isOutSomewhere && <i {...(isOut(severity) ? { role: 'img', 'aria-label': OUT_IS[severity] } : { 'aria-hidden': true })} />}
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
        <TwoDays gauge={gauge} left={left?.[gauge] ?? null} done={done?.[gauge] ?? null} doing={curveOf(reach, tank)} edges={then.edges} fromHour={fromHour} width={isWide ? 346 : 426} height={overrun ? CURVE_OVER_FAULT : CURVE} />
        {overrun && <FaultAhead fault={overrun} state={after.state} />}
      </div>
    </section>
  );
}
