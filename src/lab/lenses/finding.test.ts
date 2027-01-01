import { describe, expect, it } from 'vitest';
import { COLONY_SPECIES, DEFAULT_CONFIG, getMassFromPpm, type LogEntry, type SimulationState } from '../../index.js';
import { historyOf, joinHistory, type History } from '../../keeper/index.js';
import { PRESETS } from '../../presets/index.js';
import { edgesOf, isOut, limitOf, type Edges } from '../bands/bands.js';
import { GAUGE_IDS, sayEdge, sayEdgeWithUnit, sayWithUnit, type GaugeId, type Reads } from '../bands/gauges.js';
import { DAY } from '../figures.js';
import { recordedDay } from '../run/day.js';
import { freshTank } from '../grow/fresh.js';
import { handled } from '../tank/tank.js';
import type { LabTank } from '../terms.js';
import { fishOf, hourFrom, labTankOf, livedDay, tankOf } from '../testing.js';
import { sayAmountInWords } from './amounts.js';
import { moversOf } from './movers.js';
import { findingOf, type Finding } from './finding.js';
import { JUDGED_AS, outsOf, type Out } from './judging.js';
import { calmLead } from './lead.js';
import { leadersOf, type Leader } from './leaders.js';
import { LENSES, LENS_IDS } from './lenses.js';
import { pictureOf } from './picture.js';
import { traceOf } from './record.js';
import { speciesHeld } from './species.js';
import { layScene } from '../scene/scene.js';
import { ROOM, plateShot } from '../plate/shot.js';

const NEONS = tankOf({ initialTemperature: 24, filter: { enabled: true }, light: { enabled: true } }, ...fishOf(6, 'neon_tetra'));
const EDGES = edgesOf(NEONS);

/** Every figure in the middle of its band. */
const CALM = Object.fromEntries(
  GAUGE_IDS.map((id) => {
    const { low, high } = EDGES[id] ?? {};
    return [id, low && high ? (low.watch + high.watch) / 2 : low ? low.watch * 1.2 : 0];
  })
) as Reads;

const mostWrong = (reads: Reads, edges: Edges): Out | null => outsOf(reads, edges)[0] ?? null;
const wrong = (written: Partial<Record<GaugeId, number>>): Out | null => mostWrong({ ...CALM, ...written }, EDGES);
/** So far from the edge of a band toward its alert line, and past it. */
const out = (id: GaugeId, side: 'low' | 'high', far: number): number => {
  const { watch, alert } = EDGES[id]![side]!;
  return watch + (alert - watch) * far;
};

const holding = (state: SimulationState, resources: Partial<SimulationState['resources']>): SimulationState => ({ ...state, resources: { ...state.resources, ...resources } });
const withNitrite = (ppm: number): SimulationState => holding(NEONS, { nitrite: getMassFromPpm(ppm, NEONS.resources.water) });

/** The record of a tank that stood so at each of these ticks. */
const recorded = (stands: [tick: number, state: SimulationState][]): History => stands.map(([tick, state]) => historyOf({ ...state, tick }, DEFAULT_CONFIG)).reduce(joinHistory);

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

  it('is a condition’s weakest wherever the condition itself is out', () => {
    const kept = edgesOf(tankOf({}, ...fishOf(1, 'neon_tetra'), ...COLONY_SPECIES.map((species) => ({ type: 'addColony', species, count: 9 }) as const), { type: 'addPlant', species: 'anubias', initialSize: 40 }));
    for (const [id, weakest] of Object.entries(JUDGED_AS) as [GaugeId, GaugeId][]) expect([id, kept[id]]).toEqual([id, kept[weakest]]);
  });

  it('can be any with a band, on either side of it', () => {
    const planted = edgesOf(tankOf({}, ...fishOf(1, 'neon_tetra'), { type: 'addColony', species: 'nerite', count: 2 }, { type: 'addPlant', species: 'anubias', initialSize: 40 }));
    for (const [id, sides] of Object.entries(planted) as [GaugeId, NonNullable<Edges[GaugeId]>][]) {
      if (id in JUDGED_AS) continue;
      for (const [side, { watch, alert }] of Object.entries(sides)) {
        const past = alert + (alert - watch || (side === 'low' ? -1 : 1) * Math.abs(alert));
        expect(outsOf({ ...CALM, [id]: past }, planted).map(({ gauge, side: on }) => [gauge, on])).toContainEqual([id, side]);
      }
    }
  });
});

