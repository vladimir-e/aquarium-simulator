import { afterAll, beforeAll, describe, it, expect } from 'vitest';
import { ofFood } from '../../simulation/tests/organics.js';
import { withPh } from '../../simulation/tests/resources.js';
import { bloomAt } from '../../simulation/tests/blooms.js';
import { bloomParams } from '../../simulation/flora/params.js';
import { produce } from 'immer';
import {
  bacteriaReadout,
  bacteriaSummary,
  biofilterColonisation,
  colonyCount,
  projectNitritePeak,
  type BacteriaReadout,
  type CycleProjection,
} from './bacteria';
import { DEFAULT_CONFIG, nitrogenCycleDefaults } from '../../simulation/config/index.js';
import {
  NH3_TO_NO2_MASS_RATIO,
  NO2_TO_NO3_MASS_RATIO,
  NO3_TO_NH3_MASS_RATIO,
} from '../../simulation/core/chemistry.js';
import {
  ALGAE,
  ALGAE_KINDS,
  applyAction,
  mapKinds,
  createSimulation,
  tick,
  type Resources,
  type SimulationState,
} from '../../simulation/index.js';
import { getMassFromPpm, getPpm } from '../../simulation/resources/index.js';
import { aobCapacity } from '../../simulation/systems/index.js';
import { monodFactor } from '../../simulation/core/kinetics.js';
import type { SubstrateType } from '../../simulation/equipment/substrate.js';
import type { HardscapeType } from '../../simulation/equipment/hardscape.js';
import { readHourAhead } from './ahead.js';

const config = DEFAULT_CONFIG;

function readBiofilter(state: SimulationState): BacteriaReadout {
  return bacteriaReadout(state, config, readHourAhead(state, config));
}

function projectPeak(state: SimulationState): CycleProjection | null {
  return projectNitritePeak(state, config, readHourAhead(state, config));
}

const perCm2 = nitrogenCycleDefaults.bacteriaPerCm2;
const RNG_SEED = 2026;

function resources(aob: number, nob: number, surface: number): Resources {
  return { aob, nob, surface } as Resources;
}

function tank(): SimulationState {
  return createSimulation({ tankCapacity: 200 }, undefined, RNG_SEED);
}

interface BedTank {
  type?: SubstrateType;
  ato?: boolean;
  lit?: boolean;
  scape?: HardscapeType[];
  tapKh?: number;
}

function bedTank({ type = 'gravel', ato = false, lit = true, scape = [], tapKh }: BedTank = {}): SimulationState {
  return createSimulation(
    {
      tankCapacity: 200,
      tapKh,
      substrate: { type },
      hardscape: { items: scape.map((piece, i) => ({ id: `${piece}-${i}`, type: piece })) },
      ato: { enabled: ato },
      light: { enabled: lit },
    },
    undefined,
    RNG_SEED
  );
}

function colonised(
  state: SimulationState,
  { aob, nob, ammonia = 0, nitrite = 0 }: { aob: number; nob: number; ammonia?: number; nitrite?: number }
): SimulationState {
  const ceiling = state.resources.surface * perCm2;
  return produce(state, (draft) => {
    draft.resources.aob = aob * ceiling;
    draft.resources.nob = nob * ceiling;
    draft.resources.ammonia = getMassFromPpm(ammonia, draft.resources.water);
    draft.resources.nitrite = getMassFromPpm(nitrite, draft.resources.water);
  });
}

function stocked(): SimulationState {
  let state = tank();
  for (let i = 0; i < 6; i++) {
    state = applyAction(state, { type: 'addFish', species: 'neon_tetra' }).state;
  }
  return applyAction(state, { type: 'feed', amount: 0.5 }).state;
}

const TRACE_FREE_AMMONIA_PPM = 0.003;

/**
 * A stocked tank read at zero toxins, its AOB sized so that what they clear
 * while holding ammonia at trace is `share` of what arrives each hour.
 */
function aobClearingAtTrace(share: number): SimulationState {
  const base = colonised(stocked(), { aob: 0, nob: 0.5 });
  const { rates } = readBiofilter(base);
  const arriving = rates.wasteToAmmonia + rates.gillsToAmmonia + rates.foodToAmmonia;
  const r = base.resources;
  const perUnit =
    getPpm(aobCapacity(1, r.temperature, r.oxygen), r.water) *
    monodFactor(TRACE_FREE_AMMONIA_PPM, nitrogenCycleDefaults.aobAmmoniaHalfSaturation);
  return produce(base, (draft) => {
    draft.resources.aob = (share * arriving) / perUnit;
  });
}

