import React from 'react';
import {
  Fish,
  Gauge,
  LayoutGrid,
  LineChart,
  Droplets,
  Plug,
  Settings,
  SkipForward,
  FastForward,
  SlidersHorizontal,
  MoreHorizontal,
} from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { MORE_IDS, SECTIONS, TAB_IDS, type NeedTone, type SectionDef, type SectionId } from '../../nav';
import type { SpeedPreset } from '../../run';
import { Badge } from '../ui/Badge';
import { DRAWER_TOGGLE } from '../ui/Drawer';
import { INSET_FOCUS } from '../ui/focus';
import { Segmented } from '../ui/Segmented';
import { useThemeCycle } from '../ui/ThemeToggle';
import { ForwardButtons } from './ForwardButtons';
import { SPEED_OPTIONS } from './TopBar';

const ICON: Record<SectionId, typeof Fish> = {
  overview: LayoutGrid,
  water: Droplets,
  life: Fish,
  gear: Plug,
  history: LineChart,
  setup: Settings,
};

const MORE_ITEM =
  `flex h-11 items-center gap-3 rounded-control px-3 text-[14px] transition-colors ${INSET_FOCUS}`;

const ITEM =
  `relative flex flex-col items-center gap-1 rounded-control py-2 text-[10px] leading-3 transition-colors ${INSET_FOCUS}`;

function tone(active: boolean): string {
  return active ? 'bg-accent-tint text-accent' : 'text-ink-2 hover:text-ink';
}

function Dot({ tone, className = '' }: { tone: NeedTone; className?: string }): React.JSX.Element {
  return (
    <span
      aria-hidden
      className={`h-1.5 w-1.5 rounded-full ${tone === 'alert' ? 'bg-alert' : 'bg-warn'} ${className}`}
    />
  );
}

function Item({
  section,
  alert,
  onNavigate,
}: {
  section: SectionDef;
  alert: NeedTone | undefined;
  onNavigate?: () => void;
}): React.JSX.Element {
  const Glyph = ICON[section.id];
  return (
    <NavLink
      to={section.path}
      end={section.path === '/'}
      onClick={onNavigate}
      className={({ isActive }) => `${ITEM} ${tone(isActive)}`}
    >
      <span className="relative">
        <Glyph className="h-5 w-5" />
        {alert && <Dot tone={alert} className="absolute -right-1 -top-0.5" />}
      </span>
      {section.label}
    </NavLink>
  );
}

interface NavProps {
  /** Sections with an engine alert standing against them, in its tone. */
  alerts: ReadonlyMap<SectionId, NeedTone>;
}

/**
 * Six fixed items, no figures, never scrolls — a nav you can read without
 * reading it. The only live thing on it is the dot that says a section has
 * something to answer.
 */
export function IconRail({ alerts }: NavProps): React.JSX.Element {
  return (
    <nav
      aria-label="Sections"
      className="flex w-14 shrink-0 flex-col gap-0.5 overflow-hidden border-r border-hairline p-1.5"
    >
      {SECTIONS.map((section) => (
        <Item key={section.id} section={section} alert={alerts.get(section.id)} />
      ))}
    </nav>
  );
}

/** The rail on a phone: four tabs and the two that didn't fit, behind More. */
export function TabBar({
  alerts,
  moreOpen,
  onMore,
}: NavProps & { moreOpen: boolean; onMore: () => void }): React.JSX.Element {
  const moreAlert = MORE_IDS.map((id) => alerts.get(id)).find(Boolean);
  return (
    <nav
      aria-label="Sections"
      className="grid shrink-0 grid-cols-5 gap-0.5 border-t border-hairline px-1.5 pb-[env(safe-area-inset-bottom)] pt-1.5"
    >
      {SECTIONS.filter((s) => TAB_IDS.includes(s.id)).map((section) => (
        <Item key={section.id} section={section} alert={alerts.get(section.id)} />
      ))}
      <button
        type="button"
        onClick={onMore}
        aria-expanded={moreOpen}
        className={`${ITEM} ${tone(moreOpen)}`}
        {...DRAWER_TOGGLE}
      >
        <span className="relative">
          <MoreHorizontal className="h-5 w-5" />
          {moreAlert && <Dot tone={moreAlert} className="absolute -right-1 -top-0.5" />}
        </span>
        More
      </button>
    </nav>
  );
}

/**
 * What did not fit the phone's bars: the run's speed, its step and its run forward, the two
 * sections behind More, and the tunables and the theme.
 */
export function MoreSections({
  alerts,
  onNavigate,
  speed,
  onSpeedChange,
  onStep,
  onForward,
  tunablesModified,
  onTunables,
}: NavProps & {
  onNavigate: () => void;
  speed: SpeedPreset;
  onSpeedChange: (speed: SpeedPreset) => void;
  /** Steps a day and closes the sheet, so the day it stepped is what shows. */
  onStep: () => void;
  /** Runs the tank forward under its keeper, the sheet out of the way likewise. */
  onForward: (days: number) => void;
  tunablesModified: number;
  onTunables: () => void;
}): React.JSX.Element {
  return (
    <div className="flex flex-col p-1.5">
      <div className={`${MORE_ITEM} text-ink`}>
        <Gauge className="h-5 w-5 text-ink-2" />
        Speed
        <Segmented
          ariaLabel="Speed"
          options={SPEED_OPTIONS}
          value={speed}
          onChange={onSpeedChange}
          className="ml-auto h-8"
        />
      </div>
      <button type="button" onClick={onStep} className={`${MORE_ITEM} text-ink hover:bg-surface-2`}>
        <SkipForward className="h-5 w-5 text-ink-2" />
        Step a day
        <span className="ml-auto text-[13px] text-ink-3">+1 d</span>
      </button>
      <div className={`${MORE_ITEM} text-ink`}>
        <FastForward className="h-5 w-5 text-ink-2" />
        Run forward
        <ForwardButtons onForward={onForward} className="ml-auto" />
      </div>
      <div aria-hidden className="mx-3 my-1 border-t border-hairline" />

      {SECTIONS.filter((s) => MORE_IDS.includes(s.id)).map((section) => {
        const Glyph = ICON[section.id];
        const alert = alerts.get(section.id);
        return (
          <NavLink
            key={section.id}
            to={section.path}
            onClick={onNavigate}
            className={({ isActive }) =>
              `${MORE_ITEM} ${isActive ? 'bg-accent-tint text-accent' : 'text-ink hover:bg-surface-2'}`
            }
          >
            <Glyph className="h-5 w-5 text-ink-2" />
            {section.label}
            {alert && <Dot tone={alert} />}
          </NavLink>
        );
      })}

      <button
        type="button"
        onClick={onTunables}
        className={`${MORE_ITEM} text-ink hover:bg-surface-2`}
        {...DRAWER_TOGGLE}
      >
        <SlidersHorizontal className="h-5 w-5 text-ink-2" />
        Tunables
        {tunablesModified > 0 && <Badge count={tunablesModified} tone="accent" />}
      </button>

      <ThemeRow />
    </div>
  );
}

function ThemeRow(): React.JSX.Element {
  const { Icon, name, label, cycle } = useThemeCycle();
  return (
    <button
      type="button"
      onClick={cycle}
      aria-label={label}
      className={`${MORE_ITEM} text-ink hover:bg-surface-2`}
    >
      <Icon className="h-5 w-5 text-ink-2" />
      Theme
      <span className="ml-auto text-[13px] text-ink-3">{name}</span>
    </button>
  );
}