describe('the finding', () => {
  const { watch, alert } = EDGES.nitrite!.high!;

  it('says a watch: where it stands, what is safe, and what fed and cleared it most, to the figures on its ribbons', () => {
    const state = withNitrite((watch + alert) / 2);
    const hour = hourFrom(state, { schedule: [] });
    const [[feed], [drain]] = [moversOf('nitrite', 'feeds', hour, state), moversOf('nitrite', 'drains', hour, state)];
    const { severity, chip, sentence, lines, lens, at } = findingOf(labTankOf(state, { hour }));
    expect([severity, chip]).toEqual(['watch', `Watch, over ${sayEdge('nitrite', watch)}`]);
    expect([lens, at]).toEqual(['cycle', { gauge: 'nitrite', side: 'high' }]);
    expect(sentence).toBe(`Nitrite is standing at ${sayWithUnit('nitrite', (watch + alert) / 2)}`);
    expect(lines[0]).toBe(`Safe is under ${sayEdge('nitrite', watch)}. Past ${sayEdge('nitrite', alert)} is dangerous.`);
    for (const mover of [feed, drain]) if (mover) expect(lines[1]).toContain(sayAmountInWords('nitrite', mover.amount, state.tank.capacity));
    const { ribbons, labels } = pictureOf({ lens: LENSES.cycle, tank: labTankOf(state, { hour }), scene: layScene(state), shot: plateShot(state.tank.capacity), room: ROOM, measure: (text) => text.length * 6 });
    for (const ribbon of ribbons.filter(({ id }) => id === feed?.id || id === drain?.id)) {
      const written = labels.find(({ of }) => of === ribbon.id)?.text.match(/[\d.]+/)?.[0];
      expect(lines[1]).toContain(written ?? 'almost none');
    }
  });

  it('says an alert past the alert line', () => {
    expect(findingOf(labTankOf(withNitrite(alert * 2)))).toMatchObject({ severity: 'alert', chip: `Alert, over ${sayEdge('nitrite', alert)}`, lines: [expect.any(String)] });
  });

  it('names who a range belongs to', () => {
    const cold = tankOf({ initialTemperature: 18, filter: { enabled: true } }, ...fishOf(6, 'neon_tetra'));
    expect(findingOf(labTankOf(cold)).lines[0]).toBe(`Neon tetras need at least ${sayEdgeWithUnit('temperature', limitOf(edgesOf(cold).temperature!.low!))}.`);
  });

  it('says how near its danger a figure came in the last day, where that was clearly nearer than it stands', () => {
    const { watch, alert } = EDGES.nitrite!.high!;
    const at = (share: number): SimulationState => withNitrite(watch + (alert - watch) * share);
    const after = (was: number): string => {
      const now = { ...at(0.2), tick: 2 * DAY + 14 };
      return findingOf(labTankOf(now, { history: recorded([[DAY + 20, at(was)], [now.tick, now]]) })).lines[0]!;
    };
    expect(after(0.8)).toContain(`It was up to ${sayWithUnit('nitrite', watch + (alert - watch) * 0.8)} at 8 pm.`);
    expect(after(0.3)).not.toContain('It was');
  });

  it('is calm where nothing is out, and says so of nobody', () => {
    expect(findingOf(labTankOf(NEONS))).toMatchObject({ lens: null, at: null, severity: 'safe', sentence: expect.stringMatching(/^6 fish, /) });
    expect(findingOf(labTankOf(tankOf({}))).sentence).toBe('Nobody lives here yet');
  });

  it('is of the weakest, whatever the mean of them, and its chip stands with it', () => {
    const [first, ...others] = NEONS.fish;
    const tank = labTankOf({ ...NEONS, fish: [{ ...first!, health: 5 }, ...others] });
    expect(findingOf(tank)).toMatchObject({ lens: 'life', at: { gauge: 'weakestFish', side: 'low' }, severity: 'alert', sentence: 'The weakest neon tetra is down to 5% condition' });
    expect(speciesHeld(tank).map(({ severity }) => severity)).toEqual(['alert']);
  });

  describe('of a condition inside its band', () => {
    const settled = { ...NEONS, fish: NEONS.fish.map((fish) => ({ ...fish, health: 92 })) };
    type Told = { finding: Finding; line: string; severity: string; lead: string };
    const told = (state: SimulationState, deal: Parameters<typeof livedDay>[1], hours?: number): Told => {
      const tank = labTankOf(state, { day: livedDay(state, deal, hours) });
      const [leader] = leadersOf(['species'], tank, {});
      return { finding: findingOf(tank, 'life'), line: `${leader!.title}, ${leader!.line}`, severity: speciesHeld(tank)[0]!.severity, lead: calmLead(tank).title };
    };

    it('is calm of one that has settled a little under full and swings by the day', () => {
      const { finding, line, severity, lead } = told(settled, (ago) => ({ costs: { ph: ago < 12 ? 0.4 : 0 }, earned: 0.19 }));
      expect(finding).toMatchObject({ severity: 'safe', chip: 'Thriving', sentence: '6 fish, all in good health', lines: expect.arrayContaining(['pH took 4.8 condition from the neon tetras in the last day, and they made it back.']) });
      expect([line, severity, lead]).toEqual(['6 neon tetras, none under 92, steady against pH', 'safe', 'Nothing to do']);
    });

    it('tells of one that lost more than it made back, and what took it', () => {
      const { finding, line, severity, lead } = told(settled, () => ({ costs: { nitrite: 0.35, ph: 0.02 }, earned: 0.12 }));
      expect(finding).toMatchObject({
        severity: 'watch',
        sentence: 'The neon tetras are losing condition',
        lines: ['Nitrite took 8.4 condition from the weakest of them in the last day, 8.9 with the rest, more than the 2.9 it made back.', 'It is at 92% now.'],
      });
      expect([line, severity, lead]).toEqual(['6 neon tetras, the worst at 92, down 6.0 since yesterday: nitrite', 'watch', 'No quick fix for this']);
    });

    it('names both harms where neither alone is the fall', () => {
      const { finding, line } = told(settled, () => ({ costs: { ph: 6.9 / 24, starvation: 6 / 24 }, earned: 10 / 24 }));
      expect(finding.lines[0]).toBe('pH took 6.9 condition and hunger 6.0 from the weakest of them in the last day, more than the 10.0 it made back.');
      expect(line).toBe('6 neon tetras, the worst at 92, down 2.9 since yesterday: pH and hunger');
    });

    it('counts the rest in where the two gravest are not the fall', () => {
      const { finding } = told(settled, () => ({ costs: { ph: 4 / 24, starvation: 3 / 24, flow: 2 / 24 }, earned: 7.4 / 24 }));
      expect(finding.lines[0]).toBe('pH took 4.0 condition and hunger 3.0 from the weakest of them in the last day, 9.0 with the rest, more than the 7.4 it made back.');
    });

    it('tells the hours it has where they are fewer than a day, and only of a fall', () => {
      const falls = told(settled, () => ({ costs: { ph: 0.5 } }), 6);
      expect(falls.finding).toMatchObject({ severity: 'watch', lines: ['pH took 3.0 condition from the weakest of them in the last 6 hours, and it made nothing back.', 'It is at 92% now.'] });
      expect([falls.line, falls.severity]).toEqual(['6 neon tetras, the worst at 92, down 3.0 in 6 h: pH', 'watch']);
      const holds = told(settled, () => ({ costs: { ph: 0.2 }, earned: 0.1 }), 6);
      expect([holds.finding.severity, holds.line, holds.severity]).toEqual(['safe', '6 neon tetras, none under 92, pH took 1.2 in 6 h', 'safe']);
    });

    it('says nothing harms nobody it has no hour of', () => {
      const { finding, severity } = told(settled, () => null);
      expect([finding.severity, severity]).toEqual(['safe', 'safe']);
      expect(finding.lines.join()).not.toContain('harming');
    });

    it('is of the one that falls where the others hold', () => {
      const [first, ...others] = settled.fish;
      const state = { ...settled, fish: [{ ...first!, health: 88 }, ...others] };
      const { finding } = told(state, (_, { id }) => ({ costs: { age: id === first!.id ? 0.2 : 0 } }));
      expect(finding).toMatchObject({ severity: 'watch', sentence: 'The weakest neon tetra is losing condition' });
    });

    it('says how many fall, and counts none it has no hour of', () => {
      const ids = settled.fish.map(({ id }) => id);
      const fell = (falls: (i: number) => boolean, isHere: (i: number) => boolean = () => true): Told =>
        told(settled, (_, { id }) => (isHere(ids.indexOf(id)) ? { costs: { ph: falls(ids.indexOf(id)) ? 0.2 : 0 } } : null));
      expect(fell(() => true).finding.sentence).toBe('The neon tetras are losing condition');
      expect(fell((i) => i < 2).finding.sentence).toBe('Some of the neon tetras are losing condition');
      expect(fell(() => true, (i) => i === 0).finding).toMatchObject({ sentence: 'The weakest neon tetra is losing condition', lines: [expect.stringMatching(/^pH took 4\.8 condition from it /), 'It is at 92% now.'] });
      expect(fell(() => true, (i) => i !== 0).finding.sentence).toBe('Some of the neon tetras are losing condition');
    });

    it('says of one that it is one, where the worst condition is another’s', () => {
      const state = { ...settled, fish: settled.fish.map((fish, i) => ({ ...fish, health: i === 0 ? 85 : 95 })) };
      const { finding, line } = told(state, (_, { id }) => ({ costs: { ph: id === state.fish[3]!.id ? 0.1 : 0 } }));
      expect(finding).toMatchObject({ sentence: 'One of the neon tetras is losing condition', lines: [expect.stringContaining('2.4 condition from it'), 'It is at 95% now.'] });
      expect(line).toBe('6 neon tetras, the worst at 85, one is down 2.4 since yesterday: pH');
    });

    it('says one settles, and nothing is wrong', () => {
      const [first] = settled.fish;
      const lone = { ...settled, fish: [first!] };
      const day = recordedDay([], livedDay(lone, () => ({ costs: { ph: 0.3 }, earned: 0.2 })).map(({ tick, fares }) => ({ tick, fares })));
      const settling = labTankOf(lone, { day });
      expect(leadersOf(['species'], settling, {})[0]).toMatchObject({ line: 'settling, down 2.4 since yesterday: pH' });
      expect(findingOf(settling, 'life').severity).toBe('safe');
    });

    it('is of a fish on its own as of one', () => {
      const { finding } = told({ ...settled, fish: settled.fish.slice(0, 1) }, () => ({ costs: { ph: 0.2 } }));
      expect(finding).toMatchObject({ sentence: 'The neon tetra is losing condition', lines: ['pH took 4.8 condition from it in the last day, and it made nothing back.', 'It is at 92% now.'] });
    });

    it('tells what the figure out of its band cost beside what else took from them', () => {
      const hard = { ...settled, resources: { ...settled.resources, kh: settled.resources.kh * 2.4 } };
      const tank = labTankOf(hard, { day: livedDay(hard, () => ({ costs: { ph: 4.8 / 24, starvation: 8.1 / 24 }, earned: 10 / 24 })) });
      expect(findingOf(tank, 'buffer')).toMatchObject({ at: { gauge: 'ph', side: 'high' }, lines: expect.arrayContaining(['It took 4.8 condition and hunger 8.1 from the neon tetras in the last day, more than the 10.0 they made back.']) });
    });
  });

  it('says whom a figure out of its band hurt, and who died with it out', () => {
    const hard = { ...NEONS, tick: 14 + 5 * DAY, resources: { ...NEONS.resources, kh: NEONS.resources.kh * 2.4 } };
    const history = recorded([[hard.tick - 3 * DAY, hard], [hard.tick, hard]]);
    const costOf = (logs: LogEntry[], state: SimulationState = hard, past = history): string[] => findingOf(labTankOf({ ...state, logs }, { day: livedDay(state, () => ({})), history: past }), 'buffer').lines;
    const died = (days: number): LogEntry => ({ tick: hard.tick - days * DAY, source: 'simulation', severity: 'warning', message: 'a neon died', event: 'fish-died' });
    const range = sayEdgeWithUnit('ph', limitOf(edgesOf(hard).ph!.high!));
    expect(costOf([])).toContain('It hurt nobody here in the last day.');
    expect(costOf([died(3), died(2)])).toContain(`It hurt nobody here in the last day. 2 deaths on record came while it was over ${range}, the last 2 days ago.`);
    expect(costOf([died(2)], hard, recorded([[hard.tick - 3 * DAY, NEONS], [hard.tick, hard]]))).toContain('It hurt nobody here in the last day.');
  });

  it('blames the hand for what the hand did', () => {
    const tank = labTankOf(NEONS, { hour: hourFrom({ ...NEONS, tick: NEONS.tick - 1 }, { schedule: [] }) });
    const chilled = handled({ ...tank, state: { ...NEONS, environment: { ...NEONS.environment, tapWaterTemperature: 5 } } }, { hand: 'waterChange', settings: { share: 0.5, vacuum: 0 } });
    const { at, lines } = findingOf(chilled);
    expect(at).toEqual({ gauge: 'temperature', side: 'low' });
    expect(lines[1]).toMatch(/Your hands took out \d.* just now\.$/);
  });
});

