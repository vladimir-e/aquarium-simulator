import { useLayoutEffect, useRef, type RefObject } from 'react';

/** Hands the keyboard over with the move: to the page on going in, and back to what opened it on coming out. An act asked for on the page has it back once its band closes and the page can be reached again, that takes no focus while it `isAway`. */
export function useFocus(main: RefObject<HTMLElement | null>, isIn: boolean, isActing: boolean, isAway: boolean, isLaidOut: boolean): void {
  const was = useRef(false);
  const opener = useRef<HTMLElement | null>(null);
  const asker = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (was.current === isIn) return;
    was.current = isIn;
    const root = main.current!;
    const page = root.querySelector<HTMLElement>('.page');
    const held = document.activeElement instanceof HTMLElement || document.activeElement instanceof SVGElement ? (document.activeElement as HTMLElement) : null;
    const isOnPage = held !== null && page?.contains(held) === true;
    if (isIn) {
      if (held && held !== root && !isOnPage && root.contains(held)) opener.current = held;
      (page ?? root).focus({ preventScroll: true });
    } else if (isActing) asker.current = isOnPage ? held : null;
    else (opener.current?.isConnected ? opener.current : root).focus({ preventScroll: true });
  }, [main, isIn, isActing]);
  useLayoutEffect(() => {
    if (!isIn || isAway) return;
    const page = main.current!.querySelector('.page');
    if (asker.current?.isConnected && document.activeElement === page) asker.current.focus({ preventScroll: true });
    asker.current = null;
  }, [main, isIn, isAway]);
  useLayoutEffect(() => {
    if (isIn && document.activeElement === main.current) main.current?.querySelector<HTMLElement>('.page')?.focus({ preventScroll: true });
  }, [isLaidOut]);
}
