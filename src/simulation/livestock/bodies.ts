/**
 * What an hour does by whole eggs and whole fish, once it has run (see
 * `tick.ts`): the clutches lose their dead, those developed hatch, and the
 * females whose buffers ready a bout spawn. It mutates `state.fish` and
 * `state.clutches` directly because it *adds* organisms, which the effect
 * system can't express. All of it moves organic matter and burns none, so no
 * lump in it can move the oxygen the hour ran on.
 */

import { produce } from 'immer';
import type { SimulationState, Clutch, Fish } from '../state.js';
import type { Effect } from '../core/effects.js';
import { FISH_SPECIES_DATA } from '../livestock/species.js';
import type { LivestockConfig, ToxinVector } from '../config/livestock.js';
import type { TunableConfig } from '../config/index.js';
import { createLog } from '../core/logging.js';
import { addOrganics, NO_ORGANICS, portion, type Organics } from '../core/organics.js';
import { drawId } from '../core/rng.js';
import { sum } from '../core/sum.js';
import { oxygenPace } from '../systems/reserve.js';
import { calculateO2Saturation } from '../core/gases.js';
import { brood, paysTowardBrood, readyToBrood } from '../systems/brood.js';
import { shareOut, swallow, type Pace } from '../systems/digestion.js';
import { eggLength, eggOrganics, FISH_COMPOSITION } from '../systems/fish-body.js';
import { clearance, hunterOf } from '../systems/predation.js';
import { fishHardiness, speciesHardiness } from './tolerance.js';
import { eggHarmRate, eggPredationRate, embryoShortfallRate, thinClutch } from '../systems/clutch.js';
import { waterToxins } from '../systems/toxicokinetics.js';
import { hatchFish } from './create-fish.js';
import { tankPaces } from './index.js';

export interface BodiesProcessingResult {
  state: SimulationState;
  effects: Effect[];
  /** The dead eggs and the milt the hour left as waste. */
  waste: Organics;
  /** Ids of the females that laid and the males that fathered. */
  bred: ReadonlySet<string>;
}

/** The clutches and broods of the tank an hour leaves, on the water it leaves them in. */
export function processBodies(state: SimulationState, config: TunableConfig): BodiesProcessingResult {
  const bred = new Set<string>();
  if (state.fish.length === 0 && state.clutches.length === 0) {
    return { state, effects: [], waste: NO_ORGANICS, bred };
  }

  let deadEggs = 0;
  let milt = 0;
  const newState = produce(state, (draft) => {
    deadEggs = tendClutches(draft, config.livestock, tankPaces(draft, config));
    milt = layBroods(draft, bred);
  });

  const waste = (grams: number, source: string): Effect[] =>
    grams > 0 ? [{ tier: 'active', resource: 'waste', delta: portion(FISH_COMPOSITION, grams), source }] : [];
  return {
    state: newState,
    effects: [...waste(deadEggs, 'dead-eggs'), ...waste(milt, 'fish-milt')],
    waste: portion(FISH_COMPOSITION, deadEggs + milt),
    bred,
  };
}