describe('each lens', () => {
  it('has its own finding, and the most wrong of them is the tank’s', () => {
    const { nitrite, oxygen } = EDGES;
    const state = holding(withNitrite(nitrite!.high!.alert * 3), { oxygen: (oxygen!.low!.watch + oxygen!.low!.alert) / 2 });
    const tank = labTankOf(state);
    expect(findingOf(tank)).toMatchObject({ lens: 'cycle', at: { gauge: 'nitrite' } });
    expect(findingOf(tank, 'cycle')).toEqual(findingOf(tank));
    expect(findingOf(tank, 'breath')).toMatchObject({ lens: 'breath', at: { gauge: 'oxygen', side: 'low' }, severity: 'watch' });
    expect(findingOf(tank, 'water')).toMatchObject({ lens: 'water', at: null, severity: 'safe', sentence: expect.stringContaining('°F') });
  });

  it('is out or calm as its glasses are stained or not', () => {
    const measure = (text: string): number => text.length * 6;
    const tanks = [labTankOf(withNitrite(5)), labTankOf(holding(NEONS, { ammonia: NEONS.resources.water * 0.2, kh: NEONS.resources.kh * 6 })), freshTank('community'), freshTank('nano-shrimp')];
    for (const tank of tanks) {
      for (const lens of LENS_IDS) {
        const { vessels, leaders } = pictureOf({ lens: LENSES[lens], tank, scene: layScene(tank.state), shot: plateShot(tank.state.tank.capacity), room: ROOM, measure });
        const isStained = vessels.some(({ severity }) => isOut(severity)) || leaders.some(({ isWrong }) => isWrong);
        if (isStained) expect([lens, findingOf(tank, lens).severity]).not.toEqual([lens, 'safe']);
      }
    }
  });
});

