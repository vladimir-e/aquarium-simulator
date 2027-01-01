/**
 * Algae vitality — a bloom through the flora law (`flora.ts`), on the plants'
 * constants and its kind's own traits, read off its budget.
 */

import type { AlgaeState, Resources } from '../state.js';
import type { AlgaeTraits } from '../algae/traits.js';
import type { FloraFluxes, FloraParams } from './flora-budget.js';
import { pointsHealed } from './reserve.js';
import { floraBenefits, floraStressors, floraVitalityInput, FLORA_REPAIR, type FloraVitalityInput } from './flora.js';
import { computeVitality, hardened, type VitalityFactor, type VitalityResult } from './vitality.js';

export interface AlgaeVitalityContext {
  /** The bloom as the hour found it. */
  bloom: AlgaeState;
  /** What its budget did over the hour. */
  fluxes: FloraFluxes;
  traits: AlgaeTraits;
  params: FloraParams;
  resources: Resources;
}

const vitalityInput = ({ bloom, fluxes, traits, params, resources }: AlgaeVitalityContext): FloraVitalityInput =>
  floraVitalityInput(bloom.budget, params, fluxes, { traits, resources, co2HalfSaturation: traits.co2HalfSaturation });

export function buildAlgaeStressors(ctx: AlgaeVitalityContext, input = vitalityInput(ctx)): VitalityFactor[] {
  return hardened(floraStressors(input), ctx.traits.hardiness);
}

export function buildAlgaeBenefits(ctx: AlgaeVitalityContext, input = vitalityInput(ctx)): VitalityFactor[] {
  return floraBenefits(input);
}

export function computeAlgaeVitality(ctx: AlgaeVitalityContext): VitalityResult {
  const input = vitalityInput(ctx);
  return computeVitality({
    stressors: buildAlgaeStressors(ctx, input),
    benefits: buildAlgaeBenefits(ctx, input),
    condition: ctx.bloom.condition,
    healed: pointsHealed(ctx.fluxes.burned.healing, ctx.bloom.budget, ctx.params, FLORA_REPAIR),
  });
}
