import { describe, expect, it } from 'vitest';
import { BODY_LINE, MIN_FEED_G, frySize, getKhMass, getMassFromPpm, type SimulationState } from '../../index.js';
import type { Keeper } from '../../keeper/index.js';
import { PRESETS } from '../../presets/index.js';
import { edgesOf } from '../bands/bands.js';
import { BACTERIA, gaugeOf } from '../bands/gauges.js';
import { DAY } from '../figures.js';
import { freshTank } from '../grow/fresh.js';
import { candidatesFor } from '../hands/candidates.js';
import { PINCH, RATION, rationOf, type Feeding } from '../hands/feeding.js';
import { forecast } from '../hands/forecast.js';
import { lifeOf } from '../hands/keeping.js';
import { HANDS, reached } from '../hands/index.js';
import { titleOf } from '../hands/record.js';
import { LEFT, runName, tableOf, type Table } from '../lenses/advice.js';
import { hungerOf, reserveOf } from '../lenses/condition.js';
import { leadOf } from '../lenses/lead.js';
import { speciesHeld } from '../lenses/species.js';
import { handled } from '../tank/tank.js';
import type { LabTank, Reach } from '../terms.js';
import { BUSY, fishOf, labTankOf, livedDay, livedOn, setTo, tableFor, tankOf } from '../testing.js';
import { bodyOf } from './holds.js';
import { leadersOn } from './parts.js';
import { adviceOn } from './remedies.js';
import { FILTERED, HEATED, LIT, adviceFor, animals, both, crowded, drained, gassed, handsIn, harmedBy, inRoom, leadFor, opened, placeOfLead, placesOf, planted, stop, tanksWith, unfed } from '../sweep.js';
import { WORDS } from './words.js';

const TIME = 120_000;
const HOME = { filter: { enabled: true }, initialTemperature: 25, roomTemperature: 25 };
const holding = (state: SimulationState, resources: Partial<SimulationState['resources']>): SimulationState => ({ ...state, resources: { ...state.resources, ...resources } });
const crowd = (): LabTank => opened(tanksWith(crowded, 1)[0]!);
/** The crowd kept warm, with its filter just stopped: one tank, so that its table is worked out once. */
const STIFLED = stop(livedOn(setTo(crowd(), 'heater', { enabled: true, targetTemperature: 27 }), DAY), 'filter');
const planting = { type: 'addPlant', species: 'amazon_sword', initialSize: 60 } as const;

