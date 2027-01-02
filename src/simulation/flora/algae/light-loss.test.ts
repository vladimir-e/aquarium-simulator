import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { bloomPass, lightLoss, waterExtinction, WATER_ATTENUATION_PER_CM, ALGAE_ABSORPTION } from './light-loss.js';
import { createSimulation } from '../../create-simulation.js';
import type { SimulationState } from '../../tank/state.js';
import { bloomAt, kindTissue } from '../../tests/blooms.js';
import { ALGAE } from './traits.js';

const blooms = (greenWater: number, film: number): SimulationState =>
  produce(createSimulation({ tankCapacity: 100 }), (draft) => {
    draft.algae.greenWater = bloomAt(draft, 'greenWater', greenWater);
    draft.algae.film = bloomAt(draft, 'film', film);
  });

describe('lightLoss', () => {
  it('is the water alone in a clean tank', () => {
    const clean = lightLoss(blooms(0, 0));
    expect(clean.extinction).toBe(WATER_ATTENUATION_PER_CM);
    expect(clean.leafPass).toBe(1);
  });

  it('adds green water to the water’s extinction by its grams a cm³, and coats nothing', () => {
    const loss = lightLoss(blooms(60, 0));
    expect(loss.extinction).toBeCloseTo(WATER_ATTENUATION_PER_CM + (kindTissue(blooms(60, 0), 'greenWater') / 100_000) * ALGAE_ABSORPTION, 14);
    expect(loss.blooms.greenWater.coat).toBe(0);
    expect(loss.leafPass).toBe(1);
  });

  it('coats a surface with film at its coverage, each coated share passing e^(−D), and clouds no water', () => {
    const loss = lightLoss(blooms(0, 40));
    const opacity = 1 - Math.exp(-ALGAE.film.tissueDensity * ALGAE_ABSORPTION);
    expect(loss.blooms.film.coat).toBeCloseTo(0.4 * opacity, 14);
    expect(loss.leafPass).toBeCloseTo(1 - 0.4 * opacity, 14);
    expect(loss.extinction).toBe(WATER_ATTENUATION_PER_CM);
  });

  it('grows linearly in green water', () => {
    const k = (coverage: number): number => waterExtinction(blooms(coverage, 0)) - WATER_ATTENUATION_PER_CM;
    expect(k(80)).toBeCloseTo(2 * k(40), 14);
  });
});

describe('bloomPass', () => {
  it('is Beer–Lambert down the depth for green water, and the coat alone for film', () => {
    const { blooms: loss } = lightLoss(blooms(50, 50));
    expect(bloomPass(loss.greenWater, 20) * bloomPass(loss.greenWater, 10)).toBeCloseTo(bloomPass(loss.greenWater, 30), 14);
    expect(bloomPass(loss.greenWater, 0)).toBe(1);
    expect(bloomPass(loss.film, 0)).toBe(bloomPass(loss.film, 40));
    expect(bloomPass(loss.film, 0)).toBeCloseTo(1 - loss.film.coat, 14);
  });
});
