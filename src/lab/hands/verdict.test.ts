import { describe, expect, it } from 'vitest';
import type { SimulationState } from '../../index.js';
import { fishOf, tankOf } from '../testing.js';
import { HOURS_AHEAD, type Forecast } from './forecast.js';
import { edgesOf, limitOf, severityOf, type Edges } from '../bands/bands.js';
import { GAUGE_IDS, readAll, sayEdgeWithUnit, sayWithUnit, type GaugeId } from '../bands/gauges.js';
import { reached } from './index.js';
import { outcome, verdict, type Stand, type Verdict } from './verdict.js';

type Written = Partial<Record<GaugeId, number | ((hour: number) => number)>>;

const hours = (read: (hour: number) => number): number[] => Array.from({ length: HOURS_AHEAD + 1 }, (_, hour) => read(hour));

/** Two days of the figures written, and of ones nothing is wrong with. */
function days(edges: Edges, written: Written): Forecast {
  const calm = (id: GaugeId): number => {
    const { low, high } = edges[id] ?? {};
    return low && high ? (low.watch + high.watch) / 2 : low ? low.watch * 1.1 : 0;
  };
  return Object.fromEntries(
    GAUGE_IDS.map((id) => {
      const value = written[id] ?? calm(id);
      return [id, hours(typeof value === 'number' ? (): number => value : value)];
    })
  ) as unknown as Forecast;
}

const standOf = (state: SimulationState): Stand => ({ reads: readAll(state), edges: edgesOf(state) });

const NEONS = tankOf({ initialTemperature: 24 }, ...fishOf(6, 'neon_tetra'));
const { edges: EDGES } = standOf(NEONS);
const at = (id: GaugeId, side: 'low' | 'high'): number => limitOf(EDGES[id]![side]!);

/** One tank whose two days go one way left alone and another with an act done. */
const judge = (left: Written, done: Written): Verdict | null => verdict(standOf(NEONS), standOf(NEONS), { left: days(EDGES, left), done: days(EDGES, done) });