function engineNitrite(state: SimulationState): { produced: number; cleared: number } {
  const next = tick(state, config);
  const water = state.resources.water;
  const cleared =
    (next.resources.nitrate - state.resources.nitrate) / NO2_TO_NO3_MASS_RATIO / water;
  return {
    produced: (next.resources.nitrite - state.resources.nitrite) / water + cleared,
    cleared,
  };
}

function enginePeak(state: SimulationState): Pick<CycleProjection, 'hours' | 'ppm'> {
  let running = state;
  let ppm = 0;
  let hours = 0;
  for (let hour = 1; hour <= 24 * 180; hour++) {
    running = tick(running, config);
    const now = running.resources.nitrite / running.resources.water;
    if (now > ppm) {
      ppm = now;
      hours = hour;
    } else if (hours > 0 && now < ppm * 0.9) {
      break;
    }
  }
  return { hours, ppm };
}

describe('biofilterColonisation', () => {
  it('reads both colonies against their combined ceiling', () => {
    const ceiling = 1000 * perCm2;
    expect(biofilterColonisation(resources(ceiling, ceiling, 1000), nitrogenCycleDefaults)).toBe(100);
    expect(biofilterColonisation(resources(ceiling, 0, 1000), nitrogenCycleDefaults)).toBe(50);
  });

  it('is zero on a tank with no colonisable surface', () => {
    expect(biofilterColonisation(resources(0, 0, 0), nitrogenCycleDefaults)).toBe(0);
  });

  it('clamps a colony that overshoots its ceiling', () => {
    const ceiling = 1000 * perCm2;
    expect(biofilterColonisation(resources(ceiling * 4, ceiling, 1000), nitrogenCycleDefaults)).toBe(100);
  });
});

describe('colonyCount', () => {
  it('reads a population in cells whatever its order of magnitude', () => {
    expect(colonyCount(0)).toBe('0');
    expect(colonyCount(0.648)).toBe('648.0 k');
    expect(colonyCount(1)).toBe('1.0 M');
    expect(colonyCount(1e3)).toBe('1.0 G');
    expect(colonyCount(1e6)).toBe('1.0 T');
  });

  it('carries a rounded figure to the next prefix instead of overflowing this one', () => {
    expect(colonyCount(999_999)).toBe('1.0 T');
    expect(colonyCount(999_900)).toBe('999.9 G');
  });
});

