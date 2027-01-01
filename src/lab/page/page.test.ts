import { describe, expect, it } from 'vitest';
import { COLONY_SPECIES, applyAction, fishLifeStage, fishSize, freeAmmoniaPpm, getDkh, getPh, type Mortal } from '../../index.js';
import { PRESETS } from '../../presets/index.js';
import { READINGS, READING_IDS, bandsFor, type ReadingId } from '../../readings/index.js';
import { edgesOf } from '../bands/bands.js';
import { GAUGES, GAUGE_IDS, gaugeOf, type Gauge } from '../bands/gauges.js';
import { drawingOf } from '../draw/catalogue.js';
import { DAY } from '../figures.js';
import { freshTank } from '../grow/fresh.js';
import { carryOn, lifeOf } from '../hands/keeping.js';
import { GIVING, ROWS } from '../lenses/causes.js';
import { LENS_IDS, lensOf } from '../lenses/lenses.js';
import { speciesHeld } from '../lenses/species.js';
import { columnsOf } from '../run/days.js';
import { carried, handled } from '../tank/tank.js';
import type { LabTank } from '../terms.js';
import { BUSY, fishOf, labTankOf, tankOf } from '../testing.js';
import { absent } from './Section.js';
import { HOLDS, balanceOf, unitOf, rowName, thisDay } from './balance.js';
import { headOf, isPlace, leadsTo, lensAt, parentOf, placeOf, stretchesOf, type Place } from './places.js';
import { figureHeight, sayNone } from './Figure.js';
import { SETS } from './sets.js';
import { STRETCHES, WORDS, sayAgainst } from './words.js';

const TANKS: LabTank[] = [BUSY, labTankOf(tankOf({}, ...fishOf(3, 'neon_tetra'))), ...PRESETS.map(({ id }) => freshTank(id))];

const unkept = (tank: LabTank): LabTank => ({ ...tank, keeper: { schedule: [] } });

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
      READING_IDS.filter((id) => !HOLDS[id] && !SETS[id] && !conditions.includes(id)),
      (id) => `Nothing stands behind the reading '${id}': name the stocks it is made of in HOLDS, src/lab/page/balance.ts, or say what sets it in SETS, src/lab/page/sets.ts.`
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
    const says = [...READING_IDS.flatMap((id) => [WORDS[id].is, WORDS[id].why, sayAgainst(id, BUSY.state)]), ...Object.values(STRETCHES).flatMap(({ about, says: told }) => [about, told]), ...Object.values(ROWS).flatMap((row) => (typeof row === 'string' ? [row] : Object.values(row))), ...Object.values(GIVING)];
    expect(says.filter((text) => jargon.test(text))).toEqual([]);
  });
});

it('every lens opens on the reading its trace follows, and Life on who lives here', () => {
  for (const id of LENS_IDS) {
    const followed = lensOf(id).trace.map(({ gauge }) => (GAUGES[gauge] as Gauge).of);
    for (const tank of TANKS) {
      const head = headOf(id, tank);
      const [first] = speciesHeld(tank);
      if (id === 'life' && first) expect(head).toBe(first.species);
      else expect(followed).toContain(head);
      expect(lensAt(head)).toBe(id);
    }
  }
});

it('says of a reading a tank has none of who or what is missing', () => {
  for (const species of COLONY_SPECIES) for (const id of [`${species}_mass`, `${species}_condition`] as const) expect(absent(id)).toBe(`No ${drawingOf(species).many} live here.`);
  const empty = tankOf({});
  const untold = READING_IDS.filter((id) => READINGS[id].read(empty) === null && absent(id).includes('water'));
  missing(untold, (id) => `A tank full of water has no '${id}', and is told it has no water: say what is missing in \`absent\`, src/lab/page/Section.tsx.`);
});

it('says how long ago the last death was, and of a single one no more than that', () => {
  const state = tankOf({});
  const now = state.tick + 200 * DAY;
  const died = (kind: Mortal, count: number, hoursAgo: number): typeof state => ({ ...state, tick: now, deaths: { ...state.deaths, [kind]: { count, last: count > 0 ? now - hoursAgo : null } } });
  for (const [reading, kinds] of [['animals_died', ['fish', 'colonies']], ['plants_died', ['plants']]] as const) {
    for (const kind of kinds) {
      const none = sayAgainst(reading, died(kind, 0, 0)).replace('No band here. ', '');
      expect(sayAgainst(reading, died(kind, 1, 92 * DAY))).toBe('No band here. The one death was 92 days ago.');
      expect(sayAgainst(reading, died(kind, 3, 5))).toBe(`No band here. The last death was 5 h ago. ${none}`);
    }
  }
  const both = { ...died('fish', 1, 9), deaths: { ...state.deaths, fish: { count: 1, last: now - 9 }, colonies: { count: 1, last: now - 3 * DAY } } };
  expect(sayAgainst('animals_died', both)).toContain('The last death was 9 h ago.');
});

