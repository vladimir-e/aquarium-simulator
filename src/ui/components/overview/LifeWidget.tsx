import React, { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { isColonySpecies, type SimulationState } from '../../../simulation/index.js';
import type { VerbId } from '../../actions';
import type { ReadingBook, ReadingViewId } from '../../readings';
import { rosterTables } from '../../run';
import { AddMenu } from '../life/AddMenu';
import { Roster, type RosterHandlers } from '../life/roster';
import { VerbButton } from '../ui/VerbButton';
import { Widget } from '../ui/Widget';

interface LifeWidgetProps {
  book: ReadingBook;
  state: SimulationState;
  onOpenReading: (id: ReadingViewId) => void;
  onAct: (verb: VerbId) => void;
  actLabel: (verb: VerbId) => string;
  className?: string;
}

/**
 * Who lives here and how they are doing — the module's own species rows, at
 * widget width: the name, the count and the condition of what it counts, with
 * the figures left to the page that has room for them.
 */
export function LifeWidget({
  book,
  state,
  onOpenReading,
  onAct,
  actLabel,
  className,
}: LifeWidgetProps): React.JSX.Element {
  const navigate = useNavigate();

  const rows = useMemo(
    () =>
      rosterTables(
        { fish: book.roster.fish, plants: book.roster.plants, fry: null, clutches: [] },
        new Set()
      ),
    [book.roster]
  );

  const handlers: RosterHandlers = {
    onToggle: () => navigate('/life'),
    onInspect: (row) =>
      row.kind === 'population' && !isColonySpecies(row.key)
        ? onOpenReading(row.key)
        : navigate({ pathname: '/life', search: `?${new globalThis.URLSearchParams({ inspect: row.key })}` }),
    onRemove: () => navigate('/life'),
    onSellFry: () => navigate('/life'),
    onTrimFamily: () => navigate('/life'),
  };

  const empty = book.roster.fish.length === 0 && book.roster.plants.length === 0;

  return (
    <Widget
      title="Life"
      caption={`${state.fish.length} fish · ${state.plants.length} ${state.plants.length === 1 ? 'plant' : 'plants'}`}
      to="/life"
      className={className}
      footer={
        <>
          <VerbButton label={actLabel('feed')} onClick={() => onAct('feed')} />
          <VerbButton label={actLabel('trimPlants')} onClick={() => onAct('trimPlants')} />
          <VerbButton label={actLabel('scrubAlgae')} onClick={() => onAct('scrubAlgae')} />
          <AddMenu
            up
            className="ml-auto"
            onPick={(kind) => navigate({ pathname: '/life', search: `?add=${kind}` })}
          />
        </>
      }
    >
      {empty && (
        <p className="py-3 text-[13px] text-ink-2">Nothing stocked yet — add fish or plants.</p>
      )}
      <Roster
        layout="widget"
        rows={[...rows.fish, ...book.roster.colonies, ...book.roster.algae, ...rows.plants]}
        handlers={handlers}
      />
    </Widget>
  );
}