/** The hour's losses from every clutch, those developed hatching: the grams of egg left as waste. */
function tendClutches(draft: SimulationState, config: LivestockConfig, paces: readonly Pace[]): number {
  if (draft.clutches.length === 0) return 0;

  const { resources } = draft;
  const { oxygen, temperature, water } = resources;
  const omega = oxygenPace(oxygen, calculateO2Saturation(temperature), config.oxygenHalfSaturation);
  const mothers = new Map(draft.fish.map((fish) => [fish.id, fish]));
  const hunters = draft.fish.map((fish, i) => hunterOf(fish, paces[i], config));
  const shares = draft.fish.map(() => 0);
  const levels = waterToxins(resources);
  let waste = 0;

  const developing: Clutch[] = [];
  const developed: [Clutch, ToxinVector][] = [];
  for (const clutch of draft.clutches) {
    const egg = eggLength(clutch.species);
    const spared = new Set(clutch.guardIds);
    const weights =
      clutch.motherId === undefined
        ? hunters.map((hunter, i) => (spared.has(draft.fish[i].id) ? 0 : clearance(egg, hunter)))
        : [];
    const mother = clutch.motherId === undefined ? undefined : mothers.get(clutch.motherId);
    const hardiness = mother ? fishHardiness(mother) : speciesHardiness(clutch.species);
    // A laid clutch loads in the fast limit of the same law, a carried brood with its mother.
    const toxins = mother ? mother.load : levels;
    const { eggs, eaten, spoiled } = thinClutch(
      clutch.eggs,
      eggHarmRate(clutch, hardiness, toxins, resources, water, config) +
        embryoShortfallRate(clutch.species, temperature, omega),
      eggPredationRate(clutch, sum(weights), water, config),
      draft.rng
    );

    const grams = eggOrganics(clutch.species, clutch.development);
    const meal = shareOut(weights, eaten * grams);
    meal.taken.forEach((taken, i) => {
      shares[i] += taken;
    });
    waste += spoiled * grams + meal.overflow;
    if (eggs === 0) continue;
    const left = { ...clutch, eggs };
    if (clutch.development < 1) developing.push(left);
    else developed.push([left, toxins]);
  }
  const swallowed = swallow(draft.fish, paces, shares);
  draft.fish.forEach((fish, i) => {
    fish.gut = addOrganics(fish.gut, portion(FISH_COMPOSITION, swallowed.taken[i]));
  });

  draft.clutches = developing;
  for (const [clutch, toxins] of developed) hatch(draft, clutch, toxins);
  return waste + swallowed.overflow;
}

/** Each egg becomes a hatchling carrying the `toxins` its clutch read. */
function hatch(draft: SimulationState, clutch: Clutch, toxins: ToxinVector): void {
  const { species, eggs: count } = clutch;
  const { name } = FISH_SPECIES_DATA[species];
  for (let i = 0; i < count; i++) draft.fish.push(hatchFish({ species, rng: draft.rng, load: toxins }));
  draft.logs.push(
    clutch.motherId === undefined
      ? createLog(draft.tick, 'simulation', 'info', `${count} ${name} eggs hatched`, 'eggs-hatched', count)
      : createLog(draft.tick, 'simulation', 'info', `${name} gave birth to ${count} fry`, 'fry-born', count)
  );
}

/** The ready females of each species spawn together, fathered by the males of their species; those that bred join `bred`. The grams of milt shed. */
function layBroods(draft: SimulationState, bred: Set<string>): number {
  const ready = draft.fish.filter((f) => readyToBrood(f, draft.clutches));
  let milt = 0;

  for (const species of new Set(ready.map((f) => f.species))) {
    const females = ready.filter((f) => f.species === species);
    const males = draft.fish.filter((f) => f.species === species && f.sex === 'male');
    const result = brood(females, males);
    if (sum(result.offspring) === 0) continue;
    const fathers = males.filter(paysTowardBrood);
    for (const father of fathers) bred.add(father.id);

    females.forEach((female, i) => {
      female.budget = result.females[i];
      if (result.offspring[i] === 0) return;
      bred.add(female.id);
      layClutch(draft, female, fathers, result.offspring[i]);
    });
    males.forEach((male, i) => {
      male.budget = result.males[i];
    });
    milt += result.milt;
  }
  return milt;
}

function layClutch(draft: SimulationState, mother: Fish, fathers: readonly Fish[], eggs: number): void {
  const { species } = mother;
  const { name, breeding } = FISH_SPECIES_DATA[species];
  const laid: Clutch = { id: drawId(draft.rng, 'clutch'), species, eggs, development: 0 };
  const guards = breeding.guards ?? [];
  const guardIds = [mother, ...fathers].filter(({ sex }) => guards.includes(sex)).map(({ id }) => id);
  const clutch: Clutch =
    breeding.mode === 'livebearer' ? { ...laid, motherId: mother.id } : guardIds.length > 0 ? { ...laid, guardIds } : laid;
  draft.clutches.push(clutch);
  draft.logs.push(
    createLog(
      draft.tick,
      'simulation',
      'info',
      clutch.motherId === undefined ? `${name} laid a clutch of ${eggs} eggs` : `${name} is carrying ${eggs} fry`,
      'eggs-laid',
      eggs
    )
  );
}
