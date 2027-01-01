import { HABITATS, ORGANIC_POOLS, SUSPENDED_POOLS } from '../resources/types.js';

const ALONE = [null] as const;
const ANIMALS = ['fish', 'colonies'] as const;
const FLORA = ['plants', 'algae'] as const;

/** Everything that moves matter, each with the parts it is told by: who or where, of those that share it. Null is a transfer that names none. */
export const CAUSES = {
  /** What is done to a tank by action, between its hours. */
  keeper: ALONE,

  heater: ALONE,
  'temperature-drift': ALONE,
  evaporation: ALONE,
  ato: ALONE,
  'auto-doser': ALONE,
  'auto-feeder': ALONE,
  'co2-generator': ALONE,
  'gas-exchange-o2': ALONE,
  'gas-exchange-co2': ALONE,
  bicarbonate: ALONE,
  calcite: ALONE,
  'driftwood-acid': ALONE,

  'substrate-leak': ALONE,
  'substrate-binding': ALONE,
  'substrate-buffer': ALONE,
  /** What roots take from the bed, which no transfer carries. */
  'root-uptake': ALONE,

  uptake: FLORA,
  photosynthesis: ALONE,
  spores: ALONE,
  respiration: ALONE,
  'plant-shedding': ALONE,
  'plant-death': ALONE,
  'algae-shedding': ALONE,
  'algae-death': ALONE,
  'algae-settling': ALONE,

  feeding: ANIMALS,
  scavenging: ANIMALS,
  'gill-excretion': ANIMALS,
  grazing: ALONE,
  'fish-respiration': ALONE,
  'fish-digestion': ALONE,
  'fish-broods': ALONE,
  'fish-metabolism': ALONE,
  'fish-milt': ALONE,
  'fish-death': ALONE,
  'dead-eggs': ALONE,
  'colony-respiration': ALONE,
  'colony-digestion': ALONE,
  'colony-metabolism': ALONE,
  'colony-death': ALONE,

  decomposition: ORGANIC_POOLS,
  /** By the pool that owes, and alone where the debt is paid. */
  'airless-rot': [...ALONE, ...ORGANIC_POOLS],
  settling: SUSPENDED_POOLS,
  /** What it strains out of the water, and the debris that rots airless inside it. */
  filter: [...SUSPENDED_POOLS, 'debris'],

  'nitrogen-cycle-aob': HABITATS,
  'nitrogen-cycle-nob': HABITATS,
  'nitrogen-cycle-growth': ALONE,
  'nitrogen-cycle-death': ALONE,
  'nitrogen-cycle-drift': ALONE,
} as const;

export type Cause = keyof typeof CAUSES;

/** The parts a cause is told by; never where it has none. */
export type PartOf<C extends Cause> = C extends Cause ? NonNullable<(typeof CAUSES)[C][number]> : never;

export type EffectPart = PartOf<Cause>;

/** The causes a transfer may name without a part. */
export type LoneCause = { [C in Cause]: null extends (typeof CAUSES)[C][number] ? C : never }[Cause];

type PartedCause = { [C in Cause]: [PartOf<C>] extends [never] ? never : C }[Cause];

/** A cause as a transfer names it: with one of its parts, or alone where it may be. */
export type Caused = { cause: LoneCause; part?: undefined } | { [C in PartedCause]: { cause: C; part: PartOf<C> } }[PartedCause];
