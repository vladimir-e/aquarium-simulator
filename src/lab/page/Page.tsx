import { forwardRef, startTransition, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { lensOf } from '../lenses/lenses.js';
import { useTable } from '../tank/useTable.js';
import type { LabTank, Reach } from '../terms.js';
import type { Species } from '../draw/catalogue.js';
import { isSpecies, lensAt, stretchesOf, type Place } from './places.js';
import { Section } from './Section.js';
import { SpeciesSection } from './Species.js';
import { STRETCHES } from './words.js';

export interface Landing {
  /** At the head of its stretch, where it opens one, and not at the section itself. */
  atHead?: boolean;
  isSmooth?: boolean;
}

export interface PageHandle {
  land: (place: Place, landing?: Landing) => void;
}

/** Pixels of a section left under the page's top edge for as long as it is the one that is read. */
const LEFT_TO_READ = 60;
/** Pixels the page may be moved by and still stand where it landed: near its foot a section never comes up to the top. */
const NUDGED = 24;
/** Pixels past the page's edges its sections are drawn before they are seen. */
const AHEAD = 700;
/** Farther than this a jump goes most of the way at once: what lies between would only blur. */
const GLIDES = 900;
/** Milliseconds a page holds still before what could be done on it is tried: the way there costs nothing. */
const SETTLES = 700;
/** Milliseconds a glide is given to arrive before the page is read off its place again. */
const ARRIVES = 900;

const holdsStill = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const footOf = ({ scrollHeight, clientHeight }: HTMLElement): number => scrollHeight - clientHeight;

/** Whether nobody has moved the page from where it was left by more than so much: one that grew shorter moves up by itself. */
const isLeftAt = (page: HTMLElement, at: number, slack: number): boolean => Math.abs(page.scrollTop - at) <= slack || (page.scrollTop < at && page.scrollTop >= footOf(page) - 1);

/** One long scroll through all six lenses, every reading at its place. `opensAt` is where it stands when it is first laid out. */
export const Page = forwardRef<
  PageHandle,
  {
    tank: LabTank;
    /** Out of sight, off the plate's edge, and out of reach. Told once it has come to rest there or here: every element of the page has it to take in, and the move has no time for that. */
    isAway: boolean;
    isOpen: boolean;
    isRunning: boolean;
    opensAt: Place | null;
    onReach: (place: Place) => void;
    onGo: (place: Place) => void;
    onAct: (reach: Reach, place: Place) => void;
  }
>(function Page({ tank, isAway, isOpen, isRunning, opensAt, onReach, onGo, onAct }, ref) {
  const page = useRef<HTMLDivElement>(null);
  const heldUntil = useRef(0);
  /** The section being read, and where it stood: what grows over it as the tank changes moves the page along with it. */
  const anchor = useRef<{ section: HTMLElement; top: number } | null>(null);
  /** What it is gliding to, to be sent there again where what lies between changes on the way. */
  const goal = useRef<HTMLElement | null>(null);
  /** What it landed on by itself, what it brought to its top edge for that, and where that left it. */
  const landed = useRef<{ section: HTMLElement; target: HTMLElement; at: number } | null>(null);
  /** Asked for before it was on the page, which is behind its tank while nobody reads it. */
  const awaited = useRef<Place | null>(null);
  const [near, setNear] = useState<ReadonlySet<string>>(new Set());
  /** Those gone into, each drawn large from then on: nothing on the page shrinks while it is read. */
  const [large, setLarge] = useState<ReadonlySet<Species>>(() => new Set(opensAt && isSpecies(opensAt) ? [opensAt] : []));
  const stretches = useMemo(() => stretchesOf(tank), [tank]);
  const order = stretches.flatMap(({ places }) => places);
  const layout = order.join();

  const land = useCallback((place: Place, { atHead = false, isSmooth = false }: Landing = {}): void => {
    const from = page.current!;
    const at = (there: Place): HTMLElement | null => from.querySelector(`[data-place="${there}"]`);
    const section = at(place) ?? from.querySelector<HTMLElement>(`[data-stretch="${lensAt(place)}"] [data-place]`)!;
    if (isSpecies(place)) setLarge((before) => (before.has(place) ? before : new Set([...before, place])));
    awaited.current = at(place) ? null : place;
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
    landed.current = { section, target, at: Math.min(top, footOf(from)) };
  }, []);
  useImperativeHandle(ref, () => ({ land }), [land]);

  useLayoutEffect(() => {
    if (!anchor.current) return;
    const { section, top } = anchor.current;
    const all = page.current!;
    const isGliding = goal.current !== null && performance.now() < heldUntil.current;
    anchor.current.top = section.offsetTop;
    if (!section.isConnected) return;
    if (!isGliding && landed.current && isLeftAt(all, landed.current.at, 1)) {
      all.scrollTop = landed.current.target.offsetTop;
      landed.current.at = all.scrollTop;
      return;
    }
    if (section.offsetTop === top) return;
    if (isGliding) {
      heldUntil.current = performance.now() + ARRIVES;
      all.scrollTo({ top: goal.current!.offsetTop, behavior: 'smooth' });
    } else all.scrollTop += section.offsetTop - top;
    if (landed.current) landed.current.at += section.offsetTop - top;
  });

  useLayoutEffect(() => {
    if (awaited.current && page.current!.querySelector(`[data-place="${awaited.current}"]`)) land(awaited.current);
  }, [layout, land]);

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
      if (awaited.current || performance.now() < heldUntil.current) return;
      const sections = [...scrolled.querySelectorAll<HTMLElement>('[data-place]')];
      const isNudged = landed.current?.section.isConnected === true && isLeftAt(scrolled, landed.current.at, NUDGED);
      if (!isNudged) landed.current = null;
      const isAtFoot = scrolled.scrollTop > footOf(scrolled) - 4;
      const at = isNudged ? landed.current!.section : isAtFoot ? sections.at(-1) : sections.find(({ offsetTop, offsetHeight }) => offsetTop + offsetHeight > scrolled.scrollTop + LEFT_TO_READ);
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
      awaited.current = null;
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

  const tried = useTable(tank, isOpen && !isRunning ? 'all' : null, SETTLES);
  const doing = useMemo(() => ({ go: onGo, act: onAct }), [onGo, onAct]);

  return (
    <div className="page" ref={page} role="region" aria-label="Every reading" tabIndex={-1} aria-hidden={isAway}>
      <div {...(isAway && { inert: '' })}>
        {stretches.map(({ lens, places }) => (
          <section key={lens} className="stretch" data-stretch={lens} aria-labelledby={`stretch-${lens}`}>
            <header className="stretch-head">
              <h1 id={`stretch-${lens}`}>{lensOf(lens).name}</h1>
              <p>{STRETCHES[lens].says}</p>
            </header>
            {places.map((place, i) =>
              isSpecies(place) ? (
                <SpeciesSection key={place} species={place} tank={tank} isNear={near.has(place)} isLead={i === 0} isLarge={i === 0 || large.has(place)} {...{ isRunning, tried, doing }} />
              ) : (
                <Section key={place} reading={place} tank={tank} isNear={near.has(place)} isLead={i === 0} {...{ isRunning, tried, doing }} />
              )
            )}
          </section>
        ))}
      </div>
    </div>
  );
});