describe('what was wrong with it before', () => {
  it.each([12, 3])('C1: fish are to be fed with %i in 100 left, on the plate, in their own section and in their reserve’s', (percent) => {
    const tank = drained(labTankOf(tankOf(HOME, ...fishOf(8, 'neon_tetra'))), percent, () => true);
    expect(leadFor(tank)).toMatchObject({ reach: { hand: 'feed' }, species: 'neon_tetra' });
    for (const place of ['neon_tetra', 'fish_reserve', 'fish_health'] as const) expect([place, handsIn(place, tank)[0]]).toEqual([place, 'feed']);
  }, TIME);

  it('C2: a body that rots a little slower is no reason to leave the starving unfed', () => {
    const tank = unfed(crowd(), 27);
    const { rows } = tableFor(tank);
    const feed = rows.find(({ reach }) => reach.hand === 'feed')!;
    expect([feed.harm, feed.isOffered]).toEqual([null, true]);
    for (const place of placesOf(tank)) expect(adviceFor(place, tank).says ?? '').not.toMatch(/costs more than it brings\. Feed/);
  }, TIME);

  it('C3: a CO₂ system that would gas the fish is started again nowhere, and what it would cost them is said', () => {
    const [id] = tanksWith(both(animals, HEATED, ({ plants }) => plants.length > 0), 1);
    const tank = livedOn(stop(gassed(opened(id!)), 'co2Generator'), DAY);
    const start = tableFor(tank).rows.find(({ reach }) => reach.hand === 'co2Generator')!;
    expect(harmedBy(tank, start.reach).length).toBeGreaterThan(0);
    for (const place of placesOf(tank)) expect([place, handsIn(place, tank)]).toEqual([place, expect.not.arrayContaining(['co2Generator'])]);
    expect(adviceFor('co2', tank).answers.length > 0 || /Start the CO₂.*(condition, not|die of it)/.test(adviceFor('co2', tank).says!)).toBe(true);
  }, TIME);

  const neverSaysStart = (tank: LabTank): void => {
    for (const place of placesOf(tank)) expect([place, adviceFor(place, tank).says ?? '']).toEqual([place, expect.not.stringContaining('Start the lamp')]);
  };

  it('W1: a lamp the plate leads with is what every plant’s section it helps says to start', () => {
    const lit = { ...HOME, light: { enabled: true }, substrate: { type: 'gravel' as const } };
    const tank = livedOn(stop(livedOn(labTankOf(tankOf(lit, planting, planting, { type: 'addPlant', species: 'java_fern', initialSize: 60 })), DAY), 'light'), 9 * DAY);
    const lead = leadFor(tank);
    expect(lead).toMatchObject({ reach: { hand: 'light' }, result: expect.stringMatching(/^Left off, /) });
    expect(handsIn(placeOfLead(lead, tank), tank)[0]).toBe('light');
    neverSaysStart(tank);
  }, TIME);

  it.each(tanksWith(both(LIT, planted, ({ fish }) => fish.length > 0), 1))('W1: nor is the lamp of %s refused anywhere, with fish in it', (id) => {
    neverSaysStart(livedOn(stop(opened(id), 'light'), 5 * DAY));
  }, TIME);

  it('W2: the condition of the fish offers what their own sections do', () => {
    const tank = STIFLED;
    const lead = leadFor(tank);
    expect(lead.reach?.hand).toBe('filter');
    expect(handsIn(lead.species!, tank)).toContain('filter');
    expect(handsIn('fish_health', tank)).toContain('filter');
  }, TIME);

  it('W3: the reason to start a device is one it helps, and its cost is told as it goes', () => {
    const tank = STIFLED;
    const lead = leadFor(tank);
    const { left, rows } = tableFor(tank);
    const { done, cost } = rows.find(({ title }) => title === lead.title)!;
    const alive = (run: typeof left): number => Object.values(run.lives).filter(({ species, condition }) => species === lead.species && condition.at(-1) !== null).length;
    expect(alive(done)).toBeGreaterThan(alive(left));
    expect(lead.cost).toBe(cost?.says);
    const { high } = edgesOf(tank.state).nitrite!;
    if (done.nitrite.at(-1)! > high!.watch * 1.2 && left.nitrite.at(-1)! < high!.watch) expect(cost!.says).not.toContain('first');
    for (const [id, says] of [[-DAY, 'first'], [-1, 'and']] as const) {
      const spike = done.nitrite.map((_, hour) => (hour > 0 && (id === -1 || hour < DAY - 2) ? Math.max(high!.alert, ...left.nitrite.map(Number)) * 3 : 0));
      const runs = { ...Object.fromEntries(rows.map((row) => [runName(row.reach), { ...left, nitrite: spike }])), [LEFT]: left };
      expect(tableOf({ ...tank }, runs)!.rows[0]!.cost!.says).toMatch(new RegExp(`^Nitrite climbs to .* ${says}`));
    }
  }, TIME);

  it('W4: what runs too hard is turned down or off, by the plate and the page alike, back to what those here need', () => {
    const hot = livedOn(setTo(labTankOf(tankOf(HOME, ...fishOf(6, 'neon_tetra'))), 'heater', { enabled: true, targetTemperature: 32, wattage: 300 }), DAY);
    const { low, high } = edgesOf(hot.state).temperature!;
    const lead = leadFor(hot);
    expect(lead.reach?.hand).toBe('heater');
    expect(adviceFor('temp', hot).answers[0]!.title).toBe(lead.title);
    const ends = tableFor(hot).rows.find(({ title }) => title === lead.title)!.done.temperature.at(-1)!;
    expect([ends > low!.watch, ends < high!.watch]).toEqual([true, true]);
    const gas = labTankOf(tankOf({ ...HOME, light: { enabled: true }, co2Generator: { enabled: true, bubbleRate: 4, schedule: { startHour: 0, duration: 24 } } }, ...fishOf(6, 'neon_tetra')));
    expect(leadFor(livedOn(gas, 12))).toMatchObject({ reach: { hand: 'co2Generator', settings: { enabled: false } }, title: 'Switch the CO₂ off' });
  }, TIME);

  it('W5: the plate goes on to the next thing wrong where nothing helps the first', () => {
    const state = tankOf({ ...HOME, tapWaterTemperature: 15 }, ...fishOf(6, 'neon_tetra'));
    const tank = labTankOf(holding(state, { kh: getKhMass(40, state.resources.water), nitrate: getMassFromPpm(1.4 * edgesOf(state).nitrate!.high!.watch, state.resources.water) }));
    const { left, rows } = tableFor(tank);
    const runs = { ...Object.fromEntries(rows.map(({ reach, done }) => [runName(reach), { ...done, ph: left.ph }])), [LEFT]: left };
    const table = tableOf(tank, runs)!;
    expect(table.concerns.map(({ gauge }) => gauge)).toEqual(expect.arrayContaining(['ph', 'nitrate']));
    expect(table.concerns.findIndex(({ gauge }) => gauge === 'ph')).toBeLessThan(table.concerns.findIndex(({ gauge }) => gauge === 'nitrate'));
    expect(adviceOn('ph', tank, false, table).answers).toEqual([]);
    expect(leadOf(tank, { ...table, concerns: table.concerns.filter(({ gauge }) => gauge === 'ph' || gauge === 'nitrate') })).toMatchObject({ reach: { hand: 'waterChange' }, gauge: 'nitrate' });
  }, TIME);

  it('W6: one starving fish among fed ones is its species’ hunger, everywhere', () => {
    const tank = drained(labTankOf(tankOf(HOME, ...fishOf(12, 'neon_tetra'))), 5, (_, at) => at === 3);
    expect(reserveOf(tank, 'neon_tetra')).toBeCloseTo(5, 3);
    expect(hungerOf(tank, 'neon_tetra')).toBe('alert');
    expect(speciesHeld(tank)[0]!.severity).toBe('alert');
    const body = bodyOf(tank, 'neon_tetra')!;
    expect(body.rows.find(({ name }) => name === 'Reserve')!.value).toBe('5% full');
    expect(leadersOn('neon_tetra', tank, body).reserve).toMatchObject({ title: 'Reserve 5% full', isWrong: true });
    expect(leadFor(tank).reach?.hand).toBe('feed');
    expect(handsIn('fish_reserve', tank)[0]).toBe('feed');
  }, TIME);

  it('W7: the gut tells when the fish last ate, whoever fed it, the feeder among them', () => {
    const stocked = labTankOf(tankOf(HOME, ...fishOf(20, 'neon_tetra')), { done: [{ tick: 0, hand: 'feed', settings: {}, title: 'Feed' }] });
    const line = (tank: LabTank): string => leadersOn('neon_tetra', tank, bodyOf(tank, 'neon_tetra')!).gut!.line;
    expect(line(livedOn(stocked, 4 * DAY))).toBe('nothing eaten in 24 hours');
    expect(line(stocked)).toBe('nothing eaten yet');
    const kept = livedOn(setTo(stocked, 'autoFeeder', { enabled: true, amount: MIN_FEED_G }), 5 * DAY - 6);
    const [fish] = kept.state.fish;
    const ate = kept.day.filter(({ fares }) => (fares.neon_tetra![fish!.id]!.ate?.food ?? 0) > rationOf(kept.state, [fish!]) / 50);
    expect(kept.state.tick - ate.at(-1)!.tick).toBeGreaterThan(0);
    expect(line(kept)).toBe(`ate ${kept.state.tick - ate.at(-1)!.tick} h ago`);
  }, TIME);

  it('W8: a ration is the keeper’s, on the plate and on the page, whoever does the feeding', () => {
    const shrimp = tankOf(HOME, { type: 'addColony', species: 'cherry_shrimp', count: 40 });
    const hungry = { ...shrimp, colonies: shrimp.colonies.map((colony) => ({ ...colony, budget: { ...colony.budget, reserve: colony.budget.reserve * 0.1 } })) };
    const tank = labTankOf(hungry, { taken: ['feed'], keeper: { schedule: [{ every: 1, action: { type: 'feed', amount: 0.07 } }] } });
    expect(leadFor(tank)).toMatchObject({ reach: { hand: 'feed', settings: { type: 'feed', amount: 0.07 } } });
    expect(adviceFor('cherry_shrimp', tank).answers[0]!.title).toBe(leadFor(tank).title);
    const feeder = candidatesFor(tank).find(({ hand }) => hand === 'autoFeeder')!;
    expect(feeder.settings).toMatchObject({ amount: 0.07 });
  }, TIME);

  it('Codex: whoever is sold or taken out has not died of it', () => {
    const tank = labTankOf(tankOf(HOME, ...fishOf(4, 'neon_tetra'), ...[1, 2].map((over) => ({ type: 'addFish', species: 'guppy', size: frySize('guppy') + over }) as const)));
    const sell = tableFor(tank).rows.find(({ reach }) => reach.hand === 'sellFry')!;
    expect(sell.after.fish.some(({ species }) => species === 'guppy')).toBe(false);
    expect([sell.harm, sell.isOffered]).toEqual([null, true]);
    expect(handsIn('fry', tank)).toEqual(['sellFry']);
  }, TIME);

  it('a figure a digit past its line is told as no cost', () => {
    const tank = labTankOf(tankOf(HOME, ...fishOf(4, 'neon_tetra')));
    const { left, rows } = tableFor(tank);
    const { high } = edgesOf(tank.state).ph!;
    const costAt = (ph: number): string | undefined => {
      const runs = { ...Object.fromEntries(rows.map(({ reach }) => [runName(reach), { ...left, ph: left.ph.map(() => ph) }])), [LEFT]: { ...left, ph: left.ph.map(() => high!.watch - 0.1) } };
      return tableOf({ ...tank }, runs)!.rows[0]!.cost?.says;
    };
    expect(costAt(high!.watch + 0.01)).toBeUndefined();
    expect(costAt(high!.watch + 0.5)).toMatch(/^pH climbs to .* and stays there\.$/);
  }, TIME);

  it('a tank dangerously cold is warmed by the heater it has, and one that never had any is fitted with one', () => {
    const chilled = inRoom(labTankOf(tankOf({ ...HOME, initialTemperature: 16, heater: { enabled: false, wattage: 300 } }, ...fishOf(6, 'neon_tetra'))), 16);
    const never = leadFor(chilled);
    const stopped = leadFor(stop(setTo(chilled, 'heater', { enabled: true }), 'heater'));
    expect(stopped).toMatchObject({ reach: { hand: 'heater' }, title: expect.stringMatching(/^Start the heater/), result: expect.stringMatching(/^Left off/) });
    expect(never).toMatchObject({ reach: { hand: 'heater' }, title: expect.stringMatching(/^Fit a heater/) });
    expect(adviceFor(placeOfLead(never, chilled), chilled).answers[0]!.title).toBe(never.title);
  }, TIME);
});

