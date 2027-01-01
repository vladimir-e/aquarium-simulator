import { env } from 'node:process';
import { expect } from 'vitest';
import { BODY_LINE, applyAction, totalFishMass, type SimulationState } from '../index.js';
import { PRESETS } from '../presets/index.js';
import { edgesOf, severityOf } from './bands/bands.js';
import { GAUGES, reserveIn, type GaugeId } from './bands/gauges.js';
import { isAnimal } from './draw/catalogue.js';
import { DAY } from './figures.js';
import { freshTank } from './grow/fresh.js';
import { isRunning } from './hands/devices.js';
import { isFitting } from './hands/record.js';
import { calmLead, leadAtOnce, leadOf, type Lead } from './lenses/lead.js';
import { standingOf } from './lenses/standing.js';
import { handled } from './tank/tank.js';
import type { DeviceId, LabTank, Reach } from './terms.js';
import { ahead, livedOn, setTo, tableFor } from './testing.js';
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

export function conditionsById({ fish, colonies, plants }: SimulationState): Map<string, number> {
  return new Map([...fish.map(({ id, health }) => [id, health] as const), ...[...colonies.map((one) => ({ ...one, id: one.species })), ...plants].map(({ id, condition }) => [id, condition] as const)]);
}

/** Those an act leaves clearly lower, or dead, that would have stood without it: whom it or the keeper took out aside. */
export function harmedBy(tank: LabTank, reach: Reach): string[] {
  const { ends, takenOut } = ahead(tank, reach);
  const [stood, after, now] = [ahead(tank).ends, ends, handled(tank, reach).state].map(conditionsById) as [Map<string, number>, Map<string, number>, Map<string, number>];
  return [...stood].filter(([id, was]) => now.has(id) && !takenOut.has(id) && (after.get(id) ?? -Infinity) < was - WORSE).map(([id]) => id);
}

const reserves = ({ fish, colonies }: SimulationState, species: string): number => Math.min(...[...fish, ...colonies].filter((one) => one.species === species).map(reserveIn));

/** Whether what a lead is for is at its alert line at any hour of the two days a tank is left alone, or somebody dies in them. */
function isInDanger(tank: LabTank, { gauge, species }: Lead): boolean {
  const { ends, takenOut } = ahead(tank);
  const alive = conditionsById(ends);
  return (
    tableFor(tank).concerns.some((concern) => concern.gauge === gauge && concern.species === species && concern.severity === 'alert') ||
    [...conditionsById(tank.state).keys()].some((id) => !alive.has(id) && !takenOut.has(id)) ||
    ends.logs.some(({ event, tick }) => event === 'plant-died' && tick > tank.state.tick)
  );
}

/** Whether the engine would have a keeper take bodies out. */
export const liesDead = ({ state }: LabTank): boolean => state.resources.carrion.grams > BODY_LINE;

/** What a tank is led to once the dead, who come before anything, are out of it. */
export function leadPastTheDead(tank: LabTank): Lead {
  const lead = leadFor(tank);
  return lead.reach?.hand === 'removeBodies' ? leadFor(handled(tank, lead.reach)) : lead;
}

