import React from 'react';
import type { VerbId, VerbScope } from '../../actions';
import { toneOf } from '../../readings';
import {
  LEDGER_DECIMALS,
  printsAsZero,
  type BudgetRow,
  type Ledger,
  type LedgerFactor,
  type LightPathView,
} from '../../run';
import { Drawer } from '../ui/Drawer';
import { RangeStrip, TONE_TEXT } from '../ui/RangeStrip';
import { ReadingRow } from '../ui/ReadingRow';
import { VerbButton } from '../ui/VerbButton';
import { CONTROL_FOCUS } from '../ui/focus';

function signed(value: number, sign: '+' | '−', decimals = LEDGER_DECIMALS): string {
  const figure = Math.abs(value).toFixed(decimals);
  return printsAsZero(value, decimals) ? figure : `${sign}${figure}`;
}

/**
 * One side of the ledger. The bar is each factor against the largest on the
 * page, so the two columns are read against each other rather than each
 * against itself — the point of the drawer is which side is winning. The
 * helping side is what the surroundings offer at a whole deficit, so `earning`
 * carries what the organism is actually drawing of it.
 */
function Column({
  title,
  factors,
  total,
  sign,
  scale,
  earning = null,
}: {
  title: string;
  factors: LedgerFactor[];
  total: number;
  sign: '+' | '−';
  scale: number;
  earning?: number | null;
}): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <h3 className="text-[11px] text-ink-3">{title}</h3>
      {factors.length === 0 && <p className="py-1 text-[13px] text-ink-3">nothing</p>}
      {factors.map((factor) => (
        <div key={factor.key} className="flex flex-col gap-1 py-1">
          <div className="flex items-baseline justify-between gap-2 text-[13px]">
            <span className="truncate text-ink-2">{factor.label}</span>
            <span className="shrink-0 tabular-nums text-ink">{signed(factor.perDay, sign)}</span>
          </div>
          <span className="block h-1 bg-surface-2">
            <span
              className="block h-1 bg-band"
              style={{ width: `${scale > 0 ? (factor.perDay / scale) * 100 : 0}%` }}
            />
          </span>
        </div>
      ))}
      <div className="mt-0.5 flex items-baseline justify-between border-t border-hairline pt-1 text-[13px]">
        <span className="text-ink-3">sum</span>
        <span className="tabular-nums text-ink-2">{signed(total, sign)}</span>
      </div>
      {earning !== null && (
        <div className="flex items-baseline justify-between text-[13px]">
          <span className="text-ink-3">earning</span>
          <span className="tabular-nums text-ink-2">{signed(earning, sign)}</span>
        </div>
      )}
    </div>
  );
}

/**
 * The lamp's light down to the leaf: what arrives, then each taker on the way
 * in the ledger's own line — what it took, or what a sparse crown gave back.
 */
function LightPath({ path }: { path: LightPathView }): React.JSX.Element {
  return (
    <div className="flex flex-col gap-0.5">
      <h3 className="text-[11px] text-ink-3">{path.heading}</h3>
      {path.steps.map((step) => (
        <div key={step.key} className="flex items-baseline justify-between gap-2 py-0.5 text-[13px]">
          <span className="truncate text-ink-2">{step.label}</span>
          <span className="shrink-0 tabular-nums text-ink">
            {signed(step.change, step.change < 0 ? '−' : '+', 0)} %
          </span>
        </div>
      ))}
    </div>
  );
}

function BudgetLine({ row }: { row: BudgetRow }): React.JSX.Element {
  return (
    <ReadingRow
      name={row.label}
      value={row.text}
      unit={row.unit}
      at={row.at ?? undefined}
      band={row.band}
      tone={toneOf(row.status)}
      note={row.note}
    />
  );
}

function BudgetSection({ title, rows }: { title: string; rows: BudgetRow[] }): React.JSX.Element | null {
  if (rows.length === 0) return null;
  return (
    <>
      <h3 className="pt-2 text-[11px] text-ink-3">{title}</h3>
      {rows.map((row) => (
        <BudgetLine key={row.key} row={row} />
      ))}
    </>
  );
}

/**
 * Why one organism is where it is: the condition it holds, what is buying that
 * and what is spending it, and the budget that pays for it. Every line is
 * something the tick charged or moved — the drawer states the engine's
 * ledger, it does not compose one.
 */