it('the figures in its words that no species has are the engine’s own', () => {
  const { resources } = tankOf({ initialTemperature: 25 });
  const [sour, sweet] = [80, 8].map((co2) => ({ ...resources, ammonia: 1, co2 })) as [typeof resources, typeof resources];
  const step = (freeAmmoniaPpm(sweet) / freeAmmoniaPpm(sour)) ** (1 / (getPh(sweet) - getPh(sour)));
  expect(WORDS.nh3.why).toContain('about ten times');
  expect(Math.abs(step - 10)).toBeLessThan(1);
  const rinsed = freshTank('community');
  const dirt = (state: LabTank['state']): number => GAUGES.debris.read(state)!;
  expect(WORDS.debris.against).toContain('nine tenths');
  expect(dirt(handled(rinsed, { hand: 'filterClean', settings: { water: 'tank' } }).state) / dirt(rinsed.state)).toBeCloseTo(0.1, 6);
  expect(WORDS.fry.is).toContain('under half');
  const [young] = tankOf({}, { type: 'addFish', species: 'angelfish', size: 30 }).fish;
  const at = (size: number): typeof young & object => ({ ...young!, budget: { ...young!.budget, structure: young!.budget.structure * (size / fishSize(young!)) ** 3 } });
  expect([49, 51].map((size) => fishLifeStage(at(size)))).toEqual(['fry', 'juvenile']);
  const bands = bandsFor(tankOf({}));
  expect(WORDS.shade.against).toContain(`${100 * bands.shade!.green[1]}%`);
  expect(WORDS.floor_par.against).toContain(`under ${bands.floor_par!.amber[0]} the floor is dark`);
});

it('what a reading moves leads to a creature that is here, or to a reading this tank has', () => {
  for (const tank of TANKS) {
    const here = speciesHeld(tank).map(({ species }) => species as string);
    for (const id of READING_IDS) {
      for (const to of WORDS[id].moves) {
        const link = leadsTo(to, tank);
        if (link) expect(here.includes(link.place) || GAUGES[gaugeOf(link.place as ReadingId)].read(tank.state) !== null).toBe(true);
      }
    }
  }
  expect(leadsTo('fish_health', labTankOf(tankOf({}, { type: 'addColony', species: 'nerite', count: 4 })))).toBeNull();
});

it('every figure on a tank leads somewhere on the page', () => {
  for (const id of LENS_IDS) for (const { id: gauge } of lensOf(id).vessels) for (const { state } of TANKS) expect([gauge, isPlace(placeOf(gauge, state))]).toEqual([gauge, true]);
});

