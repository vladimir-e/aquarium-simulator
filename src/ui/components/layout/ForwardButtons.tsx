import React from 'react';
import { FORWARD_DAYS } from '../../run';
import { VerbButton } from '../ui/VerbButton';

/** The tank carried some days forward, kept the way its preset is kept. */
export function ForwardButtons({
  onForward,
  className = '',
}: {
  onForward: (days: number) => void;
  className?: string;
}): React.JSX.Element {
  return (
    <div role="group" aria-label="Run forward under the keeper" className={`flex items-center gap-1 ${className}`}>
      {FORWARD_DAYS.map((days) => (
        <VerbButton key={days} label={`+${days} d`} onClick={() => onForward(days)} />
      ))}
    </div>
  );
}