/** Everything the one rule promises of a tank, held against the tank the engine leaves after each act the lab offers on it. */
export function holdsOn(tank: LabTank): { offered: number } {
  const lead = leadFor(tank);
  if (standingOf(tank).isEmpty) {
    expect([null, 'removeBodies', 'filter', 'doseAmmonia', 'topOff']).toContain(lead.reach?.hand ?? null);
    return { offered: 0 };
  }
  const left = ahead(tank).ends;
  if (liesDead(tank)) expect([lead.reach?.hand, handsIn('bodies', tank)]).toEqual(['removeBodies', ['removeBodies']]);
  if (lead.gauge) {
    const spares = (reach: Reach, cost?: string): boolean => !isFitting(tank, reach) && cost === undefined;
    if (lead.reach && !isInDanger(tank, lead)) expect([lead.title, lead.cost, spares(lead.reach, lead.cost)]).toEqual([lead.title, undefined, true]);
    if (!lead.reach) {
      const { answers } = adviceFor(placeOfLead(lead, tank), tank);
      expect([lead.gauge, isInDanger(tank, lead), answers.length > 0]).toEqual([lead.gauge, false, true]);
      expect(answers.filter(({ reach, cost }) => spares(reach, cost))).toEqual([]);
    }
  }
  const advice = new Map(placesOf(tank).map((place) => [place, adviceFor(place, tank)]));
  const answers = [...advice.values()].flatMap((each) => each.answers);
  const offered = new Map([...answers, ...(lead.reach ? [{ ...lead, reach: lead.reach }] : [])].map((each) => [JSON.stringify(each.reach), each]));

  if (lead.reach) expect(advice.get(placeOfLead(lead, tank))!.answers).toContainEqual(expect.objectContaining({ reach: lead.reach, ...(lead.cost && { cost: expect.stringContaining(lead.cost) as string }) }));
  const refused = [...advice.values()].flatMap((each) => refusedIn(each) ?? []);
  expect(refused.filter((title) => [...offered.values()].some((each) => each.title === title))).toEqual([]);

  for (const { reach, title, cost } of offered.values()) {
    const done = ahead(tank, reach).ends;
    const harmed = harmedBy(tank, reach);
    if (harmed.length > 0) expect([title, cost]).toEqual([title, expect.stringMatching(/die of it|condition, not/)]);
    const endsIn = (gauge: GaugeId, state: SimulationState, of: SimulationState): string | null => severityOf(gauge, GAUGES[gauge].read(state), edgesOf(of));
    for (const gauge of ['freeAmmonia', 'nitrite', 'co2', 'temperature'] as const) {
      const isWorse = endsIn(gauge, done, handled(tank, reach).state) === 'alert' && endsIn(gauge, left, tank.state) === 'safe';
      if (isWorse) expect([title, gauge, cost]).toEqual([title, gauge, expect.any(String)]);
    }
  }

  const [feed] = tableFor(tank).rows.filter(({ reach }) => reach.hand === 'feed');
  const fed = feed && ahead(tank, feed.reach).ends;
  for (const species of new Set([...tank.state.fish, ...tank.state.colonies].map((one) => one.species))) {
    const isStarving = severityOf('fishFed', reserves(tank.state, species), edgesOf(tank.state)) === 'alert';
    const isAliveBoth = left.fish.some((one) => one.species === species) || left.colonies.some((one) => one.species === species);
    if (!isStarving || !fed || !isAliveBoth || !isAnimal(species) || reserves(fed, species) < reserves(left, species) + 2 || harmedBy(tank, feed.reach).length > 0) continue;
    expect([species, advice.get(species)!.answers.map(({ reach }) => reach.hand)]).toEqual([species, expect.arrayContaining([expect.stringMatching(/^(feed|autoFeeder)$/)])]);
  }
  return { offered: offered.size };
}

/** Whether a device's standing still costs somebody here what starting it saves, and what the plate leads with leaves them clearly worse off than that. */
export function isNeeded(tank: LabTank, device: DeviceId): boolean {
  const start = tableFor(tank).rows.find(({ reach, starts }) => reach.hand === device && starts === 'again');
  if (!start) return false;
  const { reach } = leadPastTheDead(tank);
  const [now, left, done, led] = [tank.state, ahead(tank).ends, ahead(tank, start.reach).ends, ahead(tank, reach ?? undefined).ends].map(conditionsById) as [Map<string, number>, Map<string, number>, Map<string, number>, Map<string, number>];
  const isSaved = (id: string, was: number): boolean => (done.get(id) ?? 0) > was - WORSE && (reach?.hand === device || (led.get(id) ?? 0) < done.get(id)! - WORSE);
  return [...now].some(([id, was]) => (left.get(id) ?? 0) < was - 2 * WORSE && isSaved(id, was));
}

const isFull = env.SWEEP === 'all';
const peopleIn = ({ fish, plants }: SimulationState): number => fish.length + plants.length;
const loadOf = ({ fish, tank }: SimulationState): number => totalFishMass(fish) / tank.capacity;

