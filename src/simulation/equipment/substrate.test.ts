import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import {
  bedExchange,
  calculateBedLeak,
  calculateIronRusted,
  calculatePhosphateExchange,
  calculateSoilExchange,
  freshSubstrate,
  getSubstrateKhReserve,
  getSubstrateNutrients,
  getSubstrateOrganicReserve,
  getSubstrateSurface,
  replaceSubstrate,
  substrateUpdate,
  SUBSTRATE_ORGANIC_COMPOSITION,
  SUBSTRATE_SURFACE_PER_LITER,
  type Substrate,
  type SubstrateType,
} from './substrate.js';
import { createSimulation, type Resources, type SimulationState } from '../state.js';
import { getKhMass } from '../resources/helpers.js';
import { waterChemistryDefaults } from '../config/water-chemistry.js';
import { mapNutrients, NUTRIENTS, nutrientsDefaults, ZERO_NUTRIENTS } from '../config/nutrients.js';
import { DEFAULT_CONFIG } from '../config/index.js';
import { sum } from '../core/sum.js';
import { deltaOf } from '../tests/effects.js';
import { atRecipe, NO_ORGANICS, portion, scaleOrganics } from '../core/organics.js';
import { LEAN, organicsCloseTo } from '../tests/organics.js';

const SUBSTRATES: SubstrateType[] = ['none', 'sand', 'gravel', 'aqua_soil'];

describe('getSubstrateSurface', () => {
  it('is the substrate’s surface per litre times the tank', () => {
    for (const type of SUBSTRATES) {
      expect(getSubstrateSurface(type, 200)).toBe(SUBSTRATE_SURFACE_PER_LITER[type] * 200);
    }
    expect(getSubstrateSurface('none', 100)).toBe(0);
  });
});

describe('getSubstrateOrganicReserve', () => {
  it('gives a bare bottom nothing to rot', () => {
    expect(getSubstrateOrganicReserve('none', 100)).toEqual(NO_ORGANICS);
  });

  it('scales the reserve with tank capacity', () => {
    for (const type of SUBSTRATES) {
      expect(getSubstrateOrganicReserve(type, 200)).toEqual(
        organicsCloseTo(scaleOrganics(getSubstrateOrganicReserve(type, 100), 2))
      );
    }
  });

  it('comes out of the bag at the bag’s own composition', () => {
    for (const type of SUBSTRATES) {
      const reserve = getSubstrateOrganicReserve(type, 100);
      expect(reserve).toEqual(organicsCloseTo(portion(SUBSTRATE_ORGANIC_COMPOSITION, reserve.grams)));
    }
  });
});

describe('replaceSubstrate', () => {
  const spent: Substrate = {
    type: 'aqua_soil',
    organicReserve: atRecipe(0.4, DEFAULT_CONFIG),
    khReserve: 10,
    nutrients: { nitrate: 50, phosphate: 5, potassium: 20, iron: 1 },
  };

  it('returns the same bed when the type does not change', () => {
    expect(replaceSubstrate(spent, 'aqua_soil', 100)).toBe(spent);
  });

  it('lays a full fresh reserve when the type changes', () => {
    expect(replaceSubstrate(spent, 'gravel', 100)).toEqual(freshSubstrate('gravel', 100));
  });

  it('empties the reserve when the bed is taken out', () => {
    expect(replaceSubstrate(spent, 'none', 100).organicReserve).toEqual(NO_ORGANICS);
  });

  it('re-mints the same type only by way of another type', () => {
    const stripped = replaceSubstrate(spent, 'none', 100);
    const relaid = replaceSubstrate(stripped, 'aqua_soil', 100);

    expect(relaid).toEqual(freshSubstrate('aqua_soil', 100));
    expect(relaid.organicReserve.grams).toBeGreaterThan(spent.organicReserve.grams);
    expect(relaid.khReserve).toBeGreaterThan(spent.khReserve);
    expect(relaid.nutrients.nitrate).toBeGreaterThan(spent.nutrients.nitrate);
  });

  it('cannot be used to top a bed up by re-selecting it', () => {
    let substrate: Substrate = spent;
    for (let attempt = 0; attempt < 10; attempt++) {
      substrate = replaceSubstrate(substrate, 'aqua_soil', 100);
    }

    expect(substrate.organicReserve).toBe(spent.organicReserve);
  });
});

