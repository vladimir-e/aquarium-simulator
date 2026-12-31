import { describe, it, expect } from 'vitest';
import { HARDY_TOLERANCE, LETHAL_DAMAGE, lc50FromToxinEdge, toleranceFactor, toxinEdgeFromLC50 } from './lethal.js';
import { toxinEdges } from './tolerance.js';
import { FISH_SPECIES_DATA, type FishSpecies } from './species.js';
import { livestockDefaults, ZERO_TOXINS, type Toxin } from '../config/livestock.js';
import { createSimulation } from '../state.js';
import { waterStressors } from '../systems/animal-health.js';

const { resources } = createSimulation({ tankCapacity: 100 });

/** What the water charges a fish of the species for carrying this much of one toxin, %/h. */
const chargeAt = (species: FishSpecies, toxin: Toxin, ppm: number): number => {
  const traits = FISH_SPECIES_DATA[species];
  const charged = waterStressors(traits, traits.hardiness, { ...ZERO_TOXINS, [toxin]: ppm }, resources, 100, livestockDefaults);
  return charged.find(({ key }) => key === toxin)!.amount;
};

describe('toleranceFactor', () => {
  it('runs from the edge itself at hardiness 0 to the hardy span at 1', () => {
    expect(toleranceFactor(0)).toBe(1);
    expect(toleranceFactor(1)).toBe(HARDY_TOLERANCE);
    expect(toleranceFactor(0.8)).toBeGreaterThan(toleranceFactor(0.5));
  });
});

describe('an LC50 and the edge it rates', () => {
  it('reads back the level it came from, at any hardiness or severity', () => {
    for (const hardiness of [0, 0.4, 0.8, 1]) {
      for (const severity of [0.64, 3.67]) {
        const edge = toxinEdgeFromLC50(1.1, hardiness, severity);
        expect(lc50FromToxinEdge(edge, hardiness, severity)).toBeCloseTo(1.1, 10);
      }
    }
  });

  it('puts the roster’s shared edges at the cardinal tetra’s published limits', () => {
    const neon = toxinEdges(FISH_SPECIES_DATA.neon_tetra.hardiness);
    const at = (t: Toxin): number =>
      lc50FromToxinEdge(neon[t], 0, livestockDefaults[`${t}StressSeverity`]);

    expect(at('ammonia')).toBeCloseTo(0.36, 2);
    expect(at('nitrite')).toBeCloseTo(1.1, 2);
  });

  it.each([
    ['ammonia', 0.36],
    ['nitrite', 1.1],
    ['nitrate', 360],
    ['co2', 90],
  ] as const)('charges a neon held at the shared %s LC50 the lethal damage', (toxin, lc50) => {
    expect(chargeAt('neon_tetra', toxin, lc50)).toBeCloseTo(LETHAL_DAMAGE, 1);
  });
});

/** What each species' own edges were set from — the figures its comment cites. */
const PUBLISHED: Partial<Record<FishSpecies, Partial<Record<Toxin, number>>>> = {
  guppy: { ammonia: 1.17, nitrite: 30.2 },
  angelfish: { ammonia: 1.22 },
  corydoras: { ammonia: 2.49 },
};

describe.each(Object.entries(PUBLISHED))('%s', (species, published) => {
  const data = FISH_SPECIES_DATA[species as FishSpecies];
  const edges = toxinEdges(data.hardiness, data.toxinEdges);

  it.each(Object.entries(published))('dies at its published %s LC50', (toxin, lc50) => {
    const severity = livestockDefaults[`${toxin as Toxin}StressSeverity`];
    expect(lc50FromToxinEdge(edges[toxin as Toxin], 0, severity)).toBeCloseTo(lc50, 6);
  });

  it.each(Object.entries(published))('is charged the lethal damage held at its published %s LC50', (toxin, lc50) => {
    expect(chargeAt(species as FishSpecies, toxin as Toxin, lc50)).toBeCloseTo(LETHAL_DAMAGE, 6);
  });
});
