import { env } from 'node:process';
import { expect } from 'vitest';
import type { SimulationState } from '../index.js';
import { PRESETS } from '../presets/index.js';
import { edgesOf, severityOf } from './bands/bands.js';
import { GAUGES, reserveIn, type GaugeId } from './bands/gauges.js';
import { isAnimal } from './draw/catalogue.js';
import { DAY } from './figures.js';
import { freshTank } from './grow/fresh.js';
import { HOURS_AHEAD } from './hands/forecast.js';
import { lifeOf, live } from './hands/keeping.js';
import { isFitting } from './hands/record.js';
import { calmLead, leadAtOnce, leadOf, type Lead } from './lenses/lead.js';
import { standingOf } from './lenses/standing.js';
import { handled } from './tank/tank.js';
import type { DeviceId, LabTank, Reach } from './terms.js';
import { livedOn, setTo, tableFor } from './testing.js';
import { placeOfLead as placeFor, stretchesOf, type Place } from './page/places.js';
import { adviceOn, type Advice } from './page/remedies.js';

/** Points of condition a test calls clearly worse, written here and not read off the rule. */
const WORSE = 5;

export const leadFor = (tank: LabTank): Lead => leadAtOnce(tank) ?? (standingOf(tank).isEmpty ? calmLead(tank) : leadOf(tank, tableFor(tank)));
export const adviceFor = (place: Place, tank: LabTank): Advice => adviceOn(place, tank, false, tableFor(tank));
export const handsIn = (place: Place, tank: LabTank): string[] => adviceFor(place, tank).answers.map(({ reach }) => reach.hand);
export const placeOfLead = (lead: Lead, tank: LabTank): Place => placeFor(lead, lead.gauge!, tank);
export const placesOf = (tank: LabTank): Place[] => stretchesOf(tank).flatMap(({ places }) => places);

const refusedIn = ({ says }: Advice): string | null => /costs more than it brings\. (.*?): /.exec(says ?? '')?.[1] ?? null;

/** Two days lived straight through the engine, apart from any table. */
const twoDaysOn = (tank: LabTank): SimulationState => live(lifeOf(tank), { untilTick: tank.state.tick + HOURS_AHEAD }).state;

export function conditionsById({ fish, colonies, plants }: SimulationState): Map<string, number> {
  return new Map([...fish.map(({ id, health }) => [id, health] as const), ...[...colonies.map((one) => ({ ...one, id: one.species })), ...plants].map(({ id, condition }) => [id, condition] as const)]);
}

/** Those an act leaves clearly lower, or dead, that would have stood without it, whom it took out aside. A plant gone at full health was pulled by the keeper. */
export function harmedBy(tank: LabTank, reach: Reach, left = twoDaysOn(tank), done = twoDaysOn(handled(tank, reach))): string[] {
  const [stood, after, now] = [left, done, handled(tank, reach).state].map(conditionsById) as [Map<string, number>, Map<string, number>, Map<string, number>];
  const died = done.logs.filter(({ event, tick }) => event === 'plant-died' && tick > tank.state.tick).length > 0;
  const isPlant = (id: string): boolean => tank.state.plants.some((plant) => plant.id === id);
  return [...stood].filter(([id, was]) => now.has(id) && (after.has(id) ? after.get(id)! < was - WORSE : !isPlant(id) || died)).map(([id]) => id);
}

const reserves = ({ fish, colonies }: SimulationState, species: string): number => Math.min(...[...fish, ...colonies].filter((one) => one.species === species).map(reserveIn));

/** Whether what a lead is for is at its alert line at any hour of the two days a tank is left alone, or somebody dies in them. */
const isInDanger = (tank: LabTank, { gauge, species }: Lead, left: SimulationState): boolean =>
  tableFor(tank).concerns.some((concern) => concern.gauge === gauge && concern.species === species && concern.severity === 'alert') ||
  [...tank.state.fish.map(({ id }) => id), ...tank.state.colonies.map((one) => one.species)].some((id) => !conditionsById(left).has(id)) ||
  left.logs.some(({ event, tick }) => event === 'plant-died' && tick > tank.state.tick);