describe('the verdict', () => {
  it('names the fish a change is too cold for, and when it is over', () => {
    const cold = at('temperature', 'low') - 3;
    expect(judge({}, { temperature: (hour) => (hour < 5 ? cold : at('temperature', 'low') + 2) })).toEqual({
      harm: true,
      text: `Temperature drops to ${sayWithUnit('temperature', cold)}, under the ${sayEdgeWithUnit('temperature', at('temperature', 'low'))} the neon tetras need. It is back in 5 hours.`,
    });
  });

  it('does not call a fish safe that is only safe by night', () => {
    const most = at('ph', 'high');
    expect(judge({}, { ph: (hour) => (hour % 24 < 12 ? most + 0.4 : most - 0.4) })).toMatchObject({ harm: true, text: expect.stringMatching(/^pH rises to .* Two days on, it is still there\.$/) });
  });

  it('has nothing to say of an act that takes nothing past its line', () => {
    expect(judge({}, { nitrate: at('nitrate', 'high') * 0.6 })).toBeNull();
  });

  it('says what an act puts right, and how long it would have stood', () => {
    const line = at('nitrite', 'high');
    expect(judge({ nitrite: (hour) => (hour < 10 ? line * 2 : line / 2) }, { nitrite: line / 2 })).toEqual({
      harm: false,
      text: `Nitrite comes back under ${sayEdgeWithUnit('nitrite', line)}. Left alone it is past that for 10 of the next ${HOURS_AHEAD} hours.`,
    });
  });

  it('takes a figure already out and going further for harm, ahead of any relief', () => {
    const [ammonia, nitrite] = [at('freeAmmonia', 'high'), at('nitrite', 'high')];
    const said = judge({ freeAmmonia: ammonia * 2, nitrite: nitrite * 2 }, { freeAmmonia: ammonia * 6, nitrite: nitrite / 2 });
    expect(said).toMatchObject({ harm: true, text: expect.stringMatching(/^Free ammonia rises to .*, not .*\. Over .* is dangerous\.$/) });
  });

  it('takes a figure out far longer than it would have been for harm', () => {
    const over = at('nitrite', 'high') * 2;
    expect(judge({ nitrite: (hour) => (hour < 3 ? over : 0) }, { nitrite: (hour) => (hour < 20 ? over : 0) })).toMatchObject({ harm: true, text: expect.stringMatching(/for 20 hours, not 3\.$/) });
  });

  it('says nothing of a figure out either way by about as much', () => {
    const over = at('nitrite', 'high') * 2;
    expect(judge({ nitrite: over }, { nitrite: over + 0.02 })).toBeNull();
  });

  it('puts a figure on its way to its line ahead of a relief', () => {
    const line = at('freeAmmonia', 'high');
    const said = judge({ freeAmmonia: 0, nitrite: 9 }, { freeAmmonia: line * 0.7, nitrite: 0 });
    expect(said).toMatchObject({ harm: false, text: expect.stringMatching(/^Free ammonia rises to .* Over .* is dangerous\. Nitrite comes back under /) });
  });

  it('puts one that would have come down and does not ahead of a relief', () => {
    const line = at('freeAmmonia', 'high');
    const said = judge({ freeAmmonia: (hour) => (hour < 12 ? line / 2 : 0), nitrite: 9 }, { freeAmmonia: line / 2, nitrite: 0 });
    expect(said).toMatchObject({ harm: false, text: expect.stringMatching(/^Free ammonia averages .* over the second day, not .* Nitrite comes back under /) });
  });

  it('does not take a swing at another hour for a worse one', () => {
    const swing = (shift: number) => (hour: number): number => at('oxygen', 'low') + 3 + 2 * Math.sin(((hour + shift) / 24) * 2 * Math.PI);
    expect(judge({ oxygen: swing(0), nitrite: 9 }, { oxygen: swing(12), nitrite: 0 })?.text).toMatch(/^Nitrite comes back under /);
  });

  it('does not mind a figure that moves about the middle of its range', () => {
    const middle = (at('temperature', 'low') + at('temperature', 'high')) / 2;
    const said = judge({ temperature: middle, nitrite: 9 }, { temperature: middle - 1.5, nitrite: 0 });
    expect(said?.text).toMatch(/^Nitrite comes back under /);
  });

  /** A tank too warm for one of two species, before and after a hand that changes which it holds. */
  const [warm, tooWarmFor] = ((): [number, 'neon_tetra' | 'angelfish'] => {
    const most = (['neon_tetra', 'angelfish'] as const).map((species) => ({ species, celsius: ((edgesOf(tankOf({}, ...fishOf(1, species))).temperature!.high!.watch - 32) * 5) / 9 }));
    const [least, other] = most.sort((a, b) => a.celsius - b.celsius) as [(typeof most)[0], (typeof most)[0]];
    return [(least.celsius + other.celsius) / 2, least.species];
  })();
  const hardy = tooWarmFor === 'neon_tetra' ? 'angelfish' : 'neon_tetra';
  const hot = tankOf({ initialTemperature: warm }, ...fishOf(1, hardy));
  const mixed = reached(hot, { hand: 'addFish', settings: { species: tooWarmFor, count: 2, sex: null, size: 60 } });
  const still = (state: SimulationState): Forecast => days(edgesOf(state), { temperature: readAll(state).temperature! });

  it.each([['the hour it is done', false], ['over the two days', true]])('warns of a fish put in water too warm for it, %s', (_, isRun) => {
    expect(mixed).not.toBe(hot);
    const run = isRun ? { left: still(hot), done: still(mixed) } : null;
    expect(verdict(standOf(hot), standOf(mixed), run)).toMatchObject({ harm: true, text: expect.stringMatching(/^Temperature stands at .*, over the .* can take\./) });
  });

  it('says so when the last fish that minded is taken out', () => {
    const run = { left: still(mixed), done: still(hot) };
    expect(verdict(standOf(mixed), standOf(hot), run)).toMatchObject({ harm: false, text: expect.stringMatching(/^Temperature stands at .* can take\. Nothing left here minds it\.$/) });
  });
});

describe('how a figure stands', () => {
  it('is safe, watched and past its alert line in that order, from either side', () => {
    const stepped = (Object.keys(EDGES) as GaugeId[]).flatMap((id) => Object.values(EDGES[id]!).filter(({ watch, alert }) => watch !== alert).map((edge) => ({ id, ...edge })));
    expect(stepped.map(({ id }) => id)).toEqual(expect.arrayContaining(['nitrite', 'oxygen', 'level', 'ph']));
    for (const { id, alert, watch } of stepped) {
      const [inward, outward] = [watch + (watch - alert) / 2, alert - (watch - alert)];
      expect([inward, (alert + watch) / 2, outward].map((value) => severityOf(id, value, EDGES))).toEqual(['safe', 'watch', 'alert']);
    }
  });

  it('is nothing for a figure with no line', () => {
    expect(severityOf('food', 1, EDGES)).toBeNull();
    expect(severityOf('temperature', 20, edgesOf(tankOf({})))).toBeNull();
  });
});

describe('how two days compare', () => {
  it('says when they meet for good', () => {
    expect(outcome('nitrite', hours(() => 1), hours((hour) => (hour < 16 ? 0.5 : 1)), 14)).toBe('By 6 am tomorrow it makes no difference.');
  });

  it('does not take a daily crossing for meeting', () => {
    const swing = (by: number) => (hour: number): number => 8 + by * Math.sin((hour / 24) * 2 * Math.PI);
    expect(outcome('oxygen', hours(swing(1)), hours(swing(0.2)), 14)).toBe('8.2 mg/L at 8 pm today, 9.0 if you leave it.');
  });

  it('says where they end while they stand apart', () => {
    expect(outcome('nitrate', hours(() => 20), hours(() => 10), 14)).toBe('10.0 ppm in two days, 20.0 if you leave it.');
    expect(outcome('nitrate', hours(() => 20), hours(() => 20), 14)).toBe('It makes no difference to nitrate.');
  });
});