describe('the table', () => {
  const FOUL = labTankOf(tankOf(HOME, ...fishOf(4, 'neon_tetra'), { type: 'doseAmmonia', ppm: 2 }));

  it('tries each act once, and only what the tank takes and is changed by', () => {
    for (const tank of [BUSY, FOUL, ...PRESETS.map(({ id }) => freshTank(id))]) {
      const reaches = candidatesFor(tank);
      expect(new Set(reaches.map(runName)).size).toBe(reaches.length);
      for (const reach of reaches) expect([reach.hand, reached(tank.state, reach) !== tank.state]).toEqual([reach.hand, true]);
    }
  });

  it('has bottled ammonia only where no animal lives, and no rinse for a filter that stands still', () => {
    const handsOn = (tank: LabTank): string[] => candidatesFor(tank).map(({ hand }) => hand);
    expect(handsOn(FOUL)).not.toContain('doseAmmonia');
    expect(handsOn(labTankOf(tankOf(HOME)))).toContain('doseAmmonia');
    expect(handsOn(crowd())).toContain('filterClean');
    expect(handsOn(STIFLED)).not.toContain('filterClean');
  });

  it('tries what the fish eat, a pinch, and what the keeper feeds', () => {
    const feedings = (keeper: Keeper): object[] => candidatesFor({ ...FOUL, keeper }).filter(({ hand }) => hand === 'feed').map(({ settings }) => settings);
    const feeding = (action: Feeding): Keeper => ({ schedule: [{ every: 1, action }] });
    for (const keeper of [{ schedule: [] }, feeding(PINCH), feeding(RATION)]) expect(feedings(keeper)).toEqual(expect.arrayContaining([RATION, PINCH]));
    expect(feedings({ schedule: [] })).toHaveLength(2);
    expect(feedings(feeding({ type: 'feed', pinches: 3 }))).toEqual([{ type: 'feed', pinches: 3 }, RATION, PINCH]);
  });

  it('never tries a tank without what something in it lives by', () => {
    const tank = labTankOf(tankOf({ ...HOME, light: { enabled: true }, autoFeeder: { enabled: true }, heater: { enabled: true }, substrate: { type: 'gravel' } }, ...fishOf(2, 'neon_tetra'), planting));
    const off = candidatesFor(tank).filter(({ settings }) => (settings as { enabled?: boolean }).enabled === false);
    expect(off.map(({ hand }) => hand)).toEqual(['heater']);
  });

  it('waits for every act, and is told as running, as trying and as lost', () => {
    const left = forecast(lifeOf(FOUL));
    expect(tableOf(FOUL, { [LEFT]: left })).toBeNull();
    expect(adviceOn('tan', FOUL, false, null).says).toMatch(/^Trying/);
    expect(adviceOn('tan', FOUL, true, null).says).toMatch(/^Pause/);
    expect(adviceOn('tan', FOUL, false, 'lost').says).toContain('did not run');
  });

  it('offers nothing that changes nothing', () => {
    const left = forecast(lifeOf(FOUL));
    const same = tableOf({ ...FOUL }, { [LEFT]: left, ...Object.fromEntries(candidatesFor(FOUL).map((reach) => [runName(reach), left])) })!;
    for (const place of placesOf(FOUL)) expect([place, adviceOn(place, FOUL, false, same).answers]).toEqual([place, []]);
  });

  it('has room in the section for what the plate leads with, however many devices would do more', () => {
    const tank = labTankOf(tankOf({ filter: { enabled: false }, heater: { enabled: false } }, ...fishOf(2, 'neon_tetra')));
    const { left } = tableFor(tank);
    const { watch, alert } = edgesOf(tank.state).oxygen!.low!;
    const breathing = (share: number): typeof left => ({ ...left, oxygen: left.oxygen.map(() => alert + (watch - alert) * share) });
    const shareOf = ({ hand }: Reach): number => (['filter', 'airPump', 'powerhead'].includes(hand) ? 1 : hand === 'waterChange' ? 0.8 : 0.1);
    const table = tableOf({ ...tank }, { [LEFT]: breathing(0.1), ...Object.fromEntries(candidatesFor(tank).map((reach) => [runName(reach), breathing(shareOf(reach))])) })!;
    const lead = leadOf(tank, table);
    expect(lead).toMatchObject({ reach: { hand: 'waterChange' }, gauge: 'oxygen' });
    const { answers } = adviceOn('o2', tank, false, table);
    expect(answers.map(({ title }) => title)).toEqual([expect.stringMatching(/^Fit /), expect.stringMatching(/^Fit /), lead.title]);
  }, TIME);

  it('offers against an alert what harms least where nothing gentler helps, everywhere alike and with its harm', () => {
    const state = tankOf(HOME, ...fishOf(4, 'neon_tetra'), { type: 'addColony', species: 'cherry_shrimp', count: 20 });
    const tank = labTankOf(state);
    const left = forecast(lifeOf(tank));
    const { alert } = edgesOf(state).nitrite!.high!;
    const falling = (by: number): typeof left => ({ ...left, nitrite: left.nitrite.map(() => 0), lives: Object.fromEntries(Object.entries(left.lives).map(([id, life]) => [id, life.species === 'cherry_shrimp' ? { ...life, condition: life.condition.map((_, hour) => 100 - (by * hour) / 48) } : life])) });
    const poisoned = { ...left, nitrite: left.nitrite.map(() => alert * 3) };
    const [mild, hard] = candidatesFor(tank).filter(({ hand }) => hand === 'waterChange');
    const runs = { ...Object.fromEntries(candidatesFor(tank).map((reach) => [runName(reach), poisoned])), [LEFT]: poisoned, [runName(mild!)]: falling(20), [runName(hard!)]: falling(40) };
    const table = tableOf(tank, runs)!;
    expect(table.rows.filter(({ harm }) => harm).map(({ isOffered }) => isOffered)).toEqual([true, false]);
    expect(adviceOn('no2', tank, false, table).answers).toEqual([expect.objectContaining({ reach: mild, cost: expect.stringMatching(/^The cherry shrimp drop to 80 condition/) as string })]);
    const watched = { ...poisoned, nitrite: left.nitrite.map(() => alert * 0.9) };
    const calm = tableOf({ ...tank }, { ...runs, ...Object.fromEntries(Object.entries(runs).filter(([, run]) => run === poisoned).map(([name]) => [name, watched])) })!;
    expect(adviceOn('no2', tank, false, calm)).toMatchObject({ answers: [], says: expect.stringMatching(/^What would help costs more than it brings\. Change \d+% of the water: the cherry shrimp drop/) as string });
  }, TIME);
});

