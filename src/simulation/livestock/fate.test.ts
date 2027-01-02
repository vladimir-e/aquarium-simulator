import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { createSimulation } from '../create-simulation.js';
import { addOrganics, NO_ORGANICS, portion, scaleOrganics, type Organics } from '../base/organics.js';
import { getGhMass } from '../base/concentration.js';
import { emptyOf } from '../tank/resources/index.js';
import type { DeathCause } from '../tank/deaths.js';
import type { Clutch, Fish } from '../tank/state.js';
import { clutchOrganics } from './clutch.js';
import { gutCapacity } from './digestion.js';
import { FISH_COMPOSITION, fishLength, fishOrganics, fishSize } from './fish-body.js';
import type { FishHour } from './metabolism.js';
import { clearance, clearances, huntedRate, hunterOf, openShare, preyVulnerability } from './predation.js';
import type { VitalityResult } from '../organism/vitality.js';
import { fishRecord, liveHour, REFERENCE } from '../tests/fish.js';
import { openedOn } from '../tests/open.js';
import { ofFood, organicsCloseTo } from '../tests/organics.js';
import { withPh, type ResourceOverrides } from '../tests/resources.js';
import { close, open } from './index.js';

/** A fish's hour of budget on a full reserve and an empty gut. */
const hourOf = (fish: Fish): FishHour => liveHour(fish, REFERENCE, 0);

const ageless = (fish: Fish): Fish => ({ ...fish, budget: { ...fish.budget, hazard: 0 } });

const stressorAmount = ({ breakdown }: VitalityResult, key: string): number => breakdown.stressors.find((s) => s.key === key)?.amount ?? 0;
const totalStress = ({ breakdown }: VitalityResult): number => breakdown.stressors.reduce((sum, s) => sum + s.amount, 0);

/** Eggs she carries, as they stand when her hour closes. */
const brood = (motherId: string, eggs: number): Clutch => ({ id: `of-${motherId}`, species: 'neon_tetra', eggs, development: 0.5, motherId });

interface Outcome {
  survivingFish: Fish[];
  diedOf: DeathCause[];
  /** What lies of the dead. */
  remains: Organics;
  vitalities: VitalityResult[];
  hunted: number[];
}

/** The close of an hour these fish spent at the reference pace, in 100 L with nothing to hide in. */
function health(fish: Fish[], water: ResourceOverrides = {}, clutches: Clutch[] = []): Outcome {
  const tank = produce(createSimulation({ tankCapacity: 100 }), (draft) => {
    draft.fish = fish;
    draft.clutches = clutches;
    draft.resources = withPh(
      { ...emptyOf('water'), water: 100, temperature: 25, food: ofFood(1), oxygen: 8, co2: 4, gh: getGhMass(6, 100) },
      { ph: 7, ...water }
    );
  });
  const standing = openedOn(tank);
  const ready = open({ ...standing, conditions: { ...standing.conditions, flow: 100 } });
  const { state, effects, fish: lived } = close(tank, ready, {
    effects: [],
    oxygen: tank.resources.oxygen,
    fish: fish.map((found) => ({ found, hour: hourOf(found), food: NO_ORGANICS, carrion: NO_ORGANICS })),
    clutches,
    colonies: [],
  });
  return {
    survivingFish: state.fish,
    diedOf: lived.flatMap(({ diedOf }) => diedOf ?? []),
    remains: addOrganics(...effects.flatMap((effect) => (effect.resource === 'carrion' ? [effect.delta] : []))),
    vitalities: lived.map(({ vitality }) => vitality),
    hunted: lived.map(({ hunted }) => hunted),
  };
}

/** What a fish leaves dead after the hour: its body and gut as the hour leaves them. */
function leftOf(fish: Fish): Organics {
  const { fish: after } = hourOf(fish);
  return addOrganics(portion(FISH_COMPOSITION, fishOrganics(after)), after.gut);
}