describe('bacteriaReadout', () => {
  it('measures each colony against its own ceiling, not the combined one', () => {
    const state = colonised(tank(), { aob: 1, nob: 0.5 });
    const readout = readBiofilter(state);

    expect(readout.aob.ceiling).toBeCloseTo(state.resources.surface * perCm2, 6);
    expect(readout.aob.pct).toBeCloseTo(100, 6);
    expect(readout.nob.pct).toBeCloseTo(50, 6);
    expect(readout.colonisation).toBeCloseTo(75, 6);
    expect(readout.surface).toBe(state.resources.surface);
  });

  it('calls a fresh tank uncycled and a seeded-cycled one cycled', () => {
    expect(readBiofilter(tank()).cycled).toBe(false);
    expect(
      readBiofilter(createSimulation({ tankCapacity: 200 }, { bacteria: 'cycled' })).cycled
    ).toBe(true);
  });

  it('withholds it while nitrite stands, however big the colonies', () => {
    const peak = colonised(tank(), { aob: 1, nob: 1, nitrite: 5 });
    expect(readBiofilter(peak).cycled).toBe(false);
  });

  it('judges ammonia on its free share, so acid water is cycled on a total that alkaline water is not', () => {
    const at = (ph: number): BacteriaReadout => {
      const rested = colonised(tank(), { aob: 0.5, nob: 0.5, ammonia: 0.44 });
      return readBiofilter({ ...rested, resources: withPh(rested.resources, { ph }) });
    };

    expect(at(6.5).atTrace).toBe(true);
    expect(at(6.5).cycled).toBe(true);
    expect(at(8).atTrace).toBe(false);
    expect(at(8).cycled).toBe(false);
  });

  it('withholds it from colonies too small to hold a feeding, and says so', () => {
    const faded = colonised(tank(), { aob: 1e-9, nob: 1e-9 });
    const readout = readBiofilter(faded);

    expect(readout.atTrace).toBe(true);
    expect(readout.cycled).toBe(false);
    expect(bacteriaSummary(readout, null)).toBe(
      `Both toxins are at trace, on colonies too small to hold a feeding — ${Math.round(readout.colonisation)}\u00a0% of the biofilm this tank offers.`
    );
  });

  it('withholds it from a colony whose ceiling covers the load only with ammonia past trace', () => {
    const under = aobClearingAtTrace(0.5);
    const readout = readBiofilter(under);
    const throughput = getPpm(
      aobCapacity(under.resources.aob, under.resources.temperature, under.resources.oxygen),
      under.resources.water
    );

    expect(readout.atTrace).toBe(true);
    expect(throughput).toBeGreaterThan(readout.rates.wasteToAmmonia + readout.rates.gillsToAmmonia);
    expect(readout.cycled).toBe(false);
    expect(readBiofilter(aobClearingAtTrace(1.5)).cycled).toBe(true);
  });

  it('reads the colony’s load net of what the flora take, down to none where they take it all', () => {
    const state = produce(aobClearingAtTrace(0.5), (draft) => {
      draft.resources.ammonia = getMassFromPpm(0.05, draft.resources.water);
    });
    const ahead = readHourAhead(state, config);
    const { rates } = bacteriaReadout(state, config, ahead);
    const arriving = getMassFromPpm(
      rates.wasteToAmmonia + rates.gillsToAmmonia + rates.foodToAmmonia,
      state.resources.water
    );
    const withFlora = (share: number): BacteriaReadout =>
      bacteriaReadout(state, config, {
        ...ahead,
        waterUptake: { ...ahead.waterUptake, ammonia: share * arriving },
        algae: mapKinds((kind) => ({ ...ahead.algae[kind], waterUptake: { ...ahead.algae[kind].waterUptake, ammonia: 0 } })),
      });

    expect(withFlora(0).cycled).toBe(false);
    expect(withFlora(0.4).cycled).toBe(false);
    expect(withFlora(0.6).cycled).toBe(true);
    expect(2 * arriving).toBeLessThan(state.resources.ammonia);
    expect(withFlora(2).cycled).toBe(true);
  });

  it('reports no conversion at all on a tank with nothing in it', () => {
    const { rates } = readBiofilter(tank());
    expect(rates.wasteToAmmonia).toBe(0);
    expect(rates.gillsToAmmonia).toBe(0);
    expect(rates.ammoniaToNitrite).toBe(0);
    expect(rates.netNitrite).toBe(0);
  });

  it('charges the ammonia the AOB take out against the nitrite they make of it', () => {
    const { rates } = readBiofilter(colonised(stocked(), { aob: 1, nob: 1, ammonia: 0.5 }));

    expect(rates.ammoniaOxidised).toBeGreaterThan(0);
    expect(rates.ammoniaToNitrite).toBeCloseTo(rates.ammoniaOxidised * NH3_TO_NO2_MASS_RATIO, 12);
    expect(rates.netNitrite).toBeCloseTo(rates.ammoniaToNitrite - rates.nitriteToNitrate, 12);
  });

  it('separates gill excretion from rotting waste', () => {
    expect(readBiofilter(stocked()).rates.gillsToAmmonia).toBeGreaterThan(0);
  });

  it('nets ammonia the way the next tick moves it, rotting food and all', () => {
    const overfed = produce(createSimulation({ tankCapacity: 100 }, undefined, RNG_SEED), (draft) => {
      draft.resources.food = ofFood(2);
    });
    const { rates } = readBiofilter(overfed);
    const moved =
      (tick(overfed, config).resources.ammonia - overfed.resources.ammonia) /
      overfed.resources.water;

    expect(rates.foodToAmmonia).toBeGreaterThan(0);
    expect(rates.netAmmonia).toBeCloseTo(moved, 4);
  });

  it('nets ammonia and reads the blooms’ uptake the way the next tick moves them while they feed', () => {
    const blooming = produce(tank(), (draft) => {
      for (const kind of ALGAE_KINDS) draft.algae[kind] = bloomAt(draft, kind, 40);
      draft.resources.ammonia = getMassFromPpm(0.3, draft.resources.water);
      draft.resources.nitrate = 0;
      draft.resources.phosphate = getMassFromPpm(1, draft.resources.water);
      draft.resources.potassium = getMassFromPpm(10, draft.resources.water);
      draft.resources.iron = getMassFromPpm(0.2, draft.resources.water);
    });
    const { rates } = readBiofilter(blooming);
    const next = tick(blooming, config);
    const water = blooming.resources.water;
    const bloomNitrogen = (state: SimulationState): number =>
      ALGAE_KINDS.reduce((sum, kind) => {
        const { budget } = state.algae[kind];
        return sum + bloomParams(kind, config.plants).qMin.nitrate * budget.structure + budget.stores.nitrate;
      }, 0);
    const ammoniaTaken = (bloomNitrogen(next) - bloomNitrogen(blooming)) * NO3_TO_NH3_MASS_RATIO;
    const moved = (next.resources.ammonia - blooming.resources.ammonia) / water;

    expect(rates.algaeAmmoniaUptake).toBeGreaterThan(0);
    expect(rates.algaeAmmoniaUptake / getPpm(ammoniaTaken, water)).toBeCloseTo(1, 6);
    expect(Math.abs(rates.netAmmonia - moved)).toBeLessThan(0.01 * rates.algaeAmmoniaUptake);
  });

  it('nets nitrite the way the next tick moves it, climbing and falling', () => {
    const climbing = colonised(stocked(), { aob: 0.5, nob: 0.001, ammonia: 1 });
    const falling = colonised(stocked(), { aob: 0.001, nob: 0.5, nitrite: 1 });

    for (const state of [climbing, falling]) {
      const { rates } = readBiofilter(state);
      const engine = engineNitrite(state);
      const moved =
        (tick(state, config).resources.nitrite - state.resources.nitrite) / state.resources.water;

      expect(rates.ammoniaToNitrite).toBeCloseTo(engine.produced, 4);
      expect(rates.nitriteToNitrate).toBeCloseTo(engine.cleared, 4);
      expect(rates.netNitrite).toBeCloseTo(moved, 4);
    }
    expect(readBiofilter(climbing).rates.netNitrite).toBeGreaterThan(0);
    expect(readBiofilter(falling).rates.netNitrite).toBeLessThan(0);
  });
});

