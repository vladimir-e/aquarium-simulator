/** The species a tank can hold, by name; each has its entry on its organism's roster. */

export type FishSpecies =
  | 'neon_tetra'
  | 'betta'
  | 'guppy'
  | 'angelfish'
  | 'corydoras';

export const FISH_SEXES = ['male', 'female'] as const;
export type FishSex = (typeof FISH_SEXES)[number];

export type ColonySpecies = 'pest_snail' | 'nerite' | 'cherry_shrimp' | 'amano_shrimp';

export type PlantSpecies =
  | 'java_fern'
  | 'anubias'
  | 'amazon_sword'
  | 'dwarf_hairgrass'
  | 'monte_carlo';

export type AlgaeKind = 'greenWater' | 'film';
