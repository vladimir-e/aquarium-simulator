import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** The move between the two arrangements, in milliseconds. */
const MOVE = 560;
const EASE = 'cubic-bezier(.32,.72,0,1)';
/** Milliseconds each name leaves after the one before it. They all land with the last. */
const APART = 14;
/** Milliseconds past the move the last of it has faded. */
const SETTLING = 90;

/** Where the words of an element stand in the plate, once whatever carries it has come to rest: the move carries the recorder off, and its text would be measured on the way. */
function wordsIn(element: HTMLElement, root: HTMLElement): [x: number, y: number] {
  const words = document.createRange();
  words.selectNodeContents(element);
  const [box, all] = [words.getBoundingClientRect(), root.getBoundingClientRect()];
  const scale = all.width / root.offsetWidth;
  const carrier = element.closest('.systems');
  const { m41, m42 } = new window.DOMMatrix(carrier ? window.getComputedStyle(carrier).transform : undefined);
  return [(box.left - all.left) / scale - m41, (box.top - all.top) / scale - m42];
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
      return here ? [{ text: there.textContent!, there: wordsIn(there, root), here: wordsIn(here, root) }] : [];
    });
    const flyers = names.map(({ text, there, here }, i) => {
      const flyer = document.createElement('b');
      flyer.className = 'flyer';
      flyer.textContent = text;
      flyer.ariaHidden = 'true';
      root.append(flyer);
      const [ownX, ownY] = wordsIn(flyer, root);
      const path = [there, here].map(([x, y]) => `translate(${x - ownX}px, ${y - ownY}px)`);
      flyer.animate({ transform: isIn ? path : path.reverse() }, { duration: MOVE - (names.length - 1) * APART, delay: (isIn ? i : names.length - 1 - i) * APART, easing: EASE, fill: 'both' });
      return flyer;
    });
    const land = (): void => {
      for (const flyer of flyers) flyer.remove();
      delete root.dataset.flying;
    };
    root.dataset.flying = '';
    const due = setTimeout(land, MOVE);
    return (): void => {
      clearTimeout(due);
      land();
    };
  }, [main, isIn, isFlown]);
}