describe('projectNitritePeak', () => {
  describe('against the engine, with no spores to feed beside the chain', () => {
    const rates = mapKinds((kind) => ALGAE[kind].sporeRate);
    beforeAll(() => {
      for (const kind of ALGAE_KINDS) ALGAE[kind].sporeRate = 0;
    });
    afterAll(() => {
      for (const kind of ALGAE_KINDS) ALGAE[kind].sporeRate = rates[kind];
    });

    const tanks: [string, Parameters<typeof bedTank>[0]][] = [
      ['a gravel bed', {}],
      ['a soil bed', { type: 'aqua_soil' }],
      ['soil under an ATO on the tap’s KH', { type: 'aqua_soil', ato: true }],
      ['calcite in soft water', { scape: ['calcite_rock'], tapKh: 1 }],
      ['driftwood in soft water', { scape: ['driftwood', 'driftwood'], tapKh: 1 }],
    ];

    it.each(tanks)('finds the peak the engine reaches over %s, its gases held where they stand', (_, options) => {
      const state = bedTank({ ...options, lit: false });
      const projection = projectPeak(state)!;
      const engine = enginePeak(state);

      expect(projection.feeders).toEqual([]);
      expect(Math.abs(projection.hours - engine.hours) / engine.hours).toBeLessThan(0.05);
      expect(Math.abs(projection.ppm - engine.ppm) / engine.ppm).toBeLessThan(0.02);
    });
  });

  it('says when the peak comes', () => {
    const state = bedTank({ lit: false });
    const projection = projectPeak(state)!;
    expect(bacteriaSummary(readBiofilter(state), projection)).toContain(
      `The cycle alone peaks nitrite at ${projection.ppm.toFixed(2)} ppm in ${Math.round(projection.hours / 24)} d.`
    );
  });

  it('puts the peak later over a soil that strips the KH the colony needs', () => {
    const [soil, gravel] = (['aqua_soil', 'gravel'] as const).map((type) => projectPeak(bedTank({ type, lit: false })));
    expect(soil?.hours ?? Infinity).toBeGreaterThan(gravel!.hours);
  });

  it('names the flora that will shift the cycle’s peak wherever plants or a bloom can feed, without a direction', () => {
    const lit = bedTank();
    const projection = projectPeak(lit)!;

    expect(projection.feeders).toEqual(['algae']);
    expect(bacteriaSummary(readBiofilter(lit), projection)).toContain(
      `The cycle alone peaks nitrite at ${projection.ppm.toFixed(2)} ppm in ${Math.round(projection.hours / 24)} d; the algae here will shift it.`
    );

    const plantedDark = applyAction(bedTank({ lit: false }), { type: 'addPlant', species: 'anubias' }).state;
    expect(projectPeak(plantedDark)!.feeders).toEqual(['plants']);
    const plantedLit = applyAction(lit, { type: 'addPlant', species: 'anubias' }).state;
    expect(bacteriaSummary(readBiofilter(plantedLit), projectPeak(plantedLit))).toContain(
      'the plants and algae here will shift it.'
    );
  });

  it('counts a bloom in the dark as a feeder while its reserve can grow it', () => {
    for (const kind of ALGAE_KINDS) {
      const banked = produce(bedTank({ type: 'aqua_soil', lit: false }), (draft) => {
        draft.algae[kind] = bloomAt(draft, kind, 40);
        draft.resources.ammonia = getMassFromPpm(0.5, draft.resources.water);
      });
      const spent = produce(banked, (draft) => {
        draft.algae[kind].budget.reserve = 0;
      });

      expect(readHourAhead(banked, config).algae[kind].waterUptake.ammonia).toBeGreaterThan(0);
      expect(projectPeak(banked)!.feeders).toEqual(['algae']);
      expect(projectPeak(spent)!.feeders).toEqual([]);
    }
  });

  it('finds a lower peak once an ATO is holding the volume up', () => {
    expect(projectPeak(bedTank({ ato: true }))!.ppm).toBeLessThan(
      projectPeak(bedTank())!.ppm
    );
  });

  it('gives up rather than guessing when nothing is driving the cycle', () => {
    const bare = tank();
    expect(projectNitritePeak(bare, config, readHourAhead(bare, config), 24)).toBeNull();
  });

  it('cannot project a tank with no water or no surface', () => {
    const dry = tank();
    dry.resources.water = 0;
    expect(projectPeak(dry)).toBeNull();

    const bare = tank();
    bare.resources.surface = 0;
    expect(projectPeak(bare)).toBeNull();
  });
});