it('talks as a keeper does, of every tank and in every lens', () => {
  const LEDGER = /\b(drain|feed|stock|transfer|tick|band|AOB|NOB|TAN|alerts?|mg N|undefined|null|NaN)\b/;
  for (const { id } of PRESETS) {
    for (const lens of [undefined, ...LENS_IDS]) {
      const { sentence, lines } = findingOf(freshTank(id), lens);
      for (const says of [sentence, ...lines]) expect([id, lens, says]).toEqual([id, lens, expect.not.stringMatching(LEDGER)]);
      expect(new Set(lines).size).toBe(lines.length);
      for (const line of lines) expect(line).toMatch(/\.$/);
    }
  }
});

describe('a tank calm now', () => {
  const low = (EDGES.oxygen!.low!.watch + EDGES.oxygen!.low!.alert) / 2;
  const short = holding(NEONS, { oxygen: low });
  const now = 20 * 24 + 14;
  /** Every third hour of so many days, short of air in the hours told. */
  const breathing = (days: number, isShort: (hour: number, back: number) => boolean): LabTank => {
    const ticks = Array.from({ length: days * 8 + 1 }, (_, i) => now - (days * 8 - i) * 3);
    return labTankOf({ ...NEONS, tick: now }, { history: recorded(ticks.map((tick) => [tick, isShort(tick % 24, now - tick) ? short : NEONS])) });
  };

  it('says what left its band every night, from its record', () => {
    const { startHour } = NEONS.equipment.light.schedule;
    const { lens, at, severity, sentence, lines } = findingOf(breathing(7, (hour) => hour < startHour));
    expect([lens, at, severity]).toEqual(['breath', { gauge: 'oxygen', side: 'low' }, 'safe']);
    expect(sentence).toBe(`Oxygen drops under ${sayEdgeWithUnit('oxygen', EDGES.oxygen!.low!.watch)} every night`);
    expect(lines[0]).toContain(sayWithUnit('oxygen', low));
  });

  it('says no part of the day that what left it daily does not keep to', () => {
    const { sentence } = findingOf(breathing(7, (hour) => hour >= 17 || hour < 3));
    expect(sentence).toMatch(/ every day$/);
    expect(findingOf(breathing(7, (hour) => hour === 14 || hour === 17)).sentence).toMatch(/ every afternoon$/);
  });

  it('says the hour of what left it once, and nothing of the days before the last', () => {
    expect(findingOf(breathing(7, (hour, back) => hour === 5 && back < 24)).sentence).toBe(`Oxygen dropped under ${sayEdgeWithUnit('oxygen', EDGES.oxygen!.low!.watch)} at 5 am`);
    expect(findingOf(breathing(7, (_, back) => back > 24)).sentence).toMatch(/^6 fish, /);
  });

  it('holds none of it to those who came after', () => {
    const empty = { ...short, fish: [] };
    const history = recorded([[now - 6, empty], [now - 3, empty], [now, NEONS]]);
    expect(findingOf(labTankOf({ ...NEONS, tick: now }, { history })).sentence).toMatch(/^6 fish, /);
  });
});