const GROWN = PRESETS.map(({ id }) => ({ id: id as string, tank: freshTank(id) })).filter(({ tank }) => !standingOf(tank).isEmpty);
const [DENSEST] = [...GROWN].sort((a, b) => loadOf(b.tank.state) - loadOf(a.tank.state)) as [(typeof GROWN)[0]];

export type Held = (state: SimulationState) => boolean;
export const crowded: Held = (state) => loadOf(state) >= loadOf(DENSEST.tank.state);

/** The smallest grown tank of fish, stocked with the largest kind of the most crowded of them all until it is as crowded, and lived in for two days. */
function crowd(): LabTank {
  const [least] = GROWN.map(({ tank }) => tank).filter(({ state }) => state.fish.length > 0).sort((a, b) => a.state.tank.capacity - b.state.tank.capacity);
  const { species } = DENSEST.tank.state.fish.reduce((a, b) => (totalFishMass([b]) > totalFishMass([a]) ? b : a));
  let tank = least!;
  while (!crowded(tank.state)) tank = handled(tank, { hand: 'addFish', settings: { species, count: 1, sex: null, size: 60 } });
  return livedOn(tank, 2 * DAY);
}

/** The smallest grown tank planted under CO₂, with a school put in it. */
function scape(): LabTank {
  const [least] = GROWN.map(({ tank }) => tank).filter(({ state }) => state.plants.length > 0 && state.equipment.co2Generator.enabled).sort((a, b) => peopleIn(a.state) - peopleIn(b.state));
  return handled(least!, { hand: 'addFish', settings: { species: 'neon_tetra', count: 6, sex: null, size: 60 } });
}

/** Small tanks in the states that only the largest presets are in, which stand in for them where the sweep is not run whole. */
const BUILT = [{ id: 'a small crowd', tank: crowd() }, { id: 'a small scape with fish', tank: scape() }];
const LARGE = 40;

const smallFirst = [...GROWN, ...BUILT].sort((a, b) => peopleIn(a.tank.state) - peopleIn(b.tank.state));
/** Every tank to open: each preset, but for the largest where the sweep is not run whole. */
export const OPENING = [...PRESETS.map(({ id }) => ({ id: id as string, tank: freshTank(id) })).filter(({ tank }) => isFull || peopleIn(tank.state) <= LARGE), ...BUILT];

const running = (device: DeviceId): Held => (state) => isRunning(state, device);
export const [FILTERED, HEATED, LIT] = [running('filter'), running('heater'), running('light')];
export const both = (...held: Held[]): Held => (state) => held.every((each) => each(state));
export const animals: Held = ({ fish, colonies }) => fish.length + colonies.length > 0;
export const planted: Held = ({ plants }) => plants.length > 0;

/** The smallest tanks that hold what a state is about, as many as are asked for, or all of them where the whole sweep is run. */
export const tanksWith = (holds: Held, count: number): string[] => smallFirst.filter(({ tank }) => holds(tank.state)).slice(0, isFull ? undefined : count).map(({ id }) => id);
export const opened = (id: string): LabTank => smallFirst.find((each) => each.id === id)!.tank;

export const inRoom = (tank: LabTank, roomTemperature: number): LabTank => ({ ...tank, state: applyAction(tank.state, { type: 'setRoom', settings: { roomTemperature } }).state });
export const stop = (tank: LabTank, device: DeviceId): LabTank => setTo(tank, device, { enabled: false });
export const unfed = (tank: LabTank, days: number): LabTank => livedOn({ ...tank, taken: ['feed'] }, days * DAY);
export const gassed = (tank: LabTank): LabTank => livedOn(setTo(tank, 'co2Generator', { enabled: true, bubbleRate: 4, schedule: { startHour: 0, duration: DAY } }), DAY / 2);
/** A tank with the reserve of some of its fish drawn down to so many %. */
export const drained = (tank: LabTank, percent: number, isOne: (id: string, at: number) => boolean): LabTank => ({
  ...tank,
  state: { ...tank.state, fish: tank.state.fish.map((fish, i) => (isOne(fish.id, i) ? { ...fish, budget: { ...fish.budget, reserve: (fish.budget.reserve * percent) / reserveIn(fish) } } : fish)) },
});