describe('what the plate leads with', () => {
  const tank = labTankOf(tankOf({ ...HOME, heater: { enabled: true, targetTemperature: 25 }, airPump: { enabled: false } }, ...fishOf(4, 'neon_tetra')));
  const { left } = tableFor(tank);
  const { oxygen, temperature, ph } = edgesOf(tank.state);
  const isOff = ({ hand, settings }: Reach): boolean => hand === 'heater' && (settings as { enabled: boolean }).enabled === false;
  const tabled = (alone: typeof left, runOf: (reach: Reach) => Partial<typeof left>): Table =>
    tableOf({ ...tank }, { [LEFT]: alone, ...Object.fromEntries(candidatesFor(tank).map((reach) => [runName(reach), { ...alone, ...runOf(reach) }])) })!;
  const level = (value: number): number[] => left.oxygen.map(() => value);
  const steady = { ...left, ph: level((ph!.low!.watch + ph!.high!.watch) / 2) };

  const [breathed, chilled] = [{ oxygen: level(oxygen!.low!.watch * 1.1) }, { temperature: level(temperature!.low!.watch - 2) }];
  const { watch, alert } = oxygen!.low!;
  const dip = alert + (watch - alert) / 5;
  /** The tank short of oxygen, which a new air pump mends, and the heater off for the most part, at the cost of a chill. */
  const shortOf = (mg: number, alone = steady): Table =>
    tabled({ ...alone, oxygen: level(mg) }, (reach) => (reach.hand === 'airPump' ? breathed : isOff(reach) ? { oxygen: level(watch - 0.15 * (watch - mg)), ...chilled } : {}));

  it('fits nothing and costs nothing against a dip in oxygen, and points to where both are offered', () => {
    const table = shortOf(dip);
    expect(leadOf(tank, table)).toMatchObject({ reach: null, gauge: 'oxygen', title: 'No quick fix', result: 'See what would help' });
    const { answers } = adviceOn('o2', tank, false, table);
    expect(answers.map(({ title }) => title)).toEqual(expect.arrayContaining(['Fit an air pump', 'Switch the heater off']));
    expect(answers.find(({ title }) => title === 'Switch the heater off')!.cost).toMatch(/^Temperature drops to /);
  }, TIME);

  it('is an air pump to be fitted against a shortage that is dangerous, now or within two days', () => {
    expect(leadOf(tank, shortOf(alert * 0.8))).toMatchObject({ reach: { hand: 'airPump' }, gauge: 'oxygen', title: 'Fit an air pump' });
    const falling = tabled({ ...steady, oxygen: left.oxygen.map((_, hour) => (hour < DAY ? watch * 1.1 : alert * 0.8)) }, ({ hand }) => (hand === 'airPump' ? breathed : {}));
    expect(leadOf(tank, falling).title).toBe('Fit an air pump');
  }, TIME);

  it('is, of what helps as well, an air pump that costs nothing before the heater off that chills the tank, and the section lists them so', () => {
    const table = tabled({ ...steady, oxygen: level(alert * 0.8) }, (reach) => (reach.hand === 'airPump' ? breathed : isOff(reach) ? { ...breathed, ...chilled } : {}));
    const lead = leadOf(tank, table);
    expect([lead.title, lead.cost]).toEqual(['Fit an air pump', undefined]);
    const { answers } = adviceOn('o2', tank, false, table);
    expect(answers.map(({ title }) => title)).toEqual(['Fit an air pump', 'Switch the heater off']);
    expect(answers.map(({ cost }) => cost)).toEqual([undefined, expect.stringMatching(/^Temperature drops to /)]);
  }, TIME);

  it('is, of what helps as well for nothing, what the tank has before what it would be fitted with', () => {
    const table = tabled({ ...steady, oxygen: level(alert * 0.8) }, ({ hand }) => (hand === 'airPump' || hand === 'waterChange' ? breathed : {}));
    expect(adviceOn('o2', tank, false, table).answers.map(({ reach }) => reach.hand)).toEqual(['waterChange', 'airPump']);
  }, TIME);

  it('is what costs against danger where nothing else helps, and the cost is told', () => {
    const table = tabled({ ...steady, oxygen: level(alert * 0.8) }, (reach) => (isOff(reach) ? { ...breathed, ...chilled } : {}));
    const costly = { title: 'Switch the heater off', cost: expect.stringMatching(/^Temperature drops to /) as string };
    expect(leadOf(tank, table)).toMatchObject(costly);
    expect(adviceOn('o2', tank, false, table).answers).toEqual([expect.objectContaining(costly)]);
  }, TIME);

  it('is an air pump to be fitted against a dip that somebody dies in', () => {
    const [id, life] = Object.entries(left.lives)[0]!;
    const dying = { ...steady, lives: { ...left.lives, [id]: { ...life, condition: life.condition.map((value, hour) => (hour > DAY ? null : value)) } } };
    expect(leadOf(tank, { ...shortOf(dip, dying), concerns: shortOf(dip).concerns })).toMatchObject({ gauge: 'oxygen', title: 'Fit an air pump' });
  }, TIME);

  it('takes the next that costs nothing and fits nothing where the best does either', () => {
    const table = tabled({ ...steady, oxygen: level(dip) }, (reach) => (reach.hand === 'airPump' ? breathed : isOff(reach) ? { ...breathed, ...chilled } : reach.hand === 'waterChange' ? { oxygen: level(watch) } : {}));
    const lead = leadOf(tank, table);
    expect([lead.reach?.hand, lead.cost]).toEqual(['waterChange', undefined]);
  }, TIME);

  it('fits nothing and costs nothing against a pH a little high', () => {
    const { high } = ph!;
    const eased = { ph: level(high!.watch - 0.1) };
    const table = tabled({ ...steady, ph: level((high!.watch + high!.alert) / 2) }, ({ hand }) => (hand === 'co2Generator' ? eased : hand === 'waterChange' ? { ...eased, ...chilled } : {}));
    expect(leadOf(tank, table)).toMatchObject({ reach: null, gauge: 'ph', title: 'No quick fix' });
    expect(adviceOn('ph', tank, false, table).answers.map(({ reach, cost }) => [reach.hand, cost !== undefined])).toEqual([['co2Generator', false], ['waterChange', true]]);
  }, TIME);
});

