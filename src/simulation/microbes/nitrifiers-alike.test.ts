import { expect, it, vi } from 'vitest';
import { REFERENCE_TEMPERATURE } from '../base/kinetics.js';
import { sum } from '../base/sum.js';
import type { Colonies, Habitat } from '../tank/resources/index.js';
import type * as Nitrifiers from './nitrifiers.js';
import { AMPLE_O2, nitrify, quartersOf } from '../tests/nitrifiers.js';
import { colonyHour } from './nitrifier-colonies.js';
import type { Quarters } from './nitrifier-quarters.js';
import type { NitrifierWater } from './nitrogen-cycle.js';

/** Nitrosomonas given every trait of comammox, and neither a second step. */
vi.mock('./nitrifiers.js', async (original) => {
  const actual = await original<typeof Nitrifiers>();
  const { nob, comammox } = actual.NITRIFIER_TRAITS;
  const alike = { ...comammox, nitriteShare: 0 };
  return { ...actual, SEEDING_RATE: 0, NITRIFIER_TRAITS: { nitrosomonas: alike, comammox: alike, nob } };
});

const QUARTERS: Record<Habitat, Quarters> = { surface: quartersOf(1e4, 1e3), bed: quartersOf(0, 0), media: quartersOf(1e4, 100) };
const WATER: NitrifierWater = { ammonia: 30, nitrite: 10, water: 100, temperature: REFERENCE_TEMPERATURE, ph: 7.6 };

const both = (nitrosomonas: number, comammox: number): Colonies => ({
  surfaceNitrosomonas: nitrosomonas,
  surfaceComammox: comammox,
  surfaceNob: 500,
  bedNitrosomonas: 0,
  bedComammox: 0,
  bedNob: 0,
  mediaNitrosomonas: nitrosomonas,
  mediaComammox: comammox,
  mediaNob: 0,
});

it.each([
  ['under', 400],
  ['over', 3e4],
])('two kinds nothing sets apart are one colony of their size, %s their surface’s ceiling', (_, size) => {
  const hourOf = (colonies: Colonies): { ammonia: number; nitrite: number; oxygen: number; gained: number } => {
    const hour = nitrify(WATER, colonies, QUARTERS, AMPLE_O2);
    const cells = colonyHour(hour, { ...WATER, colonies, quarters: QUARTERS }).filter(({ key }) => !key.endsWith('Nob'));
    return {
      ammonia: hour.ammoniaConsumed,
      nitrite: hour.nitriteConsumed,
      oxygen: sum(Object.values(hour.taken).map(({ breathed }) => breathed.aob + breathed.comammox)),
      gained: sum(cells.map(({ growth, death, drift }) => growth - death + drift)),
    };
  };
  const [split, whole] = [hourOf(both(0.3 * size, 0.7 * size)), hourOf(both(0, size))];
  expect(whole.ammonia).toBeGreaterThan(0);
  for (const key of ['ammonia', 'nitrite', 'oxygen', 'gained'] as const) expect(split[key]).toBeCloseTo(whole[key], 8);
});
