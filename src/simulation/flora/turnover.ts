/**
 * What an hour makes of each of the flora: its condition moved, the tissue that
 * sheds and sinks, its death, the offshoot its buffer cuts loose and the spores
 * that land.
 */

import type { Plant, SimulationState } from '../state.js';
import { recordDeath } from '../core/deaths.js';
import type { LoneCause } from '../core/causes.js';
import { movedOrganics, type Effect } from '../core/effects.js';
import { coverage, createLog, measured, type LogEntry } from '../core/logging.js';
import { addOrganics } from '../core/organics.js';
import { ALGAE, bloomShows, coverageOf, landSpores } from '../algae/index.js';
import { createOffshoot, offshootStructure } from '../plants/create-plant.js';
import { growthFormOf, PLANT_SPECIES_DATA } from '../plants/species.js';
import { loseFlora, type FloraLoss } from '../systems/flora.js';
import { buyOffshoot, type FloraStep } from '../systems/flora-budget.js';
import { computeBloomVitality, computePlantVitality, type FloraHarm, type FloraWater, type PlantHarm } from '../systems/flora-vitality.js';
import { worstHarm, type VitalityResult } from '../systems/vitality.js';
import type { OpenBloom, OpenPlant } from './feeding.js';

/** One of them with its budget's hour run. */
export type Lived<Unit extends OpenPlant | OpenBloom> = Unit & { step: FloraStep };

interface Judged<Harm extends PlantHarm> {
  vitality: VitalityResult<Harm>;
  loss: FloraLoss;
  /** The harm that killed it, null while it lives. */
  diedOf: Harm | 'condition' | null;
}

type JudgedPlant = Lived<OpenPlant> & Judged<PlantHarm> & { bought: ReturnType<typeof buyOffshoot> };
type JudgedBloom = Lived<OpenBloom> & Judged<FloraHarm>;

const judged = <Harm extends PlantHarm>(vitality: VitalityResult<Harm>, loss: FloraLoss): Judged<Harm> => ({ vitality, loss, diedOf: loss.survivor === null ? worstHarm(vitality) : null });

/** A plant's condition over the hour, what it loses to it, and the unit a buffer that holds one cuts loose. */
export function judgePlant(unit: Lived<OpenPlant>, water: FloraWater): JudgedPlant {
  const { found, light, p, step } = unit;
  const vitality = computePlantVitality(found, { params: p, fluxes: step.fluxes, ...water }, light);
  const loss = loseFlora(step.state, p, vitality.newCondition);
  return { ...unit, ...judged(vitality, loss), bought: loss.survivor && buyOffshoot(loss.survivor, p, offshootStructure(found.species)) };
}

/** A bloom's condition over the hour, and what it loses to it and to the bottom. */
export function judgeBloom(unit: Lived<OpenBloom>, water: FloraWater): JudgedBloom {
  const { kind, found, p, step, sinking } = unit;
  const vitality = computeBloomVitality(found, { params: p, fluxes: step.fluxes, ...water }, ALGAE[kind]);
  return { ...unit, ...judged(vitality, loseFlora(step.state, p, vitality.newCondition, sinking)) };
}

/** What they shed and the dead, as waste, and what sank: into the bed's mulm or, over a `bare` floor, the waste. */
export function lossEffects(plants: readonly JudgedPlant[], blooms: readonly JudgedBloom[], bare: boolean): Effect[] {
  const left = (units: readonly Judged<PlantHarm>[], part: 'shed' | 'died' | 'settled', cause: LoneCause, resource: 'waste' | 'mulm' = 'waste'): Effect[] =>
    movedOrganics(resource, addOrganics(...units.map(({ loss }) => loss[part])), { cause });
  return [
    ...left(plants, 'shed', 'plant-shedding'),
    ...left(plants, 'died', 'plant-death'),
    ...left(blooms, 'shed', 'algae-shedding'),
    ...left(blooms, 'died', 'algae-death'),
    ...left(blooms, 'settled', 'algae-settling', bare ? 'waste' : 'mulm'),
  ];
}

/** The dead go and the survivors age a tick, their offshoots after them all; an offshoot's id and vigour come off the tank's stream. The lines that tell it. */
export function replant(draft: SimulationState, plants: readonly JudgedPlant[]): LogEntry[] {
  const logs: LogEntry[] = [];
  const survivors: Plant[] = [];
  const born: Plant[] = [];
  for (const { found, vitality, loss, diedOf, bought } of plants) {
    const { name } = PLANT_SPECIES_DATA[found.species];
    if (diedOf !== null) logs.push(recordDeath(draft, 'plants', `${name} died`, diedOf));
    if (loss.survivor === null) continue;
    const parent: Plant = { ...found, budget: bought?.parent ?? loss.survivor, condition: vitality.newCondition, age: found.age + 1 };
    survivors.push(parent);
    if (bought) {
      born.push(createOffshoot(parent, bought.offshoot, draft.rng));
      logs.push(createLog(draft.tick, 'simulation', 'info', `${name} ${growthFormOf(found.species).offshootVerb}`, 'plant-propagated'));
    }
  }
  draft.plants = [...survivors, ...born];
  return logs;
}

/** Each kind's spores land on what the hour left of it, a die-back told where it still showed. */
export function resow(draft: SimulationState, blooms: readonly JudgedBloom[]): LogEntry[] {
  const logs: LogEntry[] = [];
  for (const { kind, habitat, step, spores, vitality, diedOf, loss: { survivor } } of blooms) {
    const traits = ALGAE[kind];
    const stood = coverageOf(step.state.structure, habitat, traits);
    if (diedOf !== null && bloomShows(stood)) logs.push(recordDeath(draft, 'blooms', measured`${traits.name} died back from ${coverage(stood)} coverage`, diedOf));
    draft.algae[kind] = landSpores(survivor === null ? null : { budget: survivor, condition: vitality.newCondition }, spores);
  }
  return logs;
}