describe('the dead', () => {
  const { food: body } = tankOf({}, { type: 'feed', amount: 1 }).resources;
  const state = holding(tankOf(HOME, ...fishOf(6, 'neon_tetra')), { carrion: body });
  const tank = labTankOf(state);
  const { left } = tableFor(tank);
  const { ph } = edgesOf(state);
  const [neutral, sour] = [(ph!.low!.watch + ph!.high!.watch) / 2, ph!.high!.alert + 0.3].map((value) => left.ph.map(() => value)) as [number[], number[]];
  const steady = { ...left, ph: neutral };
  const losing = (points: number): typeof left => ({ ...steady, lives: Object.fromEntries(Object.entries(left.lives).map(([id, life]) => [id, { ...life, condition: life.condition.map((_, hour) => 100 - (points * hour) / 48) }])) });
  const tabled = (alone: typeof left, runOf: (reach: Reach) => typeof left): Table => tableOf({ ...tank }, { [LEFT]: alone, ...Object.fromEntries(candidatesFor(tank).map((reach) => [runName(reach), runOf(reach)])) })!;
  const isRemoval = ({ hand }: Reach): boolean => hand === 'removeBodies';

  it('are to be taken out first though the pH climbs into danger for it, and that is told', () => {
    const table = tabled(steady, (reach) => (isRemoval(reach) ? { ...steady, ph: sour } : steady));
    const cost = expect.stringMatching(/^pH climbs to .* and stays there\.$/) as string;
    expect(leadOf(tank, table)).toMatchObject({ reach: { hand: 'removeBodies' }, gauge: 'bodies', result: expect.stringMatching(/ to 0\.00 g, now$/), cost });
    expect(adviceOn('bodies', tank, false, table).answers).toEqual([expect.objectContaining({ reach: expect.objectContaining({ hand: 'removeBodies' }), cost })]);
  }, TIME);

  it('come before the fish that are dying, and are taken out though some fare worse for it', () => {
    const table = tabled(losing(90), (reach) => (isRemoval(reach) ? losing(98) : reach.hand === 'airPump' ? steady : losing(90)));
    expect(table.concerns.find(({ species }) => species === 'neon_tetra')).toMatchObject({ severity: 'alert' });
    expect(leadOf(tank, table)).toMatchObject({ reach: { hand: 'removeBodies' }, cost: expect.stringMatching(/^The neon tetras drop to 2 condition/) });
    expect(adviceOn('neon_tetra', tank, false, table).answers[0]!.reach.hand).toBe('airPump');
  }, TIME);

  it('are to be taken out from the engine’s own alert on, however soon they would be rotted away', () => {
    const scrap = labTankOf(holding(state, { carrion: { ...body, grams: BODY_LINE * 1.1 } }));
    const gone = { ...steady, bodies: left.bodies.map((_, hour) => (hour < DAY ? BODY_LINE * 1.1 : 0)) };
    const table = tableOf(scrap, { [LEFT]: gone, ...Object.fromEntries(candidatesFor(scrap).map((reach) => [runName(reach), gone])) })!;
    expect(leadOf(scrap, table)).toMatchObject({ reach: { hand: 'removeBodies' }, gauge: 'bodies' });
  }, TIME);
});

