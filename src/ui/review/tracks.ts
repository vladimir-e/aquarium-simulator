/**
 * The four tracks the spine and History stack over one shared x-axis: which
 * vitals each draws, and the series extraction the SVG renders from. Each
 * series is normalised to its own extent — NH₃ (~0.1 ppm) and NO₃ (~40 ppm)
 * share a track but not a scale, so every line reads its own trend, and the
 * extent is stated in the caption rather than left implied.
 */

import { ALGAE, ALGAE_KINDS } from '../../simulation/index.js';
import { DECIMALS } from '../readings/index.js';
import type { History } from '../../keeper/index.js';
import { BLOOM_READING, type ReadingId } from '../../readings/index.js';
import { recorded } from '../run/index.js';
import type { AlertKind } from './category.js';

export interface TrackSeries {
  /** The history's reading it draws. */
  reading: ReadingId;
  label: string;
  /** Precision the caption reads this line to — a reading's own, where it has one. */
  decimals: number;
}

export interface TrackDef {
  id: string;
  title: string;
  /** Terse label for the phone's chip row. */
  shortLabel: string;
  series: TrackSeries[];
  /** Alert kinds this track's data explains. */
  alertKinds: AlertKind[];
}

export const TRACKS: TrackDef[] = [
  {
    id: 'nitrogen',
    title: 'Nitrogen',
    shortLabel: 'cycle',
    alertKinds: ['ammonia', 'nitrite', 'nitrate'],
    series: [
      { reading: 'tan', label: 'NH₃', decimals: DECIMALS.ammonia },
      { reading: 'no2', label: 'NO₂', decimals: DECIMALS.nitrite },
      { reading: 'no3', label: 'NO₃', decimals: DECIMALS.nitrate },
    ],
  },
  {
    id: 'ph-co2',
    title: 'pH, KH, GH & CO₂',
    shortLabel: 'pH·CO₂',
    alertKinds: ['co2'],
    series: [
      { reading: 'ph', label: 'pH', decimals: DECIMALS.ph },
      { reading: 'kh', label: 'KH', decimals: DECIMALS.kh },
      { reading: 'gh', label: 'GH', decimals: DECIMALS.gh },
      { reading: 'co2', label: 'CO₂', decimals: DECIMALS.co2 },
    ],
  },
  {
    id: 'o2-temp',
    title: 'O₂, temp & level',
    shortLabel: 'O₂·temp',
    alertKinds: ['oxygen', 'water'],
    series: [
      { reading: 'o2', label: 'O₂', decimals: DECIMALS.oxygen },
      { reading: 'temp', label: 'temp', decimals: DECIMALS.temperature },
      { reading: 'level', label: 'level', decimals: DECIMALS.level },
    ],
  },
  {
    id: 'population',
    title: 'Populations',
    shortLabel: 'pop.',
    alertKinds: ['algae'],
    series: [
      { reading: 'fish', label: 'all fish', decimals: 0 },
      { reading: 'fry', label: 'fry', decimals: 0 },
      { reading: 'plants', label: 'plants', decimals: 0 },
      ...ALGAE_KINDS.map(
        (kind): TrackSeries => ({
          reading: BLOOM_READING[kind],
          label: ALGAE[kind].name.toLowerCase(),
          decimals: DECIMALS[kind],
        })
      ),
    ],
  },
];

/** Series colours, by position within their track — never a status colour. */
export const TRACK_COLORS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
];

export interface TrackPair {
  id: string;
  label: string;
  tracks: TrackDef[];
}

/**
 * A phone has room for two tracks at a time, so the four are dealt into two
 * pairs the chip row picks between — the stocks a keeper acts on first, then
 * the dissolved side of the same tank.
 */
export const TRACK_PAIRS: TrackPair[] = [
  { id: 'life', label: 'cycle & life', tracks: [TRACKS[0], TRACKS[3]] },
  { id: 'gases', label: 'gases & water', tracks: [TRACKS[1], TRACKS[2]] },
];

export interface Extent {
  min: number;
  max: number;
}

/** What a series spans, null where it holds no value. */
export function seriesExtent(values: readonly (number | null)[]): Extent | null {
  let extent: Extent | null = null;
  for (const v of values) {
    if (v === null) continue;
    extent = extent === null ? { min: v, max: v } : { min: Math.min(extent.min, v), max: Math.max(extent.max, v) };
  }
  return extent;
}

/** Steps of a line's printed precision a track spans at the least. */
const FLAT_STEPS = 4;

/**
 * Value → 0..1 within its extent, the span held to at least a few steps of
 * the precision the caption prints the line at: a line that prints one figure end
 * to end, or moves a step or two of it, stays near flat and centred rather than
 * stretching to full height, and a line of zeros lies on the baseline.
 */
export function normalize(value: number, extent: Extent, decimals: number): number {
  const span = Math.max(extent.max - extent.min, FLAT_STEPS * 10 ** -decimals);
  const floor = Math.max(Math.min(0, extent.min), (extent.min + extent.max - span) / 2);
  return (value - floor) / span;
}

/** One line of a track: its colour, its samples, and the extent it is drawn to. */
export interface TrackLine {
  key: string;
  label: string;
  decimals: number;
  color: string;
  /** A sample each, null where the tank had nothing to read. */
  values: (number | null)[];
  extent: Extent | null;
}

/** The track's lines over a window of history, in the order they are drawn. */
export function trackLines(history: History, def: TrackDef): TrackLine[] {
  return def.series.map(({ reading, label, decimals }, i) => {
    const values = recorded(history, reading);
    return {
      key: reading,
      label,
      decimals,
      color: TRACK_COLORS[i % TRACK_COLORS.length],
      values,
      extent: seriesExtent(values),
    };
  });
}
