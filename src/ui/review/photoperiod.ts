import type { History } from '../../keeper/index.js';

export interface TickSpan {
  from: number;
  to: number;
}

/**
 * The lit hours the run actually had, read off the buffer — the faint band
 * behind every track, so a plant's flat night and an oxygen sag read against
 * the light that caused them. Each sample holds its own hour's light, so
 * retiming the fixture moves the band from there on and leaves the hours it
 * already ran where they were.
 */
export function photoperiodSpans({ ticks, readings }: Pick<History, 'ticks'> & { readings: Pick<History['readings'], 'light'> }): TickSpan[] {
  const last = ticks[ticks.length - 1];
  if (last === undefined) return [];

  const spans: TickSpan[] = [];
  let dawn: number | null = null;

  ticks.forEach((tick, i) => {
    if (readings.light[i] > 0) {
      dawn ??= tick;
      return;
    }
    if (dawn !== null) spans.push({ from: dawn, to: tick });
    dawn = null;
  });
  if (dawn !== null) spans.push({ from: dawn, to: last + 1 });

  return spans;
}
