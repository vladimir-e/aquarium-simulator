import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, applyAction } from '../../index.js';
import { PRESETS } from '../../presets/index.js';
import { READING_IDS, type ReadingId } from '../../readings/index.js';
import { edgesOf } from '../bands/bands.js';
import { GAUGES, GAUGE_IDS, gaugeOf, type Gauge } from '../bands/gauges.js';
import { freshTank } from '../grow/fresh.js';
import { forecast } from '../hands/forecast.js';
import { HANDS } from '../hands/index.js';
import { carryOn, lifeOf } from '../hands/keeping.js';
import { ROWS, causeOf } from '../lenses/causes.js';
import { LENS_IDS, lensOf } from '../lenses/lenses.js';
import { TALLIED } from '../run/days.js';
import { STOCKS } from '../run/hour.js';
import { carried, handled } from '../tank/tank.js';
import type { LabTank } from '../terms.js';
import { BUSY, fishOf, labTankOf, tankOf } from '../testing.js';
import { MADE_OF, balanceOf, rowName, thisDay, thisHour } from './balance.js';
import { headOf, isPlace, lensAt, parentOf, placeOf, stretchesOf, type Place } from './places.js';
import { adviceOn, remediesFor, type Remedy, type Tried } from './remedies.js';
import { SETS } from './sets.js';
import { STRETCHES, WORDS } from './words.js';

const TANKS: LabTank[] = [BUSY, labTankOf(tankOf({}, ...fishOf(3, 'neon_tetra'))), ...PRESETS.map(({ id }) => freshTank(id))];

const missing = (ids: readonly ReadingId[], line: (id: ReadingId) => string): void => expect(ids, ids.map(line).join('\n')).toEqual([]);

describe('every reading the engine records', () => {
  it('has its words', () => {
    missing(
      READING_IDS.filter((id) => !WORDS[id]?.is || !WORDS[id].why),
      (id) => `The reading '${id}' has no words: add \`${id}: { is, why, moves, acts }\` to WORDS in src/lab/page/words.ts.`
    );
  });

  it('says what it moves downstream, and all of that has a section to go to', () => {
    missing(
      READING_IDS.filter((id) => !WORDS[id]?.moves?.length),
      (id) => `The reading '${id}' moves nothing: list the readings it moves in \`moves\` of its entry in WORDS, src/lab/page/words.ts.`
    );
    const adrift = READING_IDS.flatMap((id) => WORDS[id].moves.filter((to) => to === id || !READING_IDS.includes(to)).map((to) => `${id} moves ${to}`));
    expect(adrift).toEqual([]);
  });

  it('is shown as one figure, in a keeper’s units', () => {
    missing(
      READING_IDS.filter((id) => GAUGE_IDS.filter((gauge) => (GAUGES[gauge] as Gauge).of === id).length !== 1),
      (id) => `The reading '${id}' is shown as no figure, or as two: give it one line, \`reading('${id}', name, unit, digits)\`, in GAUGES, src/lab/bands/gauges.ts.`
    );
  });

  it('has a section on the page and a row in the index, once', () => {
    for (const tank of TANKS) {
      const places = stretchesOf(tank).flatMap(({ places: all }) => all);
      missing(
        READING_IDS.filter((id) => !places.includes(id)),
        (id) => `The reading '${id}' has no section and no row: add '${id}' to the \`readings\` of the lens it is read in, in src/lab/lenses/lenses.ts.`
      );
      expect(new Set(places).size).toBe(places.length);
    }
  });

  it('has a balance, or says what sets it', () => {
    const conditions = READING_IDS.filter((id) => thisDay(id, BUSY) !== null);
    missing(
      READING_IDS.filter((id) => !MADE_OF[id] && !SETS[id] && !conditions.includes(id)),
      (id) => `Nothing stands behind the reading '${id}': name the stocks it is made of in MADE_OF, src/lab/page/balance.ts, or say what sets it in SETS, src/lab/page/sets.ts.`
    );
  });

  it('is held to a band, or says what it is measured against', () => {
    const edges = edgesOf(BUSY.state);
    missing(
      READING_IDS.filter((id) => Object.keys(edges[gaugeOf(id)] ?? {}).length === 0 && !WORDS[id].against),
      (id) => `The reading '${id}' has no band: say what it is measured against in \`against\` of its entry in WORDS, src/lab/page/words.ts.`
    );
  });

  it('is told in no engine words', () => {
    const jargon = /\b(ticks?|AOB|NOB|TAN|stocks?|transfers?|litres?|liters?|°C|presets?|simulat\w+)\b/;
    const says = [...READING_IDS.flatMap((id) => [WORDS[id].is, WORDS[id].why, WORDS[id].against ?? '']), ...Object.values(STRETCHES).flatMap(({ about, says: told }) => [about, told]), ...Object.values(ROWS)];
    expect(says.filter((text) => jargon.test(text))).toEqual([]);
  });
});

