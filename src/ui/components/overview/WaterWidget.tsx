import React from 'react';
import type { VerbId } from '../../actions';
import type { ReadingBook, ReadingViewId } from '../../readings';
import { ReadingRows } from '../water/rows';
import { VerbButton } from '../ui/VerbButton';
import { Widget } from '../ui/Widget';

/** The physical readings, then the dissolved gases. */
const ROWS: ReadingViewId[] = ['temperature', 'ph', 'kh', 'gh', 'level', 'oxygen', 'co2'];

export function WaterWidget({
  book,
  onOpenReading,
  onAct,
  actLabel,
  className,
}: {
  book: ReadingBook;
  onOpenReading: (id: ReadingViewId) => void;
  onAct: (verb: VerbId) => void;
  actLabel: (verb: VerbId) => string;
  className?: string;
}): React.JSX.Element {
  return (
    <Widget
      title="Water"
      caption={book.caption}
      to="/water"
      className={className}
      footer={
        <>
          <VerbButton label={actLabel('waterChange')} onClick={() => onAct('waterChange')} />
          <VerbButton label={actLabel('topOff')} onClick={() => onAct('topOff')} />
        </>
      }
    >
      <ReadingRows book={book} ids={ROWS} onOpen={onOpenReading} />
    </Widget>
  );
}
