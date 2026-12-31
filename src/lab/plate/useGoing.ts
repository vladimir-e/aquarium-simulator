import { startTransition, useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useLocation } from 'wouter';
import type { PresetId } from '../../presets/index.js';
import type { PageHandle } from '../page/Page.js';
import { lensAt, type Place } from '../page/places.js';
import { useLab } from '../tank/context.js';

/** Milliseconds after a tank opens its page is laid out, out of sight, so that going in finds it ready. */
const LAID_OUT = 600;
/** Milliseconds the page has to rest on a section before the address says so: a browser takes only so many in a minute. */
const RESTS = 250;

export interface Going {
  page: RefObject<PageHandle>;
  isLaidOut: boolean;
  /** The section being read, or the last one that was. */
  at: Place | null;
  goIn: (place: Place, atHead?: boolean) => void;
  goOut: () => void;
  onReach: (place: Place) => void;
}

/** Where a reader is, kept in the address: on the plate, or in at a `place`. `isRead` is false while something else is over the page. */
export function useGoing(id: PresetId, place: Place | null, isRead: boolean): Going {
  const [, navigate] = useLocation();
  const follow = useLab((lab) => lab.follow);
  const page = useRef<PageHandle>(null);
  const [isLaidOut, setLaidOut] = useState(place !== null);
  const [at, setAt] = useState(place);
  /** The section the page stands at, by whichever way it got there. */
  const stands = useRef(place);
  const isIn = useRef(place !== null);
  const resting = useRef<ReturnType<typeof setTimeout>>();
  isIn.current = place !== null && isRead;

  const arrive = useCallback(
    (there: Place): void => {
      clearTimeout(resting.current);
      stands.current = there;
      setAt(there);
      follow(lensAt(there));
    },
    [follow]
  );

  useEffect(() => {
    if (place === null || place === stands.current) return;
    arrive(place);
    page.current?.land(place);
  }, [place, arrive]);

  useEffect(() => {
    if (place !== null) follow(lensAt(place));
    if (isLaidOut) return undefined;
    const due = setTimeout(() => startTransition(() => setLaidOut(true)), LAID_OUT);
    return (): void => clearTimeout(due);
  }, []);

  useEffect(() => (): void => clearTimeout(resting.current), []);

  const goIn = useCallback(
    (there: Place, atHead = false): void => {
      arrive(there);
      page.current?.land(there, { atHead, isSmooth: isIn.current });
      setLaidOut(true);
      navigate(`/tank/${id}/${there}`, { replace: isIn.current });
    },
    [arrive, navigate, id]
  );

  const goOut = useCallback((): void => {
    clearTimeout(resting.current);
    navigate(`/tank/${id}`);
  }, [navigate, id]);

  const onReach = useCallback(
    (there: Place): void => {
      if (!isIn.current) return;
      arrive(there);
      resting.current = setTimeout(() => navigate(`/tank/${id}/${there}`, { replace: true }), RESTS);
    },
    [arrive, navigate, id]
  );

  return { page, isLaidOut, at, goIn, goOut, onReach };
}