describe('substrateUpdate', () => {
  function soilTank(): SimulationState {
    return createSimulation({ tankCapacity: 100, substrate: { type: 'aqua_soil' } });
  }

  it('leaves the organics alone: what the bed holds rots where it lies', () => {
    const state = produce(soilTank(), (draft) => {
      draft.resources.waste = portion(LEAN, 2);
    });
    const { state: next, effects } = substrateUpdate(state);

    expect(effects.some((effect) => ['food', 'waste', 'mulm'].includes(effect.resource))).toBe(false);
    expect(next.equipment.substrate.organicReserve).toBe(state.equipment.substrate.organicReserve);
  });

  it('does nothing at all on a bare bottom', () => {
    const state = createSimulation({ tankCapacity: 100 });
    const result = substrateUpdate(state);

    expect(result.effects).toEqual([]);
    expect(result.state).toBe(state);
  });

  it('leaks the bed’s nutrients into the water, mg for mg', () => {
    const state = soilTank();
    const { state: next, effects } = substrateUpdate(state, waterChemistryDefaults, nutrientsDefaults);
    const leaked = calculateBedLeak(state.equipment.substrate.nutrients, nutrientsDefaults);

    for (const n of NUTRIENTS) {
      const moved = (source: string): number =>
        sum(effects.flatMap((effect) => (effect.resource === n && effect.source === source ? [deltaOf(effect)] : [])));
      expect(moved('substrate-leak')).toBe(leaked[n]);
      expect(next.equipment.substrate.nutrients[n]).toBeCloseTo(
        state.equipment.substrate.nutrients[n] - moved('substrate-leak') - moved('substrate-binding'),
        12
      );
    }
    for (const n of ['nitrate', 'potassium'] as const) expect(leaked[n]).toBeGreaterThan(0);
  });

  it('leaks nothing once the store is empty', () => {
    const spent = produce(soilTank(), (draft) => {
      for (const n of NUTRIENTS) draft.equipment.substrate.nutrients[n] = 0;
    });

    expect(substrateUpdate(spent).effects.some((effect) => effect.source === 'substrate-leak')).toBe(false);
  });
});

describe('getSubstrateNutrients', () => {
  it('charges only aqua soil, scaled with the tank', () => {
    for (const type of ['none', 'sand', 'gravel'] as const) {
      for (const n of NUTRIENTS) expect(getSubstrateNutrients(type, 100)[n]).toBe(0);
    }
    for (const n of NUTRIENTS) {
      expect(getSubstrateNutrients('aqua_soil', 100)[n]).toBeGreaterThan(0);
      expect(getSubstrateNutrients('aqua_soil', 200)[n]).toBeCloseTo(2 * getSubstrateNutrients('aqua_soil', 100)[n], 10);
    }
  });
});

describe('calculateBedLeak', () => {
  it('is a share of what the bed holds, so the leak tapers as it empties', () => {
    const full = getSubstrateNutrients('aqua_soil', 100);
    const half = mapNutrients((n) => full[n] / 2);
    for (const n of ['nitrate', 'potassium'] as const) {
      expect(calculateBedLeak(full)[n]).toBeCloseTo(full[n] * nutrientsDefaults.bedLeakRate, 12);
      expect(calculateBedLeak(half)[n]).toBeCloseTo(calculateBedLeak(full)[n] / 2, 12);
    }
  });

  it('is none of its phosphate, which only its sites give back, nor of its iron, which only airless water dissolves', () => {
    const leaked = calculateBedLeak(getSubstrateNutrients('aqua_soil', 100));
    expect(leaked.phosphate).toBe(0);
    expect(leaked.iron).toBe(0);
    const rusted = (oxygen: number): number => {
      const state = produce(createSimulation({ tankCapacity: 100, substrate: { type: 'gravel' } }), (draft) => {
        draft.equipment.substrate.nutrients.iron = 100;
        draft.resources.oxygen = oxygen;
      });
      return 100 - substrateUpdate(state).state.equipment.substrate.nutrients.iron;
    };
    expect(rusted(1e9)).toBeCloseTo(0, 6);
    expect(rusted(0)).toBeCloseTo(-calculateIronRusted({ iron: 0, oxygen: 0 }, 100), 12);
  });
});

describe('getSubstrateKhReserve', () => {
  it('gives only aqua soil a buffer, scaled with the tank', () => {
    for (const type of ['none', 'sand', 'gravel'] as const) {
      expect(getSubstrateKhReserve(type, 100)).toBe(0);
    }
    expect(getSubstrateKhReserve('aqua_soil', 200)).toBeCloseTo(2 * getSubstrateKhReserve('aqua_soil', 100), 10);
  });
});

