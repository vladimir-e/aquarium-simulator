import React from 'react';
import type { SimulationState } from '../../../simulation/index.js';
import { advisedAmount, type VerbId } from '../../actions';
import type { ReadingBook, ReadingViewId } from '../../readings';
import { nutrientAlert } from '../../run';
import { NutrientRows } from '../water/rows';
import { VerbButton } from '../ui/VerbButton';
import { Widget } from '../ui/Widget';

interface NutrientsWidgetProps {
  book: ReadingBook;
  state: SimulationState;
  onOpenReading: (id: ReadingViewId) => void;
  onAct: (verb: VerbId, at?: number) => void;
  /** The dose the plants are short of is a label the widget can ask for. */
  actLabel: (verb: VerbId, at?: number) => string;
  className?: string;
}

/**
 * The four plant foods beside the plants' stores of them — the one place the
 * tank's nitrate is read as food rather than as the toxin the cycle ends in,
 * and the millilitre that moves all four — then the bed the root feeders draw
 * on, and the tab that refills it.
 */
export function NutrientsWidget({
  book,
  state,
  onOpenReading,
  onAct,
  actLabel,
  className,
}: NutrientsWidgetProps): React.JSX.Element {
  const { advice, perMl } = book.dose;
  const { bed } = book;
  const alert = nutrientAlert(book.nutrients, bed);
  const refilling = [...book.demand, book.byId.bed].some((reading) => reading.stores?.tone === 'alert');
  const short = book.nutrients.some((reading) => reading.short);
  const ml = advisedAmount('dose', advice?.ml ?? null) ?? undefined;
  const tabs = advisedAmount('rootTab', bed.advice) ?? undefined;

  return (
    <Widget
      title="Nutrients"
      caption={
        state.plants.length === 0
          ? 'no plants to feed'
          : (alert?.text ?? (refilling ? 'stores refilling' : 'plants have what they need'))
      }
      to="/water"
      className={className}
      footer={
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            <VerbButton
              label={actLabel('dose', ml)}
              hot={short && ml !== undefined}
              onClick={() => onAct('dose', ml)}
            />
            <p className="text-[12px] text-ink-3">1 ml moves {perMl}</p>
          </div>
          {!bed.bare && (
            <VerbButton
              label={actLabel('rootTab', tabs)}
              hot={bed.short && tabs !== undefined}
              onClick={() => onAct('rootTab', tabs)}
            />
          )}
        </>
      }
    >
      <NutrientRows book={book} onOpen={onOpenReading} />
    </Widget>
  );
}
