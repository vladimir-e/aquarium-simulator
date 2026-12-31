import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** The move between the two arrangements, in milliseconds. */
const MOVE = 560;
const EASE = 'cubic-bezier(.32,.72,0,1)';
/** Milliseconds each name leaves after the one before it. */
const APART = 14;
/** Milliseconds past the move the last of it has faded. */
const SETTLING = 90;

function placeIn(element: HTMLElement, root: HTMLElement): [x: number, y: number] {
  let [x, y] = [0, 0];
  for (let at: HTMLElement | null = element; at && at !== root; at = at.offsetParent as HTMLElement | null) {
    x += at.offsetLeft - (at === element ? 0 : at.scrollLeft);
    y += at.offsetTop - (at === element ? 0 : at.scrollTop);
  }
  return [x, y];
}

/** Whether the one arrangement is still giving way to the other. */
export function useMoving(isIn: boolean): boolean {
  const [settled, setSettled] = useState(isIn);
  useEffect(() => {
    const due = setTimeout(() => setSettled(isIn), MOVE + SETTLING);
    return (): void => clearTimeout(due);
  }, [isIn]);
  return settled !== isIn;
}

/** Flies the lenses' names between the recorder and the index as one gives way to the other. `isFlown` is false where the recorder was not there to leave. */
export function useFlight(main: RefObject<HTMLElement | null>, isIn: boolean, isFlown: boolean): void {
  const was = useRef(isIn);
  useLayoutEffect(() => {
    if (was.current === isIn) return undefined;
    was.current = isIn;
    const root = main.current!;
    if (!isFlown || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const names = [...root.querySelectorAll<HTMLElement>('.recorder [data-lens-name]')].flatMap((there) => {
      const here = root.querySelector<HTMLElement>(`.index [data-lens-name="${there.dataset.lensName}"]`);
      return here ? [{ text: there.textContent!, there: placeIn(there, root), here: placeIn(here, root) }] : [];
    });
    const flyers = names.map(({ text, there, here }, i) => {
      const flyer = document.createElement('b');
      flyer.className = 'flyer';
      flyer.textContent = text;
      flyer.ariaHidden = 'true';
      root.append(flyer);
      const path = [there, here].map(([x, y]) => `translate(${x}px, ${y}px)`);
      flyer.animate({ transform: isIn ? path : path.reverse() }, { duration: MOVE, delay: (isIn ? i : names.length - 1 - i) * APART, easing: EASE, fill: 'both' });
      return flyer;
    });
    const land = (): void => {
      for (const flyer of flyers) flyer.remove();
      delete root.dataset.flying;
    };
    root.dataset.flying = '';
    const due = setTimeout(land, MOVE + names.length * APART + 20);
    return (): void => {
      clearTimeout(due);
      land();
    };
  }, [main, isIn, isFlown]);
}
