/**
 * The span every stocked species tolerates, for the readings the engine has no
 * threshold of its own on. Outside it the engine harms the species named here
 * — pH and GH by a stressor, temperature by what its thermal performance curve
 * takes off its supply and, further out, by a stressor of its own — so this is the tank's own band and not a comfort range
 * invented for a panel. An unstocked tank has none.
 */

import { FISH_SPECIES_DATA, type FishSpeciesData, type SimulationState } from '../../simulation/index.js';
import type { Status } from './status.js';

export interface StockedBand {
  min: number;
  max: number;
  minSpecies: string;
  maxSpecies: string;
}

export function stockedBand(
  state: SimulationState,
  range: (data: FishSpeciesData) => [number, number]
): StockedBand | null {
  let band: StockedBand | null = null;
  for (const fish of state.fish) {
    const data = FISH_SPECIES_DATA[fish.species];
    const [min, max] = range(data);
    if (band === null) {
      band = { min, max, minSpecies: data.name, maxSpecies: data.name };
      continue;
    }
    if (min > band.min) band = { ...band, min, minSpecies: data.name };
    if (max < band.max) band = { ...band, max, maxSpecies: data.name };
  }
  return band;
}

export function toleranceStatus(value: number | null, band: StockedBand | null): Status {
  if (value === null || band === null) return 'neutral';
  return value < band.min || value > band.max ? 'warn' : 'neutral';
}