describe('a device', () => {
  const none = labTankOf(tankOf({ filter: { enabled: false }, heater: { enabled: false }, light: { enabled: false } }));
  const FITS = { filter: 'a filter', heater: 'a heater', light: 'a lamp', airPump: 'an air pump', co2Generator: 'a CO₂ system', autoDoser: 'a doser', autoFeeder: 'a feeder', ato: 'an automatic top-off', powerhead: 'a powerhead' };

  it.each(Object.entries(FITS))('%s is fitted where the tank never had one, and started where it was stopped', (id, one) => {
    const device = id as keyof typeof FITS;
    const start: Reach = { hand: device, settings: HANDS[device].start(none.state, none.keeper) as object };
    const stopped = stop(setTo(none, device, { enabled: true }), device);
    expect(titleOf(start, none)).toBe(`Fit ${one}`);
    expect(titleOf(start, stopped)).toMatch(/^Start the /);
    const { heading, button } = HANDS[device];
    expect([true, false].map((isNew) => [heading!(start.settings, none.state, isNew), button(start.settings, none.state, isNew)])).toEqual([
      [`Fit ${one}`, 'Fit it'],
      [expect.stringMatching(/^Start the /), 'Start it'],
    ]);
  });

  it('lid is fitted to an open tank, and set on one that has it', () => {
    const [mesh, full] = ['mesh', 'full'].map((type) => ({ hand: 'lid' as const, settings: { type } })) as [Reach, Reach];
    expect(titleOf(mesh, none)).toBe('Fit a mesh lid');
    expect(titleOf(full, handled(none, mesh))).toBe('Set the lid to glass');
  });
});