/** Everything the one rule promises of a tank, held against the engine run again for each act the lab offers on it. */
export function holdsOn(tank: LabTank): { offered: number } {
  const lead = leadFor(tank);
  if (standingOf(tank).isEmpty) {
    expect([null, 'removeBodies', 'filter', 'doseAmmonia', 'topOff']).toContain(lead.reach?.hand ?? null);
    return { offered: 0 };
  }
  const left = twoDaysOn(tank);
  if (lead.gauge) {
    const spares = (reach: Reach, cost?: string): boolean => !isFitting(tank, reach) && cost === undefined;
    if (lead.reach && !isInDanger(tank, lead, left)) expect([lead.title, lead.cost, spares(lead.reach, lead.cost)]).toEqual([lead.title, undefined, true]);
    if (!lead.reach) {
      const { answers } = adviceFor(placeOfLead(lead, tank), tank);
      expect([lead.gauge, isInDanger(tank, lead, left), answers.length > 0]).toEqual([lead.gauge, false, true]);
      expect(answers.filter(({ reach, cost }) => spares(reach, cost))).toEqual([]);
    }
  }
  const advice = new Map(placesOf(tank).map((place) => [place, adviceFor(place, tank)]));
  const answers = [...advice.values()].flatMap((each) => each.answers);
  const offered = new Map([...answers, ...(lead.reach ? [{ ...lead, reach: lead.reach }] : [])].map((each) => [JSON.stringify(each.reach), each]));

  if (lead.reach) expect(advice.get(placeOfLead(lead, tank))!.answers).toContainEqual(expect.objectContaining({ reach: lead.reach, ...(lead.cost && { cost: lead.cost }) }));
  const refused = [...advice.values()].flatMap((each) => refusedIn(each) ?? []);
  expect(refused.filter((title) => [...offered.values()].some((each) => each.title === title))).toEqual([]);

  for (const { reach, title, cost } of offered.values()) {
    const done = twoDaysOn(handled(tank, reach));
    const harmed = harmedBy(tank, reach, left, done);
    if (harmed.length > 0) expect([title, cost]).toEqual([title, expect.stringMatching(/die of it|condition, not/)]);
    const endsIn = (gauge: GaugeId, state: SimulationState, of: SimulationState): string | null => severityOf(gauge, GAUGES[gauge].read(state), edgesOf(of));
    for (const gauge of ['freeAmmonia', 'nitrite', 'co2', 'temperature'] as const) {
      const isWorse = endsIn(gauge, done, handled(tank, reach).state) === 'alert' && endsIn(gauge, left, tank.state) === 'safe';
      if (isWorse) expect([title, gauge, cost]).toEqual([title, gauge, expect.any(String)]);
    }
  }

  const [feed] = tableFor(tank).rows.filter(({ reach }) => reach.hand === 'feed');
  const fed = feed && twoDaysOn(handled(tank, feed.reach));
  for (const species of new Set([...tank.state.fish, ...tank.state.colonies].map((one) => one.species))) {
    const isStarving = severityOf('fishFed', reserves(tank.state, species), edgesOf(tank.state)) === 'alert';
    const isAliveBoth = left.fish.some((one) => one.species === species) || left.colonies.some((one) => one.species === species);
    if (!isStarving || !fed || !isAliveBoth || !isAnimal(species) || reserves(fed, species) < reserves(left, species) + 2 || harmedBy(tank, feed.reach, left, fed).length > 0) continue;
    expect([species, advice.get(species)!.answers.map(({ reach }) => reach.hand)]).toEqual([species, expect.arrayContaining([expect.stringMatching(/^(feed|autoFeeder)$/)])]);
  }
  return { offered: offered.size };
}

/** What a device's standing still costs those here, and what starting it saves. */
export function isNeeded(tank: LabTank, device: DeviceId): boolean {
  const start = tableFor(tank).rows.find(({ reach, starts }) => reach.hand === device && starts === 'again');
  if (!start) return false;
  const [now, left, done] = [conditionsById(tank.state), conditionsById(twoDaysOn(tank)), conditionsById(twoDaysOn(handled(tank, start.reach)))];
  return [...now].some(([id, was]) => (left.get(id) ?? 0) < was - 2 * WORSE && (done.get(id) ?? 0) > was - WORSE);
}

const isFull = env.SWEEP === 'all';
const { length: ALL } = PRESETS;
const peopleIn = ({ fish, plants }: SimulationState): number => fish.length + plants.length;
const smallFirst = PRESETS.map(({ id }) => ({ id, tank: freshTank(id) })).filter(({ tank }) => !standingOf(tank).isEmpty).sort((a, b) => peopleIn(a.tank.state) - peopleIn(b.tank.state));
const loadOf = ({ fish, tank }: SimulationState): number => fish.length / tank.capacity;

export type Held = (state: SimulationState) => boolean;
const running = (device: DeviceId): Held => ({ equipment }) => (equipment[device] as { enabled?: boolean }).enabled === true;
export const [FILTERED, HEATED, LIT] = [running('filter'), running('heater'), running('light')];
export const both = (...held: Held[]): Held => (state) => held.every((each) => each(state));
export const animals: Held = ({ fish, colonies }) => fish.length + colonies.length > 0;
export const planted: Held = ({ plants }) => plants.length > 0;
export const crowded: Held = (state) => loadOf(state) === Math.max(...smallFirst.map(({ tank }) => loadOf(tank.state)));

/** The smallest tanks that hold what a state is about, as many as are asked for, or all of them where the whole sweep is run. */
export const tanksWith = (holds: Held, count: number): string[] => smallFirst.filter(({ tank }) => holds(tank.state)).slice(0, isFull ? ALL : count).map(({ id }) => id);
export const opened = (id: string): LabTank => smallFirst.find((each) => each.id === id)!.tank;

export const inRoom = (tank: LabTank, roomTemperature: number): LabTank => ({ ...tank, state: { ...tank.state, environment: { ...tank.state.environment, roomTemperature } } });
export const stop = (tank: LabTank, device: DeviceId): LabTank => setTo(tank, device, { enabled: false });
export const unfed = (tank: LabTank, days: number): LabTank => livedOn({ ...tank, taken: ['feed'] }, days * DAY);
export const gassed = (tank: LabTank): LabTank => livedOn(setTo(tank, 'co2Generator', { enabled: true, bubbleRate: 4, schedule: { startHour: 0, duration: DAY } }), DAY / 2);
/** A tank with the reserve of some of its fish drawn down to so many %. */
export const drained = (tank: LabTank, percent: number, isOne: (id: string, at: number) => boolean): LabTank => ({
  ...tank,
  state: { ...tank.state, fish: tank.state.fish.map((fish, i) => (isOne(fish.id, i) ? { ...fish, budget: { ...fish.budget, reserve: (fish.budget.reserve * percent) / reserveIn(fish) } } : fish)) },
});