describe('a fish’s hour', () => {
  it('recovers health in ideal conditions, capped at 100', () => {
    expect(health([fishRecord({ health: 80 })]).survivingFish[0].health).toBeGreaterThan(80);
    expect(health([ageless(fishRecord({ health: 100 }))]).survivingFish[0].health).toBe(100);
  });

  it('kills a fish whose health reaches 0 and leaves its whole body and its gut as waste', () => {
    const small = fishRecord({ health: 1, size: 40 });
    const big = fishRecord({ health: 1, size: 80 });
    const fed = fishRecord({ health: 1, size: 40, gut: ofFood(0.001) });
    const [light, heavy, full] = [small, big, fed].map((fish) => health([fish], { oxygen: 0 }));

    expect(light.survivingFish).toHaveLength(0);
    expect(light.diedOf).toHaveLength(1);
    expect(light.remains).toEqual(organicsCloseTo(leftOf(small), 12));
    expect(heavy.remains).toEqual(organicsCloseTo(leftOf(big), 12));
    expect(full.remains).toEqual(organicsCloseTo(leftOf(fed), 12));
    expect(full.remains.carbon).toBeGreaterThan(light.remains.carbon);
  });

  it('kills a fish of old age when its survival falls below its draw, at any health', () => {
    const fish = fishRecord({ survival: 0.5, survivalDraw: 0.5, budget: { ...fishRecord().budget, hazard: 1e-3 } });
    const result = health([fish]);
    expect(result.survivingFish).toHaveLength(0);
    expect(result.vitalities[0].newCondition).toBeGreaterThan(0);
    expect(result.diedOf).toEqual(['age']);
    expect(health([{ ...fish, survivalDraw: 0.4 }]).survivingFish).toHaveLength(1);
  });

  it('keeps exp(−h) of its survival an hour, h its hazard', () => {
    const old = fishRecord({ survival: 0.8, survivalDraw: 0, budget: { ...fishRecord().budget, hazard: 1e-3 } });
    expect(health([old]).survivingFish[0].survival).toBeCloseTo(0.8 * Math.exp(-1e-3), 15);
  });

  it('tells a death mostly of age damage as of age too', () => {
    const frail = fishRecord({ health: 0.01, budget: { ...fishRecord().budget, hazard: 1e-3 } });
    expect(health([frail]).diedOf).toEqual(['age']);
  });

  it('tells a death by the harm that did the most of it', () => {
    const starving = fishRecord({ health: 0.01, budget: { ...fishRecord().budget, reserve: 0 } });
    expect(health([starving]).diedOf).toEqual(['starvation']);
    expect(health([fishRecord({ health: 0.01 })], { oxygen: 0 }).diedOf).toEqual(['oxygen']);
  });

  it('tells a death by wear where its health ran out the same hour', () => {
    const worn = fishRecord({ health: 0.01, survival: 0.5, survivalDraw: 0.5, budget: { ...fishRecord().budget, reserve: 0, hazard: 1e-3 } });
    const result = health([worn]);
    expect(result.vitalities[0].newCondition).toBe(0);
    expect(result.diedOf).toEqual(['age']);
  });

  it('processes each fish independently', () => {
    const result = health(
      [fishRecord({ id: 'healthy', health: 100 }), fishRecord({ id: 'sick', health: 1 })],
      { oxygen: 1 }
    );
    expect(result.survivingFish.map((f) => f.id)).toEqual(['healthy']);
  });

  it('returns the whole of every dead body, its buffer, its gut and its brood', () => {
    const grown = fishRecord({ id: 'dying', health: 0.001, gut: ofFood(0.001), sex: 'female' });
    const dying = { ...grown, budget: { ...grown.budget, broodBuffer: 0.002 } };
    const result = health([dying], { oxygen: 0 }, [brood('dying', 30)]);
    expect(result.remains).toEqual(organicsCloseTo(addOrganics(leftOf(dying), portion(FISH_COMPOSITION, clutchOrganics(brood('dying', 30)))), 12));
    expect(leftOf(dying).grams).toBeGreaterThan(leftOf(grown).grams + 0.0019);
  });
});

