import type { Resources } from '../tank/state.js';
import { carbonateKh } from '../base/carbonate.js';
import { getKhMass } from '../base/concentration.js';

/** Resource overrides that may name a pH, which lands as the KH that holds it at the fixture's CO₂. */
export type ResourceOverrides = Partial<Resources> & { ph?: number };

export function withPh(base: Resources, { ph, ...overrides }: ResourceOverrides): Resources {
  const resources = { ...base, ...overrides };
  if (ph === undefined) return resources;
  return { ...resources, kh: getKhMass(carbonateKh(resources.co2, ph), resources.water) };
}
