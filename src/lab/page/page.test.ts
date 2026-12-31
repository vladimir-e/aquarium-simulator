import { describe, expect, it } from 'vitest';
import { COLONY_SPECIES, DEFAULT_CONFIG, applyAction, fishLifeStage, fishSize, freeAmmoniaPpm, getDkh, getMassFromPpm, getPh, scaleOrganics } from '../../index.js';
import { TABLE, bandOf, type Band } from '../../cli/scenarios/readings.js';
import { PRESETS } from '../../presets/index.js';
import { READINGS, READING_IDS, type ReadingId } from '../../readings/index.js';
import { edgesOf, type Edges } from '../bands/bands.js';
import { GAUGES, GAUGE_IDS, gaugeOf, type Gauge } from '../bands/gauges.js';
import { drawingOf } from '../draw/catalogue.js';
import { mean } from '../figures.js';
import { freshTank } from '../grow/fresh.js';
import { forecast, type Hours } from '../hands/forecast.js';
import { HANDS } from '../hands/index.js';
import { carryOn, lifeOf } from '../hands/keeping.js';
import { GIVING, ROWS, causeOf } from '../lenses/causes.js';
import { JUDGED, outOf, type Judged } from '../lenses/judging.js';
import { calmLead, leadAtOnce, mendFor, toMend, type Lead } from '../lenses/lead.js';
import { LENS_IDS, lensOf } from '../lenses/lenses.js';
import { speciesHeld } from '../lenses/species.js';
import { standingOf } from '../lenses/standing.js';
import { TALLIED } from '../run/days.js';
import { STOCKS } from '../run/hour.js';
import { carried, handled } from '../tank/tank.js';
import type { LabTank } from '../terms.js';
import { BUSY, fishOf, labTankOf, livedDay, tankOf } from '../testing.js';
import { absent } from './Section.js';
import { HOLDS, balanceOf, unitOf, rowName, thisDay } from './balance.js';
import { headOf, isPlace, leadsTo, lensAt, parentOf, placeOf, stretchesOf, type Place } from './places.js';
import { figureHeight, sayNone } from './Figure.js';
import { adviceOn, remediesFor, type Remedy, type Tried } from './remedies.js';
import { SETS } from './sets.js';
import { STRETCHES, WORDS } from './words.js';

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
    const says = [...READING_IDS.flatMap((id) => [WORDS[id].is, WORDS[id].why, WORDS[id].against ?? '']), ...Object.values(STRETCHES).flatMap(({ about, says: told }) => [about, told]), ...Object.values(ROWS), ...Object.values(GIVING)];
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
  const untold = READING_IDS.filter((id) => READINGS[id].read(empty, DEFAULT_CONFIG) === null && absent(id).includes('water'));
  missing(untold, (id) => `A tank full of water has no '${id}', and is told it has no water: say what is missing in \`absent\`, src/lab/page/Section.tsx.`);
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
  const band = (id: ReadingId): Band => bandOf(TABLE.find((row) => row.id === id)!, { ammonia: 0, nitrite: 0, nitrate: 0, co2: 0 })!;
  expect(WORDS.shade.against).toContain(`${100 * band('shade').green[1]}%`);
  expect(WORDS.floor_par.against).toContain(`under ${band('floor_par').amber[0]} the floor is dark`);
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

  /** All a reading's stocks gained or lost on record, straight off it, less what one of them handed another in the same step. */
  const recorded = (id: ReadingId, side: 'feeds' | 'drains', { days, state }: LabTank): number => {
    const stocks = HOLDS[id]!;
    const other = side === 'feeds' ? 'drains' : 'feeds';
    const causes = [...new Set(stocks.flatMap((of) => Object.keys(days.moved[of][side])))];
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
    expect(names).not.toContain(ROWS['settling/waste']);
    expect(balanceOf('mulm', tank)!.feeds.map(({ name }) => name)).toContain(ROWS['settling/waste']);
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

const isReading = (place: Place): place is ReadingId => (READING_IDS as Place[]).includes(place);
const PLACES = (tank: LabTank): Place[] => stretchesOf(tank).flatMap(({ places }) => places);

describe('what to do', () => {
  it('is an act the lab has, and one the tank takes and is changed by', () => {
    for (const tank of TANKS) {
      for (const place of PLACES(tank)) {
        for (const { reach } of remediesFor(tank, place)) {
          expect(HANDS).toHaveProperty(reach.hand);
          expect([place, reach.hand, handled(tank, reach) !== tank]).toEqual([place, reach.hand, true]);
        }
      }
    }
  });

  const memoised = (tried: (remedy: Remedy) => Tried): ((remedy: Remedy) => Tried) => {
    const known = new Map<string, Tried>();
    return (remedy) => {
      const key = JSON.stringify(remedy.reach);
      const found = known.get(key) ?? tried(remedy);
      known.set(key, found);
      return found;
    };
  };

  const FOUL = labTankOf(tankOf({ filter: { enabled: true } }, ...fishOf(4, 'neon_tetra'), { type: 'doseAmmonia', ppm: 2 }));
  const run = (tank: LabTank) => {
    const left = forecast(lifeOf(tank));
    return ({ reach }: Remedy): Tried => ({ left, done: forecast(lifeOf(handled(tank, reach))) });
  };

  it('lists only what moves a reading toward its band, most first', () => {
    const tried = run(FOUL);
    const { heading, answers } = adviceOn('tan', FOUL, false, tried);
    expect(heading).toBe('What to do');
    expect(answers.map(({ remedy }) => remedy.reach.hand)).toContain('waterChange');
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

  const adviceFor = (place: Place, tank: LabTank): ReturnType<typeof adviceOn> => adviceOn(place, tank, false, run(tank));
  const handsIn = (place: Place, tank: LabTank): string[] => adviceFor(place, tank).answers.map(({ remedy }) => remedy.reach.hand);

  it('is bottled ammonia only where no animal lives', () => {
    for (const tank of TANKS.filter(({ state }) => state.fish.length + state.colonies.length > 0)) {
      expect(PLACES(tank).flatMap((place) => remediesFor(tank, place)).filter(({ reach }) => reach.hand === 'doseAmmonia')).toEqual([]);
    }
    const empty = labTankOf(tankOf({ filter: { enabled: true } }));
    expect(remediesFor(empty, 'tan').map(({ reach }) => reach.hand)).toContain('doseAmmonia');
  });

  const SOFT = labTankOf(tankOf({ tankCapacity: 20, tapKh: 0.6, tapGh: 1, filter: { enabled: true }, initialTemperature: 25, roomTemperature: 25 }, ...fishOf(1, 'neon_tetra')));

  it('is limestone for soft water, and not the wood that softens it', () => {
    for (const reading of ['kh', 'gh'] as const) {
      const { heading, answers } = adviceFor(reading, SOFT);
      expect(heading).toBe('What to do');
      expect(answers.map(({ remedy }) => remedy.reach)).toEqual([{ hand: 'placeHardscape', settings: { piece: 'calcite_rock' } }]);
    }
  });

  const hard = tankOf({ filter: { enabled: true }, light: { enabled: true }, tapKh: 14, initialTemperature: 25, roomTemperature: 25 }, ...fishOf(4, 'neon_tetra'), { type: 'addPlant', species: 'java_fern', initialSize: 40 });
  const HARD = labTankOf(hard, { day: livedDay(hard, () => ({ costs: { ph: 0.3 }, earned: 0.1 })) });

  it('starts no device for what it is not for', () => {
    expect(remediesFor(HARD, 'neon_tetra').length).toBeGreaterThan(0);
    for (const place of ['neon_tetra', 'ph'] as const) expect(remediesFor(HARD, place).map(({ reach }) => reach.hand)).not.toContain('co2Generator');
    const { state } = FOUL;
    const nitrite = labTankOf({ ...state, resources: { ...state.resources, nitrite: getMassFromPpm(2, state.resources.water) } });
    expect(adviceFor('no2', nitrite).heading).toBe('What to do');
    expect(remediesFor(nitrite, 'no2').map(({ reach }) => reach.hand)).toEqual(['waterChange', 'waterChange']);
  });

  it('is nothing that takes another figure out of its band, in band or out', () => {
    const chill = (ppm: number): LabTank => {
      const state = tankOf({ initialTemperature: 21.3, roomTemperature: 21.3, tapWaterTemperature: 1, filter: { enabled: true } }, ...fishOf(6, 'neon_tetra'));
      return labTankOf({ ...state, resources: { ...state.resources, nitrite: getMassFromPpm(ppm, state.resources.water) } });
    };
    const { high } = edgesOf(chill(0).state).nitrite!;
    for (const [ppm, heading] of [[high!.watch * 0.8, 'What would move it'], [(high!.watch + high!.alert) / 2, 'What to do']] as const) {
      expect(adviceFor('no2', chill(ppm))).toMatchObject({ heading, answers: [] });
    }
  });

  it('is nothing that wears down somebody else here', () => {
    const still = tankOf({ tankCapacity: 40, initialTemperature: 26, roomTemperature: 26 }, ...fishOf(1, 'betta'));
    const tank = labTankOf({ ...still, resources: { ...still.resources, oxygen: 3 }, equipment: { ...still.equipment, filter: { ...still.equipment.filter, enabled: false } } });
    expect(remediesFor(tank, 'o2').map(({ reach }) => reach.hand)).toEqual(expect.arrayContaining(['airPump', 'powerhead']));
    expect(handsIn('o2', tank)).not.toContain('powerhead');
  });

  it('starts no current that wears down who lives here, for a reading in its band', () => {
    const still = tankOf({ tankCapacity: 40, initialTemperature: 26, roomTemperature: 26, filter: { enabled: false } }, ...fishOf(1, 'betta'));
    const calm = labTankOf(still);
    const reach = remediesFor(calm, 'o2').find(({ reach: { hand } }) => hand === 'powerhead')!.reach;
    const [left, done] = [forecast(lifeOf(calm)), forecast(lifeOf(handled(calm, reach)))];
    expect(done.weakest.betta!.at(-1) ?? 0).toBeLessThan(left.weakest.betta!.at(-1)! - 10);
    expect(adviceFor('o2', calm).heading).toBe('What would move it');
    expect(handsIn('o2', calm)).not.toContain('powerhead');
  });

  it('offers nothing anywhere on the page that leaves a species clearly lower, or a judged figure newly out', () => {
    let offered = 0;
    for (const tank of [freshTank('overcrowded'), FOUL]) {
      const tried = memoised(run(tank));
      const now = edgesOf(tank.state);
      for (const place of PLACES(tank)) {
        for (const { remedy } of adviceOn(place, tank, false, tried).answers) {
          offered++;
          const { left, done } = tried(remedy);
          const after = edgesOf(handled(tank, remedy.reach).state);
          for (const [species, hours] of Object.entries(left!.weakest)) {
            const lowest = Math.min(...done!.weakest[species as 'betta']!.map((value) => value ?? 0));
            expect([place, remedy.title, species, lowest >= Math.min(...hours.map((value) => value ?? 0)) - 5]).toEqual([place, remedy.title, species, true]);
          }
          const worst = (hours: Hours, edges: Edges, gauge: Judged): boolean => hours.some((value) => outOf(gauge, value, edges)?.severity === 'alert');
          for (const gauge of JUDGED) if (!worst(left![gauge], now, gauge)) expect([place, remedy.title, gauge, worst(done![gauge], after, gauge)]).toEqual([place, remedy.title, gauge, false]);
        }
      }
    }
    expect(offered).toBeGreaterThan(5);
  }, 120_000);

  it('blames age for nothing but age', () => {
    const { state } = labTankOf(tankOf({}, ...fishOf(1, 'betta')));
    const costing = (harm: string): string => adviceOn('betta', labTankOf(state, { day: livedDay(state, () => ({ costs: { [harm]: 0.1 }, earned: 0.1 })) }), false, () => ({ left: undefined, done: undefined })).says!;
    expect(costing('age')).toContain('Only its age');
    expect(costing('shell')).not.toContain('age');
  });

  it('has what the plate puts first among it', () => {
    let led = 0;
    for (const tank of [FOUL, SOFT, ...TANKS]) {
      const mending = toMend(tank);
      const lead = mending && mendFor(lifeOf(tank), mending);
      if (!lead?.gauge || !outOf(lead.gauge as Judged, GAUGES[lead.gauge].read(tank.state), edgesOf(tank.state))) continue;
      led++;
      expect(adviceFor(placeOf(lead.gauge, tank.state), tank).answers.map(({ remedy }) => remedy.title)).toContain(lead.title);
    }
    expect(led).toBeGreaterThan(1);
  }, 120_000);

  it('is nothing wrong only for a reading that has a band', () => {
    const calm = labTankOf(tankOf({ filter: { enabled: true } }, ...fishOf(2, 'neon_tetra')));
    expect(adviceFor('no3', calm).says).toContain('It is in its band');
    expect(adviceFor('aob', calm).says ?? '').not.toContain('band');
  });

  it('judges a colony by itself, and not by a weaker one beside it', () => {
    const state = tankOf({ filter: { enabled: true } }, { type: 'addColony', species: 'cherry_shrimp', count: 20 }, { type: 'addColony', species: 'nerite', count: 6 });
    const low = { ...state, colonies: state.colonies.map((colony) => ({ ...colony, condition: colony.species === 'nerite' ? 20 : 50 })) };
    const tank = labTankOf(low, { day: livedDay(low, () => ({ costs: { starvation: 0.3 } })) });
    const left = forecast(lifeOf(tank));
    const stood = left.weakest.cherry_shrimp!.map(() => 50);
    const tried = (): Tried => ({ left: { ...left, weakest: { ...left.weakest, cherry_shrimp: stood } }, done: { ...left, weakest: { ...left.weakest, cherry_shrimp: stood.map((value, hour) => value + hour / 4) } } });
    const [reading, species] = [adviceOn('cherry_shrimp_condition', tank, false, tried), adviceOn('cherry_shrimp', tank, false, tried)];
    expect(species.answers.map(({ remedy }) => remedy.title)).toContainEqual(expect.stringMatching(/^Feed/));
    expect(reading.answers).toEqual(species.answers);
    expect(adviceOn('nerite_condition', tank, false, tried).answers).toEqual([]);
  });

  const switched = (tank: LabTank, hand: 'filter' | 'heater', hours: number): LabTank => {
    const off = handled(tank, { hand, settings: { ...HANDS[hand].start(tank.state, tank.keeper) as object, enabled: false } });
    return hours === 0 ? off : carried(off, carryOn(lifeOf(off), off.state.tick + hours));
  };
  const RUNNING = freshTank('community');

  it('leads with starting what was stopped, with what that costs on the way', () => {
    const tank = switched(RUNNING, 'filter', 72);
    for (const place of ['filter_flow', 'media_nob', 'no2', 'o2'] as const) expect([place, handsIn(place, tank)[0]]).toEqual([place, 'filter']);
    const [first] = adviceFor('no2', tank).answers;
    const { left, done } = run(tank)(first!.remedy);
    const peak = (hours: Hours): number => Math.max(...hours.map((value) => value ?? 0));
    if (peak(done!.nitrite) > edgesOf(tank.state).nitrite!.high!.watch && peak(done!.nitrite) > 1.3 * peak(left!.nitrite)) expect(first!.cost).toMatch(/^Nitrite climbs to/);
    expect(handsIn('temp', switched(RUNNING, 'heater', 72))[0]).toBe('heater');
    expect(remediesFor(tank, 'no3').map(({ reach }) => reach.hand)).not.toContain('filter');
  }, 60_000);

  const leadOn = (tank: LabTank): Lead => leadAtOnce(tank) ?? mendFor(lifeOf(tank), toMend(tank)!) ?? calmLead(tank);

  it.each(PRESETS.filter(({ id }) => freshTank(id).state.equipment.filter.enabled).map(({ id }) => id))('starts a stopped filter first on %s, on the plate and wherever the filter shows, as soon as it is off and days after', (id) => {
    for (const hours of [0, 72]) {
      const tank = switched(freshTank(id), 'filter', hours);
      if (standingOf(tank).isEmpty) continue;
      const lead = leadOn(tank);
      expect([hours, lead.reach?.hand, lead.result]).toEqual([hours, 'filter', expect.stringMatching(/^Left off, /)]);
      const tried = memoised(run(tank));
      for (const place of ['filter_flow', 'media_aob', 'media_nob', 'no2', 'tan', 'o2'] as const) {
        const { heading, answers } = adviceOn(place, tank, false, tried);
        expect([hours, place, heading, answers[0]?.remedy.title]).toEqual([hours, place, 'What to do', lead.title]);
      }
      for (const place of ['debris', 'rotting', 'filter_flow', 'media_aob'] as const) {
        const { says, answers } = adviceOn(place, tank, false, tried);
        expect(answers.map(({ remedy }) => remedy.reach.hand)).not.toContain('filterClean');
        expect(says ?? '').not.toMatch(/^Nothing|nothing worth/);
      }
    }
  }, 60_000);

  const stoppedNow = (hand: 'heater' | 'airPump', kit: Parameters<typeof tankOf>[0], oxygen?: number): LabTank => {
    const state = tankOf({ initialTemperature: 25, filter: { enabled: true }, ...kit }, ...fishOf(6, 'neon_tetra'));
    const on = labTankOf({ ...state, resources: { ...state.resources, ...(oxygen !== undefined && { oxygen }) } });
    return handled(on, { hand, settings: { ...HANDS[hand].start(on.state, on.keeper) as object, enabled: false } });
  };

  it('starts a stopped heater first where the room is too cold for the animals here, and not where it is warm enough', () => {
    const heater = { enabled: true, targetTemperature: 25, wattage: 100 };
    const cold = stoppedNow('heater', { heater, roomTemperature: 15 });
    expect(leadOn(cold)).toMatchObject({ reach: { hand: 'heater' }, gauge: 'temperature', result: expect.stringMatching(/^Left off, temperature drops to/) as string });
    expect(adviceFor('temp', cold)).toMatchObject({ heading: 'What to do', says: 'It is in its band, but the heater is off.' });
    expect(handsIn('temp', cold)[0]).toBe('heater');
    const warm = stoppedNow('heater', { heater, roomTemperature: 25 });
    expect(leadOn(warm).reach).toBeNull();
    expect(adviceFor('temp', warm).heading).toBe('What would move it');
  });

  it('starts a stopped air pump first where the oxygen falls without it, and not where it does not', () => {
    const airPump = { enabled: true };
    const crowd = Array.from({ length: 6 }, () => ({ type: 'addFish', species: 'angelfish', size: 60 }) as const);
    const dense = tankOf({ tankCapacity: 150, initialTemperature: 28, roomTemperature: 28, airPump, filter: { enabled: false } }, ...crowd);
    const stuffed = labTankOf({ ...dense, resources: { ...dense.resources, waste: scaleOrganics(dense.equipment.substrate.organicReserve, 0), oxygen: edgesOf(dense).oxygen!.low!.watch * 1.02, food: { ...dense.resources.food, grams: 12, carbon: 5 } } });
    const breathless = handled(stuffed, { hand: 'airPump', settings: { enabled: false } });
    expect(forecast(lifeOf(breathless)).oxygen.some((value) => outOf('oxygen', value, edgesOf(breathless.state))?.side === 'low')).toBe(true);
    expect(leadOn(breathless)).toMatchObject({ reach: { hand: 'airPump' }, gauge: 'oxygen' });
    expect(handsIn('o2', breathless)[0]).toBe('airPump');
    expect(leadOn(stoppedNow('airPump', { airPump, roomTemperature: 25 })).reach).toBeNull();
  });

  it('starts no device again for a figure that is out on the side it would push it to', () => {
    const hot = stoppedNow('heater', { heater: { enabled: true, targetTemperature: 25, wattage: 100 }, initialTemperature: 34, roomTemperature: 34 });
    expect(handsIn('temp', hot)).not.toContain('heater');
    expect(leadOn(hot).reach?.hand).not.toBe('heater');
  });

  it('says what an act would have cost where that is all that keeps it off', () => {
    const chilled = tankOf({ initialTemperature: 21.3, roomTemperature: 21.3, tapWaterTemperature: 1, filter: { enabled: true } }, ...fishOf(6, 'neon_tetra'));
    const tank = labTankOf({ ...chilled, resources: { ...chilled.resources, nitrite: getMassFromPpm(0.2, chilled.resources.water) } });
    expect(adviceFor('no2', tank)).toMatchObject({ answers: [], says: expect.stringMatching(/costs more than it brings\. Change \d+% of the water: (temperature|the neon tetras) drops? to/) as string });
  });

  it('tells the condition of a colony as its species is told', () => {
    const tank = labTankOf(BUSY.state, { day: livedDay(BUSY.state, () => ({ costs: { starvation: 0.6 }, earned: 0.2 })) });
    const tried = memoised(run(tank));
    expect(tank.state.colonies.length).toBeGreaterThan(0);
    for (const { species } of tank.state.colonies) expect(adviceOn(`${species}_condition`, tank, false, tried)).toEqual(adviceOn(species, tank, false, tried));
  }, 60_000);

  it('offers no act that is gone by the second day, nor one whose result is that it makes no difference', () => {
    const bare = tankOf({ filter: { enabled: true } });
    const faint = labTankOf({ ...bare, resources: { ...bare.resources, nitrite: getMassFromPpm(0.11, bare.resources.water) } }, { keeper: { schedule: [{ every: 7, action: { type: 'waterChange', amount: 0.1 } }] } });
    expect(handsIn('no2', faint)).toEqual([]);
    let offered = 0;
    for (const tank of [freshTank('community'), freshTank('bare'), freshTank('nano-shrimp')]) {
      const tried = memoised(run(tank));
      for (const place of PLACES(tank)) {
        const { heading, answers } = adviceOn(place, tank, false, tried);
        for (const { remedy, result } of answers) {
          offered++;
          expect([place, remedy.title, result]).not.toEqual([place, remedy.title, expect.stringMatching(/^(By .*|It) (it )?makes no difference/)]);
          if (heading !== 'What would move it' || !isReading(place)) continue;
          const { left, done } = tried(remedy);
          const gauge = gaugeOf(place);
          const second = left![gauge].map((value, hour) => Math.abs((done![gauge][hour] ?? 0) - (value ?? 0))).slice(-24);
          expect([place, remedy.title, mean(second) >= 10 ** -GAUGES[gauge].digits]).toEqual([place, remedy.title, true]);
        }
      }
    }
    expect(offered).toBeGreaterThan(20);
  }, 120_000);

  it('is nothing that leaves fewer bacteria', () => {
    const tried = run(RUNNING);
    for (const place of ['aob', 'nob', 'media_aob', 'media_nob', 'nitrosomonas', 'comammox'] as const) {
      const gauge = gaugeOf(place);
      for (const { remedy } of adviceOn(place, RUNNING, false, tried).answers) {
        const { left, done } = tried(remedy);
        expect([place, remedy.title, done![gauge].at(-1)! > left![gauge].at(-1)!]).toEqual([place, remedy.title, true]);
      }
    }
  }, 60_000);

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