describe('bacteriaSummary', () => {
  it('reads a fresh tank as uncycled while its ammonia climbs, seeded colony and all', () => {
    let state = bedTank();
    for (let hour = 0; hour < 24 * 5; hour++) state = tick(state, config);
    const readout = readBiofilter(state);
    const summary = bacteriaSummary(readout, projectPeak(state));

    expect(readout.aob.count).toBeGreaterThan(0);
    expect(summary).toContain('Uncycled');
    expect(summary).toContain('The cycle alone peaks nitrite at');
  });

  it('keeps a cycled tank off the uncycled line while a feeding is still being worked down', () => {
    const readout = readBiofilter(aobClearingAtTrace(1.5));

    expect(readout.cycled).toBe(true);
    expect(readout.rates.netAmmonia).toBeGreaterThan(0);
    expect(bacteriaSummary(readout, null)).not.toContain('Uncycled');
  });

  it('blames the lagging colony while nitrite is climbing', () => {
    const readout = readBiofilter(colonised(stocked(), { aob: 0.5, nob: 0.001, ammonia: 1 }));
    const summary = bacteriaSummary(readout, { hours: 30, ppm: 2, feeders: [] });

    expect(summary).toContain('NOB trail AOB by');
    expect(summary).toContain('The cycle alone peaks nitrite at');
  });

  it('calls out the surface as the limit once both colonies have filled it', () => {
    const readout = readBiofilter(colonised(stocked(), { aob: 0.95, nob: 0.9, ammonia: 1 }));
    expect(bacteriaSummary(readout, null)).toContain('more load has nowhere to go');
  });

  it('reads a colony below its ceiling as room left rather than as a shortfall', () => {
    const summary = bacteriaSummary(
      readBiofilter(colonised(tank(), { aob: 0.5, nob: 0.5 })),
      null
    );
    expect(summary).toContain('clearing nitrite');
    expect(summary).toContain('50\u00a0% of the biofilm this tank offers');
  });
});