it('every lens opens on the reading its trace follows', () => {
  for (const id of LENS_IDS) {
    const followed = lensOf(id).trace.map(({ gauge }) => (GAUGES[gauge] as Gauge).of);
    expect(followed).toContain(headOf(id));
    expect(lensAt(headOf(id))).toBe(id);
  }
});

it('every figure on a tank leads somewhere on the page', () => {
  for (const id of LENS_IDS) for (const { id: gauge } of lensOf(id).vessels) for (const { state } of TANKS) expect([gauge, isPlace(placeOf(gauge, state))]).toEqual([gauge, true]);
});

it('every cause has the head of its row', () => {
  const lived = TANKS.map((tank) => carried(tank, carryOn(lifeOf(tank), tank.state.tick + 24)));
  const causes = lived.flatMap(({ days, hour }) => [
    ...TALLIED.flatMap((of) => [...Object.keys(days.moved[of].feeds), ...Object.keys(days.moved[of].drains)]),
    ...STOCKS.flatMap((stock) => [...hour!.ledgers[stock].feeds, ...hour!.ledgers[stock].drains].map(causeOf)),
  ]);
  const bare = [...new Set(causes)].filter((cause) => rowName(cause) === cause || rowName(cause) === cause.split('/')[1]);
  expect(bare, bare.map((cause) => `The cause '${cause}' has no name: add it to ROWS in src/lab/lenses/causes.ts.`).join('\n')).toEqual([]);
});

describe('a balance', () => {
  const sum = (column: number[]): number => column.reduce((all, amount) => all + amount, 0);

  it('draws every step of what came and what went, and tells apart what was done in one go', () => {
    for (const tank of TANKS) {
      for (const id of Object.keys(MADE_OF) as ReadingId[]) {
        const balance = balanceOf(id, tank);
        if (!balance) continue;
        const { feeds, drains, spans, deeds, came, went, per } = balance;
        for (const part of [...feeds, ...drains]) {
          expect(part.pace).toHaveLength(spans.length);
          expect(Math.min(part.now, ...part.pace)).toBeGreaterThanOrEqual(0);
        }
        expect(feeds.length).toBeLessThanOrEqual(4);
        expect(drains.length).toBeLessThanOrEqual(4);
        const hours = per === 'day' ? 24 : 1;
        const drawn = (parts: typeof feeds): number => sum(parts.flatMap(({ pace }) => pace.map((each, step) => (each * Math.max(1, spans[step]!.until - spans[step]!.from)) / hours)));
        const done = (side: 'feeds' | 'drains'): number => sum(deeds.filter((deed) => deed.side === side).map(({ amount }) => amount));
        for (const [side, parts, all] of [['feeds', feeds, came], ['drains', drains, went]] as const) {
          const told = drawn(parts) + done(side);
          expect([id, side, told <= all * 1.0001 + 1e-9, all - told < 0.02 * all + 0.1]).toEqual([id, side, true, true]);
        }
      }
    }
  });

  it('counts what one of its stocks hands another as neither come nor gone', () => {
    const tank = freshTank('community');
    const names = [...balanceOf('rotting', tank)!.feeds, ...balanceOf('rotting', tank)!.drains].map(({ name }) => name);
    expect(names).not.toContain(ROWS['settling/waste']);
    expect(balanceOf('mulm', tank)!.feeds.map(({ name }) => name)).toContain(ROWS['settling/waste']);
  });

  it('has the hour’s rows stay put as the clock runs', () => {
    const tank = freshTank('community');
    const next = carried(tank, carryOn(lifeOf(tank), tank.state.tick + 1));
    for (const id of ['no2', 'o2', 'kh', 'aob'] as const) expect(new Set(thisHour(id, next)!.entries.map(({ name }) => name))).toEqual(new Set(thisHour(id, tank)!.entries.map(({ name }) => name)));
  });

  it('has a hand laid on the tank as something done in one go', () => {
    const tank = handled(freshTank('community'), { hand: 'waterChange', settings: { share: 0.5, vacuum: 0 } });
    expect(balanceOf('no3', tank)!.deeds).toContainEqual(expect.objectContaining({ name: 'You: water change', by: 'hand', side: 'drains', tick: tank.state.tick }));
    expect(thisHour('no3', tank)!.entries.find(({ name }) => name === ROWS.hand)!.amount).toBeLessThan(0);
  });
});

