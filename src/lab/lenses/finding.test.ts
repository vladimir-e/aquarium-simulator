import { describe, expect, it } from 'vitest';
import { getMassFromPpm, type SimulationState } from '../../index.js';
import { PRESETS } from '../../presets/index.js';
import { edgesOf, limitOf, type Edges } from '../hands/bands.js';
import { GAUGE_IDS, readAll, sayWithUnit, type GaugeId, type Reads } from '../hands/gauges.js';
import { leadFor } from '../hands/lead.js';
import { hourFrom } from '../tank/hour.js';
import { freshTank } from '../tank/tank.js';
import { fishOf, tankOf } from '../testing.js';
import { sayAmountWithUnit } from './amounts.js';
import { sayCause } from './causes.js';
import { findingOf, isTold, mostWrong } from './finding.js';

const NEONS = tankOf({ initialTemperature: 24, filter: { enabled: true } }, ...fishOf(6, 'neon_tetra'));
const EDGES = edgesOf(NEONS);

/** Every figure in the middle of its band. */
const CALM = Object.fromEntries(
  GAUGE_IDS.map((id) => {
    const { low, high } = EDGES[id] ?? {};
    return [id, low && high ? (low.watch + high.watch) / 2 : low ? low.watch * 1.2 : 0];
  })
) as Reads;

const wrong = (written: Partial<Record<GaugeId, number>>): ReturnType<typeof mostWrong> => mostWrong({ ...CALM, ...written }, EDGES);
/** So far from the edge of a band toward its alert line, and past it. */
const out = (id: GaugeId, side: 'low' | 'high', far: number): number => {
  const { watch, alert } = EDGES[id]![side]!;
  return watch + (alert - watch) * far;
};

const withNitrite = (ppm: number): SimulationState => ({ ...NEONS, resources: { ...NEONS.resources, nitrite: getMassFromPpm(ppm, NEONS.resources.water) } });

describe('the figure furthest out of its band', () => {
  it('is none in a calm tank', () => {
    expect(wrong({})).toBeNull();
  });

  it('is the one further out, by its own band', () => {
    expect(wrong({ nitrite: out('nitrite', 'high', 0.3), nitrate: out('nitrate', 'high', 0.8) })).toMatchObject({ gauge: 'nitrate', severity: 'watch' });
    expect(wrong({ nitrite: out('nitrite', 'high', 0.8), nitrate: out('nitrate', 'high', 0.3) })).toMatchObject({ gauge: 'nitrite', side: 'high' });
  });

  it('is an alert before any watch', () => {
    expect(wrong({ nitrite: out('nitrite', 'high', 0.95), level: out('level', 'low', 1.1) })).toMatchObject({ gauge: 'level', severity: 'alert' });
  });

  it('is the graver of two as far out', () => {
    const even: Edges = { ...EDGES, nitrite: { high: { watch: 1, alert: 2 } }, nitrate: { high: { watch: 10, alert: 20 } } };
    expect(mostWrong({ ...CALM, nitrite: 1.5, nitrate: 15 }, even)?.gauge).toBe('nitrite');
    expect(mostWrong({ ...CALM, nitrite: 3, nitrate: 30 }, even)?.gauge).toBe('nitrite');
  });

  it('has a sentence for every band there is', () => {
    const states = [NEONS, ...PRESETS.map(({ id }) => freshTank(id).state)];
    for (const state of states) {
      for (const [id, sides] of Object.entries(edgesOf(state)) as [GaugeId, Edges[GaugeId]][]) for (const side of Object.keys(sides!)) expect([id, side, isTold(id, side as 'low')]).toEqual([id, side, true]);
    }
  });
});

describe('the finding', () => {
  const { watch, alert } = EDGES.nitrite!.high!;

  it('says a watch: where it stands, its band, and what fed and drained it most', () => {
    const state = withNitrite((watch + alert) / 2);
    const hour = hourFrom(state, { schedule: [] });
    const { feeds, drains } = hour.ledgers.nitrite;
    const { severity, chip, sentence, lines } = findingOf(state, hour);
    expect([severity, chip]).toEqual(['watch', `Watch, over ${watch.toFixed(2)}`]);
    expect(sentence).toBe(`Nitrite is standing at ${sayWithUnit('nitrite', (watch + alert) / 2)}`);
    expect(lines[0]).toBe(`Its band ends at ${sayWithUnit('nitrite', watch)}. It alerts past ${alert.toFixed(2)}.`);
    const said = (rows: typeof feeds): string => (rows[0] ? `${sayCause(rows[0])}, ${sayAmountWithUnit('nitrite', rows[0].amount)}` : 'Nothing');
    expect(lines[1]).toContain(said(feeds));
    expect(lines[2]).toContain(said(drains));
  });

  it('says an alert past the alert line', () => {
    expect(findingOf(withNitrite(alert * 2), null)).toMatchObject({ severity: 'alert', chip: `Alert, over ${alert.toFixed(2)}`, lines: [expect.any(String)] });
  });

  it('names who a range belongs to', () => {
    const cold = tankOf({ initialTemperature: 18, filter: { enabled: true } }, ...fishOf(6, 'neon_tetra'));
    expect(findingOf(cold, null).lines[0]).toBe(`Neons need at least ${sayWithUnit('temperature', limitOf(edgesOf(cold).temperature!.low!))}.`);
  });

  it('is calm where nothing is out, and says so of nobody', () => {
    expect(mostWrong(readAll(NEONS), EDGES)).toBeNull();
    expect(findingOf(NEONS, null)).toMatchObject({ severity: 'safe', sentence: 'Nothing is out of its band', lines: [expect.stringContaining('6 fish')] });
    expect(findingOf(tankOf({}), null).sentence).toBe('Nobody lives here yet');
  });

  it('is what the first verb puts right', () => {
    expect(leadFor(withNitrite(alert * 2), { schedule: [] })).toMatchObject({ reach: { hand: 'waterChange' }, result: expect.stringMatching(/^nitrite /) });
    const off = { ...withNitrite(alert * 2), equipment: { ...NEONS.equipment, filter: { ...NEONS.equipment.filter, enabled: false } } };
    expect(leadFor(off, { schedule: [] })).toMatchObject({ reach: { hand: 'filter' }, result: expect.stringMatching(/^nitrite is at /) });
  });
});