describe('a balance', () => {
  const sum = (column: number[]): number => column.reduce((all, amount) => all + amount, 0);

  /** All a reading's stocks gained or lost on record, straight off it, less what one of them handed another in the same step. */
  const recorded = (id: ReadingId, side: 'feeds' | 'drains', { days, state }: LabTank): number => {
    const stocks = HOLDS[id]!;
    const other = side === 'feeds' ? 'drains' : 'feeds';
    const causes = [...new Set(stocks.flatMap((of) => columnsOf(days.moved[of][side]).map(([name]) => name)))];
    return sum(
      causes.flatMap((cause) =>
        days.ticks.map((_, step) => {
          const all = (on: typeof side): number => sum(stocks.map((of) => (days.moved[of][on][cause]?.[step] ?? 0) * unitOf(of, state.tank.capacity).per));
          return Math.max(0, stocks.length > 1 ? all(side) - Math.min(all(side), all(other)) : all(side));
        })
      )
    );
  };

  it('draws every step of what came and what went, and tells apart what was done in one go', () => {
    for (const tank of TANKS) {
      for (const id of Object.keys(HOLDS) as ReadingId[]) {
        const balance = balanceOf(id, tank);
        if (!balance) continue;
        const { feeds, drains, spans, deeds, per } = balance;
        for (const part of [...feeds, ...drains]) {
          expect(part.pace).toHaveLength(spans.length);
          expect(Math.min(part.now, ...part.pace)).toBeGreaterThanOrEqual(0);
        }
        expect(feeds.length).toBeLessThanOrEqual(4);
        expect(drains.length).toBeLessThanOrEqual(4);
        const hours = per === 'day' ? 24 : 1;
        const drawn = (parts: typeof feeds): number => sum(parts.flatMap(({ pace }) => pace.map((each, step) => (each * Math.max(1, spans[step]!.until - spans[step]!.from)) / hours)));
        const done = (side: 'feeds' | 'drains'): number => sum(deeds.filter((deed) => deed.side === side).map(({ amount }) => amount));
        for (const [side, parts] of [['feeds', feeds], ['drains', drains]] as const) {
          const [told, all] = [drawn(parts) + done(side), recorded(id, side, tank)];
          expect([id, side, told <= all * 1.0001 + 1e-9, all - told < 0.02 * all + 0.1]).toEqual([id, side, true, true]);
        }
      }
    }
  });

  it('counts what one of its stocks hands another as neither come nor gone', () => {
    const tank = freshTank('community');
    const names = [...balanceOf('rotting', tank)!.feeds, ...balanceOf('rotting', tank)!.drains].map(({ name }) => name);
    expect(names).not.toContain(rowName('settling/waste'));
    expect(balanceOf('mulm', tank)!.feeds.map(({ name }) => name)).toContain(rowName('settling/waste'));
  });

  it('tells what goes by the day over the same day as its rows, and as the tank itself went', () => {
    const start = unkept(freshTank('community'));
    const at = [0, 1, 2, 3, 24, 25].map((hours) => (hours === 0 ? start : carried(start, carryOn(lifeOf(start), start.state.tick + hours))));
    /** Each as its balance counts it: what is dissolved by its mass, not by how much water is left around it. */
    const holds = {
      aob: GAUGES.ammoniaBacteria.read,
      nob: GAUGES.nitriteBacteria.read,
      media_nob: GAUGES.filterNitriteBacteria.read,
      level: GAUGES.water.read,
      kh: (state: LabTank['state']): number => getDkh(state.resources.kh, state.tank.capacity),
    };
    for (const [i, tank] of at.entries()) {
      for (const id of Object.keys(holds) as (keyof typeof holds)[]) {
        const balance = balanceOf(id, tank)!;
        const net = sum(balance.feeds.map(({ now }) => now)) - sum(balance.drains.map(({ now }) => now));
        const gross = sum([...balance.feeds, ...balance.drains].map(({ now }) => now));
        expect(balance.per).toBe('day');
        if (i >= 4) expect([id, Math.abs(holds[id](tank.state)! - holds[id](at[i - 4]!.state)! - net) <= 0.03 * gross]).toEqual([id, true]);
      }
    }
  });

  it('is drawn as nothing where all there was of it is nothing, and shorter for a tank with no thirty days behind it', () => {
    const young = labTankOf(tankOf({ filter: { enabled: true } }, { type: 'doseAmmonia', ppm: 2 }));
    const lived = carried(young, carryOn(lifeOf(young), young.state.tick + 6));
    const height = (id: ReadingId, tank: LabTank): number => figureHeight(id, tank, balanceOf(id, tank));
    expect(height('bodies', lived)).toBe(0);
    expect(sayNone(lived)).toBe('None yet.');
    expect(height('tan', lived)).toBeGreaterThan(0);
    expect(height('tan', lived)).toBeLessThan(height('tan', freshTank('community')));
  });

  it('has the bed letting go where it feeds the water, and binding where it drains it', () => {
    expect(rowName('substrate-binding', 'drains')).toBe('The bed, binding');
    expect(rowName('substrate-binding', 'feeds')).toBe('The bed, letting go');
    const both = TANKS.filter((tank) => balanceOf('po4', tank)?.feeds.some(({ name }) => name === rowName('substrate-binding', 'drains')));
    expect(both).toEqual([]);
  });

  it('has a hand laid on the tank as something done in one go', () => {
    const tank = handled(freshTank('community'), { hand: 'waterChange', settings: { share: 0.5, vacuum: 0 } });
    expect(balanceOf('no3', tank)!.deeds).toContainEqual(expect.objectContaining({ name: 'You: water change', by: 'hand', side: 'drains', tick: tank.state.tick }));
  });
});

const PLACES = (tank: LabTank): Place[] => stretchesOf(tank).flatMap(({ places }) => places);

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
  const gone = applyAction(tank.state, { type: 'removeFish', fishId: tank.state.fish[0]!.id }).state;
  expect(places(gone)).not.toContain('betta');
});
