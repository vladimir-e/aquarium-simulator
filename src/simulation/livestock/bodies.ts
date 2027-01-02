/**
 * What an hour does by whole eggs and whole fish, once it has run (see
 * `tick.ts`): the clutches lose their dead, those developed hatch, and the
 * females whose buffers ready a bout spawn. It mutates `state.fish` and
 * `state.clutches` directly because it *adds* organisms, which the effect
 * system can't express. All of it moves organic matter and burns none, so no
 * lump in it can move the oxygen the hour ran on.
 */

import { produce } from 'immer';
import type { Conditions } from '../tank/conditions.js';
import type { SimulationState, Clutch, Fish } from '../state.js';
import type { LoneCause } from '../core/causes.js';
import { movedOrganics, type Effect } from '../core/effects.js';
import { FISH_SPECIES_DATA } from '../livestock/species.js';
import { animalOxygenPace, fishPaceIn } from '../systems/metabolism.js';
import type { ToxinVector } from './toxins.js';
import { createLog, type LogEntry } from '../core/logging.js';
import { addOrganics, portion } from '../core/organics.js';
import { drawId } from '../core/rng.js';
import { sum } from '../core/sum.js';
import { animalWater } from '../systems/animal-health.js';
import { brood, paysTowardBrood, readyToBrood } from '../systems/brood.js';
import { gutRoom, shareOut } from '../systems/digestion.js';
import { eggLength, eggOrganics, FISH_COMPOSITION } from '../systems/fish-body.js';
import { clearance } from '../systems/predation.js';
import { fishHardiness, speciesHardiness } from './tolerance.js';
import { eggHarmRate, eggPredationRate, embryoShortfallRate, thinClutch } from '../systems/clutch.js';
import { waterToxins } from '../systems/toxicokinetics.js';
import { hatchFish } from './create-fish.js';
import { bitesOf, fishHunter } from './hunt.js';

export interface BodiesProcessingResult {
  state: SimulationState;
  /** The dead eggs and the milt the hour left, as waste. */
  effects: Effect[];
  /** Every hatch, birth and brood, as the log tells them. */
  logs: LogEntry[];
}

/** The clutches and broods of the tank an hour leaves, on the water it leaves them in. */
export function processBodies(state: SimulationState, conditions: Pick<Conditions, 'saturation'>): BodiesProcessingResult {
  if (state.fish.length === 0 && state.clutches.length === 0) return { state, effects: [], logs: [] };

  let deadEggs = 0;
  let milt = 0;
  const logs: LogEntry[] = [];
  const newState = produce(state, (draft) => {
    const tended = tendClutches(draft, conditions);
    const laid = layBroods(draft);
    deadEggs = tended.waste;
    milt = laid.milt;
    logs.push(...tended.logs, ...laid.logs);
  });

  const waste = (grams: number, cause: LoneCause): Effect[] =>
    movedOrganics('waste', portion(FISH_COMPOSITION, grams), { cause });
  return { state: newState, effects: [...waste(deadEggs, 'dead-eggs'), ...waste(milt, 'fish-milt')], logs };
}

