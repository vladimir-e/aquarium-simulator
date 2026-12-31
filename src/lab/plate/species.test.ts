import { describe, expect, it } from 'vitest';
import { openPreset } from '../../presets/index.js';
import { ROW_OF_CHIPS, chipsFor, speciesHeld, type Counted } from './species.js';

const chip = (species: Counted['species'], count: number, name: string): Counted => ({ species, count, name });

describe('chipsFor', () => {
  it('gives each species its own chip while a row holds them', () => {
    const held = speciesHeld(openPreset('community').state);
    expect(held).toHaveLength(ROW_OF_CHIPS);
    expect(chipsFor(held)).toEqual(held);
  });

  it('counts a crowd by role, drawn as the most numerous of each', () => {
    const held = [
      chip('neon_tetra', 20, 'neons'),
      chip('guppy', 1, 'guppy'),
      chip('nerite', 3, 'nerites'),
      chip('pest_snail', 40, 'bladder snails'),
      chip('java_fern', 4, 'java ferns'),
      chip('anubias', 5, 'anubias'),
      chip('dwarf_hairgrass', 6, 'hairgrass'),
      chip('monte_carlo', 2, 'monte carlo'),
    ];
    expect(chipsFor(held)).toEqual([
      chip('neon_tetra', 20, 'neons'),
      chip('guppy', 1, 'guppy'),
      chip('pest_snail', 43, 'snails'),
      chip('anubias', 9, 'on wood'),
      chip('dwarf_hairgrass', 8, 'carpets'),
    ]);
  });
});