describe('calculateSoilExchange', () => {
  const fresh = freshSubstrate('aqua_soil', 100);
  const loaded = (share: number): Substrate => ({ ...fresh, khReserve: fresh.khReserve * (1 - share) });
  const hardness = (kh: number, gh = kh): Pick<Resources, 'kh' | 'gh' | 'water'> => ({
    kh: getKhMass(kh, 100),
    gh: getKhMass(gh, 100),
    water: 100,
  });

  it('takes from a fresh bed’s water all but in proportion to what it holds', () => {
    expect(calculateSoilExchange(hardness(2), fresh, 100)).toBeGreaterThan(0);
    const twice = calculateSoilExchange(hardness(4), fresh, 100) / calculateSoilExchange(hardness(2), fresh, 100);
    expect(twice).toBeGreaterThan(1.99);
    expect(twice).toBeLessThan(2);
  });

  it('is limited by whichever hardness runs short', () => {
    expect(calculateSoilExchange(hardness(8, 2), fresh, 100)).toBe(calculateSoilExchange(hardness(2), fresh, 100));
    expect(calculateSoilExchange(hardness(2, 8), fresh, 100)).toBe(calculateSoilExchange(hardness(2), fresh, 100));
  });

  it('reverses across its equilibrium, which a half-loaded bed holds at the tunable', () => {
    const half = loaded(0.5);
    const { aquaSoilHalfLoadHardness: equilibrium } = waterChemistryDefaults;
    expect(calculateSoilExchange(hardness(equilibrium), half, 100)).toBeCloseTo(0, 10);
    expect(calculateSoilExchange(hardness(equilibrium + 1), half, 100)).toBeGreaterThan(0);
    expect(calculateSoilExchange(hardness(equilibrium - 1), half, 100)).toBeLessThan(0);
  });

  it('takes nothing more once its sites are full', () => {
    expect(calculateSoilExchange(hardness(20), loaded(1), 100)).toBeLessThan(0);
  });

  it('gives back only what it has taken, however acid the water', () => {
    expect(calculateSoilExchange(hardness(0), fresh, 100)).toBeCloseTo(0, 12);
    expect(calculateSoilExchange(hardness(-2, 5), fresh, 100)).toBeCloseTo(0, 12);
    const twice = calculateSoilExchange(hardness(0), loaded(0.4), 100) / calculateSoilExchange(hardness(0), loaded(0.2), 100);
    expect(twice).toBeGreaterThan(1.99);
    expect(twice).toBeLessThan(2.05);
  });

  it('exchanges nothing over an inert bed', () => {
    for (const type of ['none', 'sand', 'gravel'] as const) {
      expect(calculateSoilExchange(hardness(4), freshSubstrate(type, 100), 100)).toBe(0);
    }
  });
});

