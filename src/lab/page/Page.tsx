import { forwardRef, startTransition, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { lensOf } from '../lenses/lenses.js';
import type { LabTank } from '../terms.js';
import { headOf, isSpecies, lensAt, stretchesOf, type Place } from './places.js';
import type { Remedy } from './remedies.js';
import { Section } from './Section.js';
import { SpeciesSection } from './Species.js';
import { useTried } from './useTried.js';
import { STRETCHES } from './words.js';

export interface Landing {
  /** At the head of its stretch, where it opens one, and not at the section itself. */
  atHead?: boolean;
  isSmooth?: boolean;
}

export interface PageHandle {
  land: (place: Place, landing?: Landing) => void;
}

/** Pixels under its top edge a section has to have come to be the one that is read. */
const READ_AT = 150;
/** Pixels past the page's edges its sections are drawn before they are seen. */
const AHEAD = 700;
/** Farther than this a jump goes most of the way at once: what lies between would only blur. */
const GLIDES = 900;
/** Milliseconds a glide is given to arrive before the page is read off its place again. */
const ARRIVES = 900;

const holdsStill = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** One long scroll through all six lenses, every reading at its place. `opensAt` is where it stands when it is first laid out. */
export const Page = forwardRef<
  PageHandle,
  {
    tank: LabTank;
    isOpen: boolean;
    isRunning: boolean;
    opensAt: Place | null;
    onReach: (place: Place) => void;
    onGo: (place: Place) => void;
    onAct: (remedy: Remedy, place: Place) => void;
  }
>(function Page({ tank, isOpen, isRunning, opensAt, onReach, onGo, onAct }, ref) {
  const page = useRef<HTMLDivElement>(null);
  const heldUntil = useRef(0);
  /** The section being read, and where it stood: what grows over it as the tank changes moves the page along with it. */
  const anchor = useRef<{ section: HTMLElement; top: number } | null>(null);
  /** What it is gliding to, to be sent there again where what lies between changes on the way. */
  const goal = useRef<HTMLElement | null>(null);
  const [near, setNear] = useState<ReadonlySet<string>>(new Set());
  const stretches = useMemo(() => stretchesOf(tank), [tank]);
  const order = stretches.flatMap(({ places }) => places);
  const layout = order.join();

  const land = useCallback((place: Place, { atHead = false, isSmooth = false }: Landing = {}): void => {
    const from = page.current!;
    const at = (there: Place): HTMLElement | null => from.querySelector(`[data-place="${there}"]`);
    const section = at(place) ?? at(headOf(lensAt(place)))!;
    const isFirst = section.previousElementSibling?.matches('.stretch-head') === true;
    const target = atHead && isFirst ? section.parentElement! : section;
    const top = Math.max(0, target.offsetTop);
    const isGliding = isSmooth && !holdsStill();
    const way = top - from.scrollTop;
    heldUntil.current = performance.now() + (isGliding ? ARRIVES : 100);
    if (isGliding && Math.abs(way) > GLIDES) from.scrollTop = top - Math.sign(way) * GLIDES;
    from.scrollTo({ top, behavior: isGliding ? 'smooth' : 'auto' });
    anchor.current = { section, top: section.offsetTop };
    goal.current = isGliding ? target : null;
  }, []);
  useImperativeHandle(ref, () => ({ land }), [land]);

  useLayoutEffect(() => {
    if (!anchor.current) return;
    const { section, top } = anchor.current;
    anchor.current.top = section.offsetTop;
    if (section.offsetTop === top || !section.isConnected) return;
    if (goal.current && performance.now() < heldUntil.current) {
      heldUntil.current = performance.now() + ARRIVES;
      page.current!.scrollTo({ top: goal.current.offsetTop, behavior: 'smooth' });
    } else page.current!.scrollTop += section.offsetTop - top;
  });

  const opened = useRef(opensAt);
  useLayoutEffect(() => {
    if (opened.current) land(opened.current);
  }, [land]);

  useEffect(() => {
    const watch = new IntersectionObserver(
      (entries) =>
        startTransition(() =>
          setNear((before) => {
            const now = new Set(before);
            for (const { target, isIntersecting } of entries) now[isIntersecting ? 'add' : 'delete']((target as HTMLElement).dataset.place!);
            return now;
          })
        ),
      { root: page.current, rootMargin: `${AHEAD}px 0px` }
    );
    for (const section of page.current!.querySelectorAll('[data-place]')) watch.observe(section);
    return (): void => watch.disconnect();
  }, [layout]);

  useEffect(() => {
    const scrolled = page.current!;
    let frame = 0;
    let last: string | undefined;
    const read = (): void => {
      frame = 0;
      if (performance.now() < heldUntil.current) return;
      const sections = [...scrolled.querySelectorAll<HTMLElement>('[data-place]')];
      const isAtFoot = scrolled.scrollTop + scrolled.clientHeight > scrolled.scrollHeight - 4;
      const at = isAtFoot ? sections.at(-1) : (sections.filter(({ offsetTop }) => offsetTop <= scrolled.scrollTop + READ_AT).at(-1) ?? sections[0]);
      const place = at?.dataset.place;
      if (place === undefined || place === last) return;
      anchor.current = { section: at!, top: at!.offsetTop };
      last = place;
      onReach(place as Place);
    };
    const moved = (): void => {
      frame ||= requestAnimationFrame(read);
    };
    const taken = (): void => {
      goal.current = null;
      heldUntil.current = 0;
      last = undefined;
    };
    scrolled.addEventListener('scroll', moved, { passive: true });
    scrolled.addEventListener('wheel', taken, { passive: true });
    scrolled.addEventListener('touchmove', taken, { passive: true });
    return (): void => {
      cancelAnimationFrame(frame);
      scrolled.removeEventListener('scroll', moved);
      scrolled.removeEventListener('wheel', taken);
      scrolled.removeEventListener('touchmove', taken);
    };
  }, [onReach]);

  const inSight = order.filter((place) => near.has(place));
  const tried = useTried(tank, inSight, isOpen && !isRunning);
  const doing = useMemo(() => ({ go: onGo, act: onAct }), [onGo, onAct]);

  return (
    <div className="page" ref={page} role="region" aria-label="Every reading" tabIndex={-1}>
      {stretches.map(({ lens, places }) => (
        <section key={lens} className="stretch" data-stretch={lens} aria-labelledby={`stretch-${lens}`}>
          <header className="stretch-head">
            <h1 id={`stretch-${lens}`}>{lensOf(lens).name}</h1>
            <p>{STRETCHES[lens].says}</p>
          </header>
          {places.map((place, i) =>
            isSpecies(place) ? (
              <SpeciesSection key={place} species={place} tank={tank} isNear={near.has(place)} {...{ isRunning, tried, doing }} />
            ) : (
              <Section key={place} reading={place} tank={tank} isNear={near.has(place)} isLead={i === 0} {...{ isRunning, tried, doing }} />
            )
          )}
        </section>
      ))}
    </div>
  );
});