describe('what to do about a place', () => {
  const SOFT = labTankOf(tankOf({ ...HOME, tankCapacity: 20, tapKh: 0.6, tapGh: 1 }, ...fishOf(1, 'neon_tetra')));

  it('is limestone for soft water, and not the wood that softens it', () => {
    for (const reading of ['kh', 'gh'] as const) {
      const { heading, answers } = adviceFor(reading, SOFT);
      expect(heading).toBe('What to do');
      expect(answers.map(({ reach }) => reach)).toEqual([{ hand: 'placeHardscape', settings: { piece: 'calcite_rock' } }]);
    }
  }, TIME);

  it('is no current that wears down who lives here', () => {
    const still = tankOf({ ...HOME, tankCapacity: 40, filter: { enabled: false } }, ...fishOf(1, 'betta'));
    const tank = labTankOf(holding(still, { oxygen: 3 }));
    expect(tableFor(tank).rows.find(({ reach }) => reach.hand === 'powerhead')!.harm).not.toBeNull();
    for (const place of placesOf(tank)) expect([place, handsIn(place, tank)]).toEqual([place, expect.not.arrayContaining(['powerhead'])]);
  }, TIME);

  it('is nothing that leaves fewer bacteria', () => {
    const tank = opened(tanksWith(FILTERED, 1)[0]!);
    const { left, rows } = tableFor(tank);
    for (const place of ['aob', 'nob', 'media_aob', 'media_nob', 'nitrosomonas', 'comammox'] as const) {
      const gauge = gaugeOf(place);
      expect(BACTERIA).toContain(gauge);
      for (const { title } of adviceFor(place, tank).answers) expect([place, title, rows.find((row) => row.title === title)!.done[gauge].at(-1)! > left[gauge].at(-1)!]).toEqual([place, title, true]);
    }
  }, TIME);

  it('is said to be in its band only where it has one, and what moves it is one of the acts listed for it', () => {
    const calm = labTankOf(tankOf(HOME, ...fishOf(2, 'neon_tetra')));
    expect(adviceFor('no3', calm).says).toContain('It is in its band');
    expect(adviceFor('aob', calm).says ?? '').not.toContain('band');
    for (const place of ['no3', 'k', 'light', 'food'] as const) {
      const listed = WORDS[place].acts.map((act) => (typeof act === 'string' ? act : act.hand));
      for (const hand of handsIn(place, calm)) expect(listed).toContain(hand);
    }
  }, TIME);

  it('is told of the condition of a colony as of its species, and not by a weaker one beside it', () => {
    const state = tankOf(HOME, { type: 'addColony', species: 'cherry_shrimp', count: 20 }, { type: 'addColony', species: 'nerite', count: 6 });
    const tank = labTankOf({ ...state, colonies: state.colonies.map((colony) => ({ ...colony, condition: colony.species === 'nerite' ? 20 : 50 })) });
    for (const { species } of tank.state.colonies) expect(adviceFor(`${species}_condition`, tank)).toEqual(adviceFor(species, tank));
  }, TIME);

  it('blames age for nothing but age, and has nothing to do for one that nothing harms', () => {
    const { state } = labTankOf(tankOf(HOME, ...fishOf(1, 'betta')));
    const run = forecast(lifeOf(labTankOf(state)));
    const steady = (hours: readonly (number | null)[]): (number | null)[] => hours.map(() => hours[0]!);
    const left = { ...run, lives: Object.fromEntries(Object.entries(run.lives).map(([id, life]) => [id, { ...life, condition: steady(life.condition), reserve: steady(life.reserve) }])) };
    const costing = (costs: Record<string, number>): string => {
      const tank = labTankOf(state, { day: livedDay(state, () => ({ costs, earned: 0.1 })) });
      return adviceOn('betta', tank, false, tableOf(tank, { [LEFT]: left, ...Object.fromEntries(candidatesFor(tank).map((reach) => [runName(reach), left])) })).says!;
    };
    expect(costing({ age: 0.1 })).toContain('Only its age');
    expect(costing({ shell: 0.1 })).not.toContain('age');
    expect(costing({})).toContain('No harm here');
  });
});
