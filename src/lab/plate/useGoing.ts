import { startTransition, useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useLocation } from 'wouter';
import type { PresetId } from '../../presets/index.js';
import type { Landing, PageHandle } from '../page/Page.js';
import { lensAt, type Place } from '../page/places.js';
import type { LensId } from '../lenses/lenses.js';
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
  /** Whether that was asked for at the head of its lens: where a page not laid out yet is to open. */
  isAtHead: boolean;
  /** Where a reader is in at; null on the plate. */
  place: Place | null;
  goIn: (place: Place, atHead?: boolean) => void;
  goOut: () => void;
  onReach: (place: Place) => void;
}

/**
 * Where a reader is, kept in the address: on the plate, or in at the place `asked`
 * for. One that is not here, or is no longer, stands for the head of its lens.
 * `isRead` is false while something else is over the page.
 */
export function useGoing(id: PresetId, asked: Place | null, isHere: (place: Place) => boolean, headOf: (lens: LensId) => Place, isRead: boolean): Going {
  const [, navigate] = useLocation();
  const follow = useLab((lab) => lab.follow);
  const page = useRef<PageHandle>(null);
  const isAstray = asked !== null && !isHere(asked);
  const place = isAstray ? headOf(lensAt(asked)) : asked;
  const [isLaidOut, setLaidOut] = useState(place !== null);
  const [at, setAt] = useState(place);
  const [isAtHead, setAtHead] = useState(false);
  /** The section the page stands at, by whichever way it got there. */
  const stands = useRef(place);
  const last = useRef<Place | null>(null);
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

  const land = useCallback((there: Place, landing: Landing): void => {
    setAtHead(landing.atHead === true);
    page.current?.land(there, landing);
  }, []);

  useEffect(() => {
    const [isThere, isComingIn] = [place === stands.current, last.current === null];
    last.current = place;
    if (place === null) clearTimeout(resting.current);
    else if (isAstray || isComingIn || !isThere) {
      arrive(place);
      if (isAstray || !isThere) land(place, { atHead: isAstray });
      if (isAstray) navigate(`/tank/${id}/${place}`, { replace: true });
    }
  }, [place, isAstray, arrive, land, navigate, id]);

  useEffect(() => {
    if (isLaidOut) return undefined;
    const due = setTimeout(() => startTransition(() => setLaidOut(true)), LAID_OUT);
    return (): void => clearTimeout(due);
  }, []);

  useEffect(() => (): void => clearTimeout(resting.current), []);

  const goIn = useCallback(
    (there: Place, atHead = false): void => {
      arrive(there);
      land(there, { atHead, isSmooth: isIn.current });
      startTransition(() => setLaidOut(true));
      navigate(`/tank/${id}/${there}`, { replace: isIn.current });
    },
    [arrive, land, navigate, id]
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

  return { page, isLaidOut, at, isAtHead, place, goIn, goOut, onReach };
}