export function LedgerDrawer({
  ledger,
  onClose,
  onAct,
  actLabel,
  onRemove,
}: {
  ledger: Ledger | null;
  onClose: () => void;
  onAct: (verb: VerbId, at?: number, scope?: VerbScope) => void;
  actLabel: (verb: VerbId) => string;
  /** Absent for a bloom, which is scrubbed or changed out rather than removed. */
  onRemove: (() => void) | null;
}): React.JSX.Element | null {
  if (!ledger) return null;

  const tone = toneOf(ledger.status);
  const heroTone = toneOf(ledger.valueStatus);
  const scale = Math.max(
    ...ledger.helping.map((factor) => factor.perDay),
    ...ledger.hurting.map((factor) => factor.perDay),
    0
  );

  return (
    <Drawer
      open
      onClose={onClose}
      title={ledger.title}
      meta={<span className={`text-[13px] ${TONE_TEXT[tone]}`}>{ledger.word}</span>}
    >
      <div className="flex flex-col gap-4 p-3">
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline gap-1.5">
            <span className={`text-[28px] font-medium leading-8 tabular-nums ${TONE_TEXT[heroTone]}`}>
              {ledger.value}
            </span>
            <span className="text-[13px] text-ink-2">{ledger.unit}</span>
            <span className="ml-auto text-[13px] tabular-nums text-ink-2">{ledger.trend}</span>
          </div>
          <RangeStrip at={ledger.at} band={ledger.band} tone={heroTone} />
          {ledger.subtitle && <p className="text-[13px] text-ink-3">{ledger.subtitle}</p>}
        </div>

        {ledger.gut && (
          <ReadingRow
            name="Gut"
            value={Math.round(ledger.gut.at * 100).toString()}
            unit="%"
            at={ledger.gut.at}
            band={ledger.gut.band}
            tone={toneOf(ledger.gut.status)}
            note={ledger.gut.word}
          />
        )}

        {ledger.coverage && (
          <ReadingRow
            name="Coverage"
            value={ledger.coverage.text}
            unit="%"
            at={ledger.coverage.at}
            band={ledger.coverage.band}
            tone={toneOf(ledger.coverage.status)}
            note={ledger.coverage.note}
          />
        )}

        {ledger.lightTaken && (
          <ReadingRow
            name="Light taken"
            value={ledger.lightTaken.text}
            unit="% of plants' light"
            at={ledger.lightTaken.at}
            band={ledger.lightTaken.band}
            tone={toneOf(ledger.lightTaken.status)}
            note={ledger.lightTaken.note}
          />
        )}

        {ledger.light && (
          <ReadingRow
            name="Light"
            value={ledger.light.text}
            unit="% of need"
            at={ledger.light.at}
            band={ledger.light.band}
            tone={toneOf(ledger.light.status)}
            note={ledger.light.note}
          />
        )}

        {ledger.lightPath && <LightPath path={ledger.lightPath} />}

        <div className="flex flex-col gap-3 border-t border-hairline pt-3">
          <div className="grid grid-cols-2 gap-x-4 gap-y-2">
            <Column
              title="Helping"
              factors={ledger.helping}
              total={ledger.helps}
              sign="+"
              scale={scale}
              earning={ledger.earning}
            />
            <Column
              title="Hurting"
              factors={ledger.hurting}
              total={ledger.hurts}
              sign="−"
              scale={scale}
            />
          </div>
          <div className="flex items-baseline justify-between text-[13px]">
            <span className="text-ink-2">Net</span>
            <span className="tabular-nums text-ink">
              {signed(ledger.net, ledger.net < 0 ? '−' : '+')} per day
            </span>
          </div>
        </div>

        <div className="flex flex-col border-t border-hairline pt-1">
          {ledger.budget.map((row) => (
            <BudgetLine key={row.key} row={row} />
          ))}
          <BudgetSection title="Stores" rows={ledger.stores} />
          <BudgetSection title="Load" rows={ledger.load} />
        </div>

        {ledger.demand && (
          <p className="border-t border-hairline pt-3 text-[13px] text-ink-2">{ledger.demand}</p>
        )}

        <div className="flex items-center gap-1.5 border-t border-hairline pt-3">
          <VerbButton
            label={actLabel(ledger.verb)}
            onClick={() =>
              ledger.scope ? onAct(ledger.verb, undefined, ledger.scope) : onAct(ledger.verb)
            }
          />
          {onRemove && (
            <button
              type="button"
              onClick={onRemove}
              className={`ml-auto h-7 rounded-control px-2.5 text-[13px] text-ink-3 transition-colors hover:text-alert ${CONTROL_FOCUS}`}
            >
              Remove
            </button>
          )}
        </div>
      </div>
    </Drawer>
  );
}
