/**
 * What an hour makes of each of the flora: its condition moved, the tissue that
 * sheds and sinks, its death, the offshoot its buffer cuts loose and the spores
 * that land.
 */

import type { Plant, Resources, SimulationState } from '../state.js';
import { countDeath } from '../core/deaths.js';
import type { LoneCause } from '../core/causes.js';
import type { Effect } from '../core/effects.js';
import { coverage, createLog, measured, type Happening, type LogSeverity, type LogText } from '../core/logging.js';
import { addOrganics, isNoFlow, type Organics } from '../core/organics.js';
import { bloomShows } from '../alerts/bloom.js';
import { ALGAE, coverageOf, landSpores } from '../algae/index.js';
import { createOffshoot, offshootStructure } from '../plants/create-plant.js';
import { growthFormOf, PLANT_SPECIES_DATA } from '../plants/species.js';
import { loseFlora, type FloraLoss } from '../systems/flora.js';
import { buyOffshoot, type FloraStep } from '../systems/flora-budget.js';
import { computeBloomVitality, computePlantVitality } from '../systems/flora-vitality.js';
import type { VitalityResult } from '../systems/vitality.js';
import type { OpenBloom, OpenPlant } from './feeding.js';

/** One of them with its budget's hour run. */
export type Lived<Opened extends OpenPlant | OpenBloom> = Opened & { step: FloraStep };

interface Judged {
  vitality: VitalityResult;
  loss: FloraLoss;
}

type JudgedPlant = Lived<OpenPlant> & Judged & { bought: ReturnType<typeof buyOffshoot> };
type JudgedBloom = Lived<OpenBloom> & Judged;

/** A plant's condition over the hour, what it loses to it, and the unit a buffer that holds one cuts loose. */
export function judgePlant(unit: Lived<OpenPlant>, resources: Resources): JudgedPlant {
  const { found, light, p, step } = unit;
  const vitality = computePlantVitality(found, { params: p, fluxes: step.fluxes, resources }, light);
  const loss = loseFlora(step.state, p, vitality.newCondition);
  return { ...unit, vitality, loss, bought: loss.survivor && buyOffshoot(loss.survivor, p, offshootStructure(found.species)) };
}

/** A bloom's condition over the hour, and what it loses to it and to the bottom. */
export function judgeBloom(unit: Lived<OpenBloom>, resources: Resources): JudgedBloom {
  const { kind, found, p, step, sinking } = unit;
  const vitality = computeBloomVitality(found, { params: p, fluxes: step.fluxes, resources }, ALGAE[kind]);
  return { ...unit, vitality, loss: loseFlora(step.state, p, vitality.newCondition, sinking) };
}

/** What they shed and the dead, as waste, and what sank: into the bed's mulm or, over a `bare` floor, the waste. */
export function lossEffects(plants: readonly JudgedPlant[], blooms: readonly JudgedBloom[], bare: boolean): Effect[] {
  const left = (units: readonly Judged[], part: 'shed' | 'died' | 'settled', cause: LoneCause, resource: 'waste' | 'mulm' = 'waste'): Effect[] => {
    const delta: Organics = addOrganics(...units.map(({ loss }) => loss[part]));
    return isNoFlow(delta) ? [] : [{ resource, delta, cause }];
  };
  return [
    ...left(plants, 'shed', 'plant-shedding'),
    ...left(plants, 'died', 'plant-death'),
    ...left(blooms, 'shed', 'algae-shedding'),
    ...left(blooms, 'died', 'algae-death'),
    ...left(blooms, 'settled', 'algae-settling', bare ? 'waste' : 'mulm'),
  ];
}

const logIn = (draft: SimulationState, severity: LogSeverity, text: string | LogText, event: Happening): void => {
  draft.logs.push(createLog(draft.tick, 'simulation', severity, text, event));
};

/** The dead go and the survivors age a tick, their offshoots after them all; an offshoot's id and vigour come off the tank's stream. */
export function replant(draft: SimulationState, plants: readonly JudgedPlant[]): void {
  const survivors: Plant[] = [];
  const born: Plant[] = [];
  for (const { found, vitality, loss, bought } of plants) {
    const { name } = PLANT_SPECIES_DATA[found.species];
    if (loss.survivor === null) {
      countDeath(draft, 'plants');
      logIn(draft, 'warning', `${name} died from poor conditions`, 'plant-died');
      continue;
    }
    const parent: Plant = { ...found, budget: bought?.parent ?? loss.survivor, condition: vitality.newCondition, age: found.age + 1 };
    survivors.push(parent);
    if (bought) {
      born.push(createOffshoot(parent, bought.offshoot, draft.rng));
      logIn(draft, 'info', `${name} ${growthFormOf(found.species).offshootVerb}`, 'plant-propagated');
    }
  }
  draft.plants = [...survivors, ...born];
}

/** Each kind's spores land on what the hour left of it, a die-back logged where it still showed. */
export function resow(draft: SimulationState, blooms: readonly JudgedBloom[]): void {
  for (const { kind, habitat, step, spores, vitality, loss: { survivor } } of blooms) {
    const traits = ALGAE[kind];
    const stood = coverageOf(step.state.structure, habitat, traits);
    if (survivor === null && bloomShows(stood)) {
      countDeath(draft, 'blooms');
      logIn(draft, 'warning', measured`${traits.name} died back from ${coverage(stood)} coverage`, 'algae-died');
    }
    draft.algae[kind] = landSpores(survivor === null ? null : { budget: survivor, condition: vitality.newCondition }, spores);
  }
}