describe('a hunted fish', () => {
  const fry = fishRecord({ id: 'fry', size: 15 });
  const guppy = (id: string, size: number, fields: Partial<Fish> = {}): Fish =>
    fishRecord({ id, species: 'guppy', size, ...fields });
  const doomed = { ...fry, survivalDraw: 1 };
  const gained = (result: ReturnType<typeof health>, before: Fish): Organics =>
    addOrganics(result.survivingFish.find(({ id }) => id === before.id)!.gut, scaleOrganics(hourOf(before).fish.gut, -1));

  it('loses survival at the rate its hunters take prey like it, and no health', () => {
    const hunter = guppy('hunter', 80);
    const { hunted, survivingFish, vitalities } = health([fry, hunter]);
    const cleared = clearances([fishLength(fry)], [hunterOf(hunter, REFERENCE)])[0];
    const young = preyVulnerability(fishSize(fry));
    const crowd = young + preyVulnerability(fishSize(hunter));
    expect(hunted[0]).toBeCloseTo(huntedRate({ catchable: young, open: openShare(crowd, 0) }, cleared, 100), 12);
    expect(survivingFish[0].survival).toBeCloseTo(fry.survival * Math.exp(-fry.budget.hazard - hunted[0]), 12);
    expect(totalStress(vitalities[0])).toBe(stressorAmount(vitalities[0], 'age'));
    expect(hunted[1]).toBe(0);
  });

  it('is lost at the same share an hour however well it is, so a few hunters thin a healthy brood too', () => {
    const [well, ill] = [100, 40].map((condition) => health([{ ...fry, health: condition }, guppy('hunter', 80)]).hunted[0]);
    expect(well).toBeGreaterThan(0);
    expect(ill).toBe(well);
  });

  it('feeds what it leaves to its hunters by the water each clears of prey its length, instead of the rot', () => {
    const prey = { ...doomed, gut: ofFood(0.00002) };
    const [big, bigger, tiny] = [guppy('big', 50), guppy('bigger', 80), fishRecord({ id: 'tiny', size: 14 })];
    const result = health([prey, big, bigger, tiny]);
    const caught = result.hunted[0] / (result.hunted[0] + prey.budget.hazard);

    expect(result.diedOf).toEqual(['eaten']);
    expect(addOrganics(gained(result, big), gained(result, bigger))).toEqual(
      organicsCloseTo(scaleOrganics(leftOf(prey), caught), 12)
    );
    const clears = (hunter: Fish): number => clearance(fishLength(prey), hunterOf(hunter, REFERENCE));
    expect(gained(result, bigger).grams / gained(result, big).grams).toBeCloseTo(clears(bigger) / clears(big), 8);
    expect(gained(result, tiny).grams).toBe(0);
  });

  it('feeds a hunter only as far as its gut has room, the rest to waste', () => {
    const hungry = guppy('hungry', 80);
    const stuffed = { ...hungry, gut: ofFood(2 * gutCapacity(hungry, REFERENCE)) };
    const full = health([doomed, stuffed]);
    expect(full.survivingFish[0].gut).toEqual(hourOf(stuffed).fish.gut);
    expect(full.remains).toEqual(organicsCloseTo(leftOf(doomed), 12));
  });

  it('feeds the brood an eaten mother carried to her hunters with her', () => {
    const predator = guppy('big', 80);
    const carried = brood('fry', 1);
    const bare = health([doomed, predator]);
    const carrying = health([doomed, predator], {}, [carried]);
    const more = gained(carrying, predator).grams - gained(bare, predator).grams;
    expect(more + carrying.remains.grams - bare.remains.grams).toBeCloseTo(clutchOrganics(carried), 15);
    expect(more).toBeGreaterThan(0.9 * clutchOrganics(carried));
  });

  it('lets the share of a hunter that died this hour rot, not pass to the hunters that survive it', () => {
    const [dying, surviving] = [guppy('dying', 60, { survivalDraw: 1 }), guppy('surviving', 60)];
    const both = gained(health([doomed, { ...dying, survivalDraw: 0 }, surviving]), surviving).grams;
    const result = health([doomed, dying, surviving]);
    expect(result.survivingFish.map(({ id }) => id)).toEqual(['surviving']);
    expect(gained(result, surviving).grams).toBeCloseTo(both, 12);
    expect(gained(result, surviving).grams + result.remains.grams).toBeCloseTo(leftOf(doomed).grams + leftOf(dying).grams, 12);
  });

  it('is left to rot whole when what kills it is not its hunters', () => {
    const starved = { ...fry, health: 0.001, budget: { ...fry.budget, reserve: 0 } };
    const result = health([starved, guppy('hunter', 80)]);
    expect(result.diedOf).toEqual(['starvation']);
    expect(result.remains).toEqual(organicsCloseTo(leftOf(starved), 12));
  });
});
