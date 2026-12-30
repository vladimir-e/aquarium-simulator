import React from 'react';
import { BookOpen, Github, Pause, Play, SkipForward, SlidersHorizontal, TriangleAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PRESETS, type PresetId } from '../../../presets/authoring.js';
import { DOCS_URL, REPO_URL, type Need } from '../../nav';
import { usePresetLoad } from '../../hooks/usePresetLoad';
import { SPEED_LABELS, SPEED_PRESETS, type SpeedPreset } from '../../run';
import { formatDayClock } from '../../utils/clock';
import { Badge } from '../ui/Badge';
import { DRAWER_TOGGLE } from '../ui/Drawer';
import { Segmented } from '../ui/Segmented';
import { Select } from '../ui/Select';
import { ThemeToggle } from '../ui/ThemeToggle';
import { CONTROL_FOCUS } from '../ui/focus';
import { ForwardButtons } from './ForwardButtons';

export const SPEED_OPTIONS = SPEED_PRESETS.map((preset) => ({
  value: preset,
  label: SPEED_LABELS[preset],
}));

const CONTROL =
  `flex h-8 items-center gap-1.5 rounded-control border border-hairline px-2 text-[13px] text-ink transition-colors hover:bg-surface-2 ${CONTROL_FOCUS}`;
const ICON = `${CONTROL} w-8 justify-center px-0 text-ink-2 hover:text-ink`;

interface TopBarProps {
  tick: number;
  isPlaying: boolean;
  speed: SpeedPreset;
  onPlayPause: () => void;
  onStep: () => void;
  onForward: (days: number) => void;
  onSpeedChange: (speed: SpeedPreset) => void;
  /** Worst first, as the engine latched them. */
  needs: Need[];
  actOpen: boolean;
  /** The last verb committed and its amount, once one has been. */
  actLabel: string | null;
  onAct: () => void;
  tunablesOpen: boolean;
  tunablesModified: number;
  onTunables: () => void;
}

/**
 * The one place the run is driven from. The transport sits centre because it
 * is touched every session and should be where the thumb left it; nothing here
 * carries a live figure except the clock and the count of what needs the
 * keeper. A tablet keeps the step as its glyph; a phone keeps play and the
 * clock, and finds the speed, the step and the run forward in the More sheet;
 * short of a wide screen the run forward is on Setup. The right side
 * gives way by the room it has, least needed first — the needs word, the ⌘K
 * hint, the links and the theme Setup also carries — so Act keeps its label.
 */
export function TopBar({
  tick,
  isPlaying,
  speed,
  onPlayPause,
  onStep,
  onForward,
  onSpeedChange,
  needs,
  actOpen,
  actLabel,
  onAct,
  tunablesOpen,
  tunablesModified,
  onTunables,
}: TopBarProps): React.JSX.Element {
  const { current, request } = usePresetLoad();
  const tone = needs[0]?.tone ?? 'warn';

  return (
    <header className="grid h-12 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 border-b border-hairline px-2">
      <Select
        ariaLabel="Tank preset"
        value={current}
        onChange={(v) => request(v as PresetId)}
        options={PRESETS.map((preset) => ({ value: preset.id, label: preset.name }))}
        className="w-full max-w-[10rem]"
        selectClassName="h-8 truncate border-transparent hover:border-hairline"
      />

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onPlayPause}
          aria-label={isPlaying ? 'Pause' : 'Play'}
          className={ICON}
        >
          {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={onStep}
          aria-label="+1 d"
          className={`${CONTROL} max-md:hidden max-lg:w-8 max-lg:justify-center max-lg:px-0`}
        >
          <SkipForward className="h-3.5 w-3.5 text-ink-2" />
          <span className="max-lg:hidden">+1 d</span>
        </button>
        <ForwardButtons onForward={onForward} className="max-xl:hidden" />

        <p className="whitespace-nowrap px-1.5 text-[15px] tabular-nums max-md:px-0">
          {formatDayClock(tick)}
          <span className="ml-2 text-[13px] text-ink-2 max-lg:hidden">tick {tick}</span>
        </p>

        <Segmented
          ariaLabel="Speed"
          options={SPEED_OPTIONS}
          value={speed}
          onChange={onSpeedChange}
          className="h-8 max-md:hidden"
        />
      </div>

      <div className="@container flex min-w-0 items-center justify-end gap-1.5">
        {needs.length > 0 && (
          <Link
            to="/"
            className={`${CONTROL} shrink-0 ${tone === 'alert' ? 'text-alert' : 'text-warn'} max-md:hidden`}
            aria-label={`${needs.length} needs you`}
          >
            <TriangleAlert className="h-3.5 w-3.5" />
            <span className="whitespace-nowrap @max-[29rem]:hidden">Needs you</span>
            <Badge count={needs.length} tone={tone} />
          </Link>
        )}
        <button
          type="button"
          onClick={onAct}
          aria-label={actLabel === null ? 'Act' : `Act — ${actLabel}`}
          aria-expanded={actOpen}
          className={`${CONTROL} min-w-16 max-w-[13rem] border-transparent bg-accent-tint font-medium text-accent`}
          {...DRAWER_TOGGLE}
        >
          <span className="truncate">{actLabel ?? 'Act'}</span>
          <span className="shrink-0 text-ink-3 @max-[25rem]:hidden">⌘K</span>
        </button>
        <button
          type="button"
          onClick={onTunables}
          aria-label="Tunables"
          aria-expanded={tunablesOpen}
          className={`${ICON} shrink-0 ${tunablesModified > 0 ? 'w-auto gap-1 px-2' : ''} max-md:hidden`}
          {...DRAWER_TOGGLE}
        >
          <SlidersHorizontal className="h-4 w-4" />
          {tunablesModified > 0 && <Badge count={tunablesModified} tone="accent" />}
        </button>
        <ThemeToggle className="shrink-0 max-md:hidden @max-[18rem]:hidden" />
        <a
          href={DOCS_URL}
          target="_blank"
          rel="noreferrer"
          aria-label="Documentation"
          className={`${ICON} shrink-0 max-md:hidden @max-[23rem]:hidden`}
        >
          <BookOpen className="h-4 w-4" />
        </a>
        <a
          href={REPO_URL}
          target="_blank"
          rel="noreferrer"
          aria-label="Source on GitHub"
          className={`${ICON} shrink-0 max-md:hidden @max-[23rem]:hidden`}
        >
          <Github className="h-4 w-4" />
        </a>
      </div>
    </header>
  );
}
