import { describe, it, expect } from 'vitest';
import { addOrganics, portion } from '../core/organics.js';
import { gutCapacity } from '../systems/digestion.js';
import { NO_STRESS } from '../systems/reserve.js';
import { fishRecord } from '../tests/fish.js';
import { LEAN, ofFood, organicsCloseTo } from '../tests/organics.js';
import { devour, survivorsCatch } from './hunt.js';

const REFERENCE = { tau: 1, supply: 1, omega: 1, stress: NO_STRESS };

describe('devour', () => {
  const hunter = fishRecord({ id: 'angel', species: 'angelfish', size: 60 });
  const eater = { fish: hunter, pace: REFERENCE };

  it('shares the room in a nearly full gut over everything caught, whichever comes first', () => {
    const rich = { bodies: ofFood(100), bites: [{ hunter: 'angel', litres: 1 }] };
    const lean = { bodies: portion(LEAN, 50), bites: [{ hunter: 'angel', litres: 2 }] };
    const one = devour([eater], [rich, lean]);
    const other = devour([eater], [lean, rich]);
    expect(one.fed[0].gut).toEqual(organicsCloseTo(other.fed[0].gut, 12));
    expect(addOrganics(one.leftOf(rich), one.leftOf(lean), one.fed[0].gut)).toEqual(organicsCloseTo(addOrganics(rich.bodies, lean.bodies, hunter.gut), 9));
    expect(one.fed[0].gut.grams).toBeCloseTo(gutCapacity(hunter, REFERENCE), 12);
  });

  it('feeds each hunter by its weight on the body, whatever order the hunters and their bites come in', () => {
    const neon = { fish: fishRecord({ id: 'neon' }), pace: REFERENCE };
    const bites = [{ hunter: 'neon', litres: 1 }, { hunter: 'angel', litres: 3 }];
    const fed = (eaters: typeof neon[]): Record<string, number> =>
      Object.fromEntries(devour(eaters, [{ bodies: ofFood(1e-5), bites }]).fed.map(({ id, gut }) => [id, gut.grams]));
    expect(fed([eater, neon]).angel).toBeCloseTo(3 * fed([eater, neon]).neon, 15);
    expect(fed([eater, neon])).toEqual(fed([neon, eater]));
  });
});

describe('a catch whose hunters died in the same hour', () => {
  const caught = { bodies: portion(LEAN, 4), bites: [{ hunter: 'dead', litres: 3 }, { hunter: 'alive', litres: 1 }] };

  it('is the living’s in the share they cleared, and what the dead caught nobody’s', () => {
    const { kill, forfeited } = survivorsCatch(caught, new Set(['alive']));
    expect(kill.bites.map(({ hunter }) => hunter)).toEqual(['alive']);
    expect(kill.bodies).toEqual(organicsCloseTo(portion(LEAN, 1), 12));
    expect(forfeited).toEqual(organicsCloseTo(portion(LEAN, 3), 12));
  });

  it('is all theirs where they all live, and nobody’s where none does', () => {
    expect(survivorsCatch(caught, new Set(['dead', 'alive'])).forfeited.grams).toBe(0);
    expect(survivorsCatch(caught, new Set()).kill.bodies.grams).toBe(0);
  });
});