describe('substrateUpdate on alkalinity', () => {
  const soilTank = (): SimulationState =>
    createSimulation({ tankCapacity: 100, tapKh: 4, substrate: { type: 'aqua_soil' } });

  it('moves the KH it takes out of the water into the bed’s spent reserve', () => {
    const state = soilTank();
    const { state: next, effects } = substrateUpdate(state);
    const kh = effects.filter((effect) => effect.resource === 'kh');

    expect(kh).toHaveLength(1);
    expect(deltaOf(kh[0])).toBeLessThan(0);
    expect(next.equipment.substrate.khReserve).toBeCloseTo(
      state.equipment.substrate.khReserve + deltaOf(kh[0]),
      10
    );
  });

  it('exchanges GH for the KH it spends, mg for mg', () => {
    const { effects } = substrateUpdate(soilTank());
    const kh = effects.find((effect) => effect.resource === 'kh')!;
    const gh = effects.find((effect) => effect.resource === 'gh')!;

    expect(gh.delta).toBe(kh.delta);
  });

  it('settles soft water above zero, every mg it took still in the bed', () => {
    const start = createSimulation({ tankCapacity: 100, tapKh: 4, tapGh: 3, substrate: { type: 'aqua_soil' } });
    let state = start;
    for (let hour = 0; hour < 24 * 60; hour++) {
      const { state: next, effects } = substrateUpdate(state);
      state = produce(next, (draft) => {
        for (const effect of effects) {
          if (effect.resource === 'kh' || effect.resource === 'gh') draft.resources[effect.resource] += deltaOf(effect);
        }
      });
    }

    const took = start.equipment.substrate.khReserve - state.equipment.substrate.khReserve;
    expect(took).toBeGreaterThan(0);
    expect(state.resources.gh).toBeGreaterThan(0);
    expect(state.resources.gh).toBeCloseTo(start.resources.gh - took, 6);
    expect(state.resources.kh).toBeCloseTo(start.resources.kh - took, 6);
    expect(calculateSoilExchange(state.resources, state.equipment.substrate, 100)).toBeCloseTo(0, 3);
  });

  it('wears out: a bed changed on hard water ends up holding the tap’s hardness', () => {
    const tap = getKhMass(6, 100);
    const { substrate: bed } = soilTank().equipment;
    let khReserve = bed.khReserve;
    const weekly: number[] = [];
    for (let week = 0; week < 200; week++) {
      let held = tap;
      for (let hour = 0; hour < 24 * 7; hour++) {
        const taken = calculateSoilExchange({ kh: held, gh: held, water: 100 }, { ...bed, khReserve }, 100);
        held -= taken;
        khReserve -= taken;
      }
      weekly.push(held);
    }
    expect(weekly[0]).toBeLessThan(weekly.at(-1)!);
    expect(weekly.at(-1)).toBeCloseTo(tap, 0);
    expect(khReserve).toBeGreaterThan(0);
  });

  it('takes nothing from a drained tank', () => {
    const drained = produce(soilTank(), (draft) => {
      draft.resources.water = 0;
    });
    expect(substrateUpdate(drained).effects.some((effect) => effect.resource === 'kh')).toBe(false);
  });
});

describe('bedExchange', () => {
  it('never takes more than the water holds nor gives more than the bed does, however few its sites or fast its pace', () => {
    for (const sites of [0, 1e-9, 1, 1e6]) {
      for (const rate of [0.01, 1, 1e6]) {
        for (const [dissolved, held] of [[0, 0], [0, 50], [50, 0], [50, 500]] as const) {
          const taken = bedExchange({ dissolved, held, sites, halfLoad: 10 }, rate);
          expect(taken).toBeLessThanOrEqual(dissolved + 1e-9);
          expect(taken).toBeGreaterThanOrEqual(-held - 1e-9);
        }
      }
    }
  });

  it('comes to rest where Langmuir has it, from either side', () => {
    for (const [dissolved, held] of [[100, 0], [0, 100]] as const) {
      let water = dissolved;
      for (let hour = 0; hour < 20000; hour++) water -= bedExchange({ dissolved: water, held: dissolved + held - water, sites: 80, halfLoad: 20 }, 0.05);
      const bound = dissolved + held - water;
      expect(bound).toBeCloseTo((80 * water) / (20 + water), 6);
    }
  });
});

describe('calculatePhosphateExchange', () => {
  const water = { phosphate: 200, water: 100 };

  it('is taken up most by soil, less by sand and gravel, and not by a floor with nothing on it', () => {
    const [soil, sand, gravel, none] = (['aqua_soil', 'sand', 'gravel', 'none'] as const).map((type) =>
      calculatePhosphateExchange(water, { type, nutrients: ZERO_NUTRIENTS }, 100)
    ) as [number, number, number, number];
    expect(soil).toBeGreaterThan(sand);
    expect(sand).toBeGreaterThan(gravel);
    expect(gravel).toBeGreaterThan(0);
    expect(none).toBe(0);
  });

  it('finds more sites the more iron has rusted into the bed, and loses them with it', () => {
    const over = (iron: number): number =>
      calculatePhosphateExchange(water, { type: 'gravel', nutrients: { ...ZERO_NUTRIENTS, iron, phosphate: 450 } }, 100);
    expect(over(1000)).toBeGreaterThan(over(0));
    expect(over(0)).toBeLessThan(0);
  });
});

describe('calculateIronRusted', () => {
  it('drops iron out of airy water, and gives the bed’s back as the oxygen goes', () => {
    expect(calculateIronRusted({ iron: 10, oxygen: 8 }, 0)).toBeGreaterThan(0);
    expect(calculateIronRusted({ iron: 10, oxygen: 0 }, 0)).toBeCloseTo(0, 12);
    const given = [8, 1, 0.1, 0].map((oxygen) => -calculateIronRusted({ iron: 0, oxygen }, 100));
    expect(given.every((mg, i) => mg > 0 && (i === 0 || mg > given[i - 1]!))).toBe(true);
  });
});