it('the filter is told by what it passes, and by what its dirt holds back', () => {
  const state = tankOf({ filter: { enabled: true, type: 'sponge' } });
  const { filter } = state.equipment;
  const dirty = { ...state, equipment: { ...state.equipment, filter: { ...filter, debris: { ...filter.debris, grams: 3 } } } };
  const told = [state, dirty].map((each) => leadersOf(['filterFlow'], labTankOf(each), {})[0]!) as [Leader, Leader];
  expect(told[0].title).toBe('Filter running');
  expect(told[1].title).toMatch(/^Filter running, slowed \d+% by dirt$/);
  const turns = told.map(({ line }) => Number(/[\d.]+/.exec(line)![0])) as [number, number];
  expect(turns[1]).toBeLessThan(turns[0]);
});

describe('a tank everyone has died in', () => {
  const now = 12 * 24;
  const foul = withNitrite(9);
  const failing = { ...foul, fish: foul.fish.map((fish) => ({ ...fish, health: 12 })) };
  const emptied = { ...foul, fish: [], tick: now };
  const history = recorded([[now - 9, failing], [now - 6, failing], [now - 3, emptied], [now, emptied]]);
  const died: LogEntry = { tick: now - 4, source: 'simulation', severity: 'warning', message: 'a neon died', event: 'fish-died' };
  const dead = labTankOf({ ...emptied, logs: [died] }, { history });

  it('says who died and when, first of all and in its Life', () => {
    for (const finding of [findingOf(dead), findingOf(dead, 'life')]) {
      expect(finding).toMatchObject({ lens: 'life', severity: 'alert', sentence: 'Everything here has died' });
      expect(finding.lines).toEqual(['The last of the neon tetras died on day 12, 4 hours ago.', `In the day before, nitrite reached ${sayWithUnit('nitrite', 9)}.`]);
    }
  });

  it('runs its Life down to nothing, and keeps the bands of its last on the record', () => {
    const life = traceOf(LENSES.life, dead)!;
    expect(life).toMatchObject({ gauge: 'fishCondition', value: '0', severity: 'alert' });
    expect(life.points.map((run) => run.map(({ value }) => value))).toEqual([[12, 12, 0, 0]]);
    const cycle = traceOf(LENSES.cycle, dead)!;
    expect(cycle.bands).toEqual([{ high: EDGES.nitrite!.high!.watch, from: now - 9, until: now }]);
    expect(cycle.severity).toBe('alert');
  });

  it('is not one whose fish were taken out alive', () => {
    const stocked = labTankOf({ ...NEONS, tick: now }, { history: recorded([[now - 3, NEONS], [now, NEONS]]) });
    const moved = handled(stocked, { hand: 'removeFish', settings: { species: 'neon_tetra', count: 6, first: 'largest' } });
    expect(moved.state.fish).toEqual([]);
    expect(findingOf(moved)).toMatchObject({ severity: 'safe', sentence: 'Nobody lives here' });
    expect(traceOf(LENSES.life, moved)).toBeNull();
  });
});
