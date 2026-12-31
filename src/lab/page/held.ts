import { useEffect, useRef } from 'react';

/** A value that stands still while nobody is looking: the last one it had when somebody was. */
export function useHeld<T>(value: T, isLive: boolean): T {
  const held = useRef(value);
  if (isLive) held.current = value;
  return held.current;
}

/** A value that stands still through a move, as it was when the move began. */
export function useStill<T>(value: T, isMoving: boolean): T {
  const wasMoving = useRef(isMoving);
  const still = useHeld(value, !isMoving || !wasMoving.current);
  useEffect(() => {
    wasMoving.current = isMoving;
  });
  return still;
}