const PLACES = (tank: LabTank): Place[] => stretchesOf(tank).flatMap(({ places }) => places);

describe('what to do', () => {
  it('is an act the lab has, and one the tank takes and is changed by', () => {
    for (const tank of TANKS) {
      for (const place of PLACES(tank)) {
        for (const { hand, reach } of remediesFor(place, tank)) {
          expect(HANDS).toHaveProperty(hand);
          expect([place, hand, handled(tank, reach) !== tank]).toEqual([place, hand, true]);
        }
      }
    }
  });

  const FOUL = labTankOf(tankOf({ filter: { enabled: true } }, ...fishOf(4, 'neon_tetra'), { type: 'doseAmmonia', ppm: 2 }));
  const run = (tank: LabTank) => {
    const left = forecast(lifeOf(tank));
    return ({ reach }: Remedy): Tried => ({ left, done: forecast(lifeOf(handled(tank, reach))) });
  };

  it('lists only what moves a reading toward its band, most first', () => {
    const tried = run(FOUL);
    const { heading, answers } = adviceOn('tan', FOUL, false, tried);
    expect(heading).toBe('What to do');
    expect(answers.map(({ remedy }) => remedy.hand)).toContain('waterChange');
    const falls = answers.map(({ remedy }) => {
      const { left, done } = tried(remedy);
      return left!.ammonia.reduce<number>((sum, value, hour) => sum + value! - done!.ammonia[hour]!, 0);
    });
    expect(Math.min(...falls)).toBeGreaterThan(0);
    expect(falls).toEqual([...falls].sort((a, b) => b - a));
  });

  it('leaves out an act that changes nothing, and says so where none is left', () => {
    const left = forecast(lifeOf(FOUL));
    expect(adviceOn('tan', FOUL, false, () => ({ left, done: left }))).toMatchObject({ answers: [], says: expect.stringContaining('Nothing') as string });
  });

  it('waits for every act to be tried, and for the clock to stop', () => {
    expect(adviceOn('tan', FOUL, false, () => ({ left: undefined, done: undefined })).says).toMatch(/^Trying/);
    expect(adviceOn('tan', FOUL, true, () => ({ left: undefined, done: undefined })).says).toMatch(/^Pause/);
  });

  it('has nothing to do for one that nothing harms', () => {
    const well = labTankOf(tankOf({}, ...fishOf(1, 'betta')));
    expect(adviceOn('betta', well, false, () => ({ left: undefined, done: undefined }))).toMatchObject({ answers: [], says: expect.stringContaining('Nothing') as string });
  });
});

it('a row is folded only under one that is there', () => {
  for (const tank of TANKS) {
    const places = PLACES(tank);
    for (const place of places) {
      const parent = parentOf(place)?.of;
      if (parent && places.includes(parent)) expect(places.indexOf(parent)).toBeLessThan(places.indexOf(place));
    }
  }
});

it('a species has its place for as long as one of it lives here', () => {
  const tank = labTankOf(tankOf({}, ...fishOf(1, 'betta')));
  const places = (state: LabTank['state']): string[] => stretchesOf({ ...tank, state }).flatMap(({ places: all }) => all);
  expect(places(tank.state)).toContain('betta');
  const gone = applyAction(tank.state, { type: 'removeFish', fishId: tank.state.fish[0]!.id }, DEFAULT_CONFIG).state;
  expect(places(gone)).not.toContain('betta');
});
