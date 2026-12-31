import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, applyAction } from '../../index.js';
import { PRESETS } from '../../presets/index.js';
import { READING_IDS, type ReadingId } from '../../readings/index.js';
import { edgesOf } from '../bands/bands.js';
import { GAUGES, GAUGE_IDS, gaugeOf, type Gauge } from '../bands/gauges.js';
import { freshTank } from '../grow/fresh.js';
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
import { headOf, isPlace, lensAt, placeOf, stretchesOf } from './places.js';
import { remediesFor } from './remedies.js';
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

  it('draws all that came and all that went, but for what is too little to say', () => {
    for (const tank of TANKS) {
      for (const id of Object.keys(MADE_OF) as ReadingId[]) {
        const balance = balanceOf(id, tank);
        if (!balance) continue;
        const { feeds, drains, spans } = balance;
        for (const part of [...feeds, ...drains]) {
          expect(part.days).toHaveLength(spans.length);
          expect(Math.min(...part.days)).toBeGreaterThanOrEqual(0);
          expect(sum(part.days)).toBeGreaterThan(0);
        }
        expect(feeds.length).toBeLessThanOrEqual(5);
        expect(drains.length).toBeLessThanOrEqual(5);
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

  it('has a hand laid on the tank as a row of its own', () => {
    const tank = handled(freshTank('community'), { hand: 'waterChange', settings: { share: 0.5, vacuum: 0 } });
    expect(balanceOf('no3', tank)!.drains.map(({ name }) => name)).toContain('You: water change');
    expect(thisHour('no3', tank)!.entries.find(({ name }) => name === ROWS.hand)!.amount).toBeLessThan(0);
  });
});

describe('what to do about a reading', () => {
  it('is an act the lab has, and one the tank takes', () => {
    for (const tank of TANKS) {
      for (const id of READING_IDS) {
        for (const { hand, reach, stands } of remediesFor(id, tank)) {
          expect(HANDS).toHaveProperty(hand);
          if (!stands) expect([id, hand, handled(tank, reach) !== tank]).toEqual([id, hand, true]);
        }
      }
    }
  });
});

it('a species has its place for as long as one of it lives here', () => {
  const tank = labTankOf(tankOf({}, ...fishOf(1, 'betta')));
  const places = (state: LabTank['state']): string[] => stretchesOf({ ...tank, state }).flatMap(({ places: all }) => all);
  expect(places(tank.state)).toContain('betta');
  const gone = applyAction(tank.state, { type: 'removeFish', fishId: tank.state.fish[0]!.id }, DEFAULT_CONFIG).state;
  expect(places(gone)).not.toContain('betta');
});
