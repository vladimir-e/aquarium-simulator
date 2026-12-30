import { describe, it, expect } from 'vitest';
import { DEFAULT_CONFIG, applyAction, createSimulation, tick, type SimulationState } from '../../simulation/index.js';
import { projectNitritePeak, readHourAhead, type CycleProjection } from '../run';
import { nitritePeak } from './peak';

const cycling = applyAction(createSimulation({ tankCapacity: 60 }, 1), { type: 'doseAmmonia', ppm: 2 }).state;
const peakOf = (state: SimulationState, config = DEFAULT_CONFIG): CycleProjection | null => nitritePeak(state, config, readHourAhead(state, config));
const fresh = (state: SimulationState): CycleProjection | null =>
  projectNitritePeak(state, DEFAULT_CONFIG, readHourAhead(state, DEFAULT_CONFIG));

function after(state: SimulationState, hours: number): SimulationState {
  let run = state;
  for (let hour = 0; hour < hours; hour++) run = tick(run, DEFAULT_CONFIG);
  return run;
}

describe('the nitrite peak ahead', () => {
  it('stands for a day, its hours running down, and is then projected again', () => {
    const first = peakOf(cycling)!;
    expect(first).toEqual(fresh(cycling));
    expect(peakOf(after(cycling, 23))).toEqual({ ...first, hours: first.hours - 23 });

    const nextDay = after(cycling, 24);
    expect(peakOf(nextDay)).toEqual(fresh(nextDay));
  });

  it('is projected again as soon as an animal dies', () => {
    const stocked = applyAction(cycling, { type: 'addFish', species: 'neon_tetra' }).state;
    const dying = { ...stocked, fish: stocked.fish.map((fish) => ({ ...fish, survivalDraw: 1 })) };
    peakOf(dying);
    const dead = after(dying, 1);
    expect(dead.fish).toEqual([]);
    expect(peakOf(dead)).toEqual(fresh(dead));
  });

  it('is projected again as soon as the tank is changed', () => {
    const first = peakOf(cycling)!;
    const dosed = applyAction(after(cycling, 2), { type: 'doseAmmonia', ppm: 2 }).state;
    expect(peakOf(dosed)).toEqual(fresh(dosed));
    expect(peakOf(dosed)!.ppm).toBeGreaterThan(first.ppm);
  });
});