/** The hour's losses from every clutch, those developed hatching: the grams of egg left as waste, and a line for each hatch. */
function tendClutches(draft: SimulationState, conditions: Pick<Conditions, 'saturation'>): { waste: number; logs: LogEntry[] } {
  if (draft.clutches.length === 0) return { waste: 0, logs: [] };

  const { resources } = draft;
  const { temperature, water } = resources;
  const omega = animalOxygenPace(resources.oxygen, conditions.saturation.oxygen);
  const mothers = new Map(draft.fish.map((fish) => [fish.id, fish]));
  const paces = new Map(draft.fish.map((fish) => [fish.id, fishPaceIn(fish, draft, conditions)]));
  const hunters = draft.fish.map((fish) => fishHunter(fish, paces.get(fish.id)!));
  const served = new Map<string, number>();
  const levels = waterToxins(resources);
  const surroundings = animalWater(resources);
  let waste = 0;

  const developing: Clutch[] = [];
  const developed: [Clutch, ToxinVector][] = [];
  for (const clutch of draft.clutches) {
    const egg = eggLength(clutch.species);
    const spared = new Set(clutch.guardIds);
    const bites =
      clutch.motherId === undefined ? bitesOf(hunters, (hunter) => (spared.has(hunter.id) ? 0 : clearance(egg, hunter))) : [];
    const weights = bites.map(({ litres }) => litres);
    const mother = clutch.motherId === undefined ? undefined : mothers.get(clutch.motherId);
    const hardiness = mother ? fishHardiness(mother) : speciesHardiness(clutch.species);
    // A laid clutch loads in the fast limit of the same law, a carried brood with its mother.
    const toxins = mother ? mother.load : levels;
    const { eggs, eaten, spoiled } = thinClutch(
      clutch.eggs,
      eggHarmRate(clutch, hardiness, toxins, surroundings) +
        embryoShortfallRate(clutch.species, temperature, omega),
      eggPredationRate(clutch, sum(weights), water),
      draft.rng
    );

    const grams = eggOrganics(clutch.species, clutch.development);
    const meal = shareOut(weights, eaten * grams);
    bites.forEach(({ hunter }, i) => served.set(hunter, (served.get(hunter) ?? 0) + meal.taken[i]));
    waste += spoiled * grams + meal.overflow;
    if (eggs === 0) continue;
    const left = { ...clutch, eggs };
    if (clutch.development < 1) developing.push(left);
    else developed.push([left, toxins]);
  }
  const overflow = draft.fish.map((fish) => {
    const share = served.get(fish.id) ?? 0;
    const taken = Math.min(gutRoom(fish, paces.get(fish.id)!), share);
    fish.gut = addOrganics(fish.gut, portion(FISH_COMPOSITION, taken));
    return share - taken;
  });

  draft.clutches = developing;
  return { waste: waste + sum(overflow), logs: developed.map(([clutch, toxins]) => hatch(draft, clutch, toxins)) };
}

/** Each egg becomes a hatchling carrying the `toxins` its clutch read. The line that tells it. */
function hatch(draft: SimulationState, clutch: Clutch, toxins: ToxinVector): LogEntry {
  const { species, eggs: count } = clutch;
  const { name } = FISH_SPECIES_DATA[species];
  for (let i = 0; i < count; i++) draft.fish.push(hatchFish({ species, rng: draft.rng, load: toxins }));
  return clutch.motherId === undefined
    ? createLog(draft.tick, 'simulation', 'info', `${count} ${name} eggs hatched`, 'eggs-hatched', count)
    : createLog(draft.tick, 'simulation', 'info', `${name} gave birth to ${count} fry`, 'fry-born', count);
}

/** The ready females of each species spawn together, fathered by the males of their species. The grams of milt shed, and a line for each brood. */
function layBroods(draft: SimulationState): { milt: number; logs: LogEntry[] } {
  const ready = draft.fish.filter((f) => readyToBrood(f, draft.clutches));
  let milt = 0;
  const logs: LogEntry[] = [];

  for (const species of new Set(ready.map((f) => f.species))) {
    const females = ready.filter((f) => f.species === species);
    const males = draft.fish.filter((f) => f.species === species && f.sex === 'male');
    const result = brood(females, males);
    if (result.females.every(({ offspring }) => offspring === 0)) continue;
    const fathers = males.filter(paysTowardBrood);

    for (const { parent, budget, offspring } of result.females) {
      parent.budget = budget;
      if (offspring > 0) logs.push(layClutch(draft, parent, fathers, offspring));
    }
    for (const { parent, budget } of result.males) parent.budget = budget;
    milt += result.milt;
  }
  return { milt, logs };
}

function layClutch(draft: SimulationState, mother: Fish, fathers: readonly Fish[], eggs: number): LogEntry {
  const { species } = mother;
  const { name, breeding } = FISH_SPECIES_DATA[species];
  const laid: Clutch = { id: drawId(draft.rng, 'clutch'), species, eggs, development: 0 };
  const guards = breeding.guards ?? [];
  const guardIds = [mother, ...fathers].filter(({ sex }) => guards.includes(sex)).map(({ id }) => id);
  const clutch: Clutch =
    breeding.mode === 'livebearer' ? { ...laid, motherId: mother.id } : guardIds.length > 0 ? { ...laid, guardIds } : laid;
  draft.clutches.push(clutch);
  const line = clutch.motherId === undefined ? `${name} laid a clutch of ${eggs} eggs` : `${name} is carrying ${eggs} fry`;
  return createLog(draft.tick, 'simulation', 'info', line, 'eggs-laid', eggs);
}
