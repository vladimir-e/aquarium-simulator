import { afterAll, beforeAll, describe, it, expect } from 'vitest';
import { ofFood } from '../../simulation/tests/organics.js';
import { withPh } from '../../simulation/tests/resources.js';
import { bloomAt } from '../../simulation/tests/blooms.js';
import { bloomParams } from '../../simulation/flora/params.js';
import { produce } from 'immer';
import {
  bacteriaReadout,
  bacteriaSummary,
  colonyCount,
  meanOverDay,
  projectNitritePeak,
  type BacteriaReadout,
  type CycleProjection,
} from './bacteria';
import { READINGS } from '../../readings/index.js';
import { DEFAULT_CONFIG, nitrogenCycleDefaults, withTunable } from '../../simulation/config/index.js';
import {
  NH3_TO_NO2_MASS_RATIO,
  NO2_TO_NO3_MASS_RATIO,
  NO3_TO_NH3_MASS_RATIO,
} from '../../simulation/core/chemistry.js';
import {
  ALGAE,
  ALGAE_KINDS,
  applyAction,
  colonisableSurface,
  mapKinds,
  createSimulation,
  tick,
  type SimulationState,
} from '../../simulation/index.js';
import { getMassFromPpm, getPpm, guildPopulation } from '../../simulation/resources/index.js';
import { colonyCapacity, colonyQuarters, nitrify } from '../../simulation/systems/index.js';
import { alertLines } from '../../simulation/livestock/tolerance.js';
import { runForward } from '../../keeper/index.js';
import { openPreset } from '../../presets/index.js';
import { monodFactor } from '../../simulation/core/kinetics.js';
import { portion } from '../../simulation/core/organics.js';
import { sum } from '../../simulation/core/sum.js';
import { FISH_COMPOSITION } from '../../simulation/systems/fish-body.js';
import { SUBSTRATE_ORGANIC_COMPOSITION, type SubstrateType } from '../../simulation/equipment/substrate.js';
import type { HardscapeType } from '../../simulation/equipment/hardscape.js';
import { readHourAhead, type HourAhead } from './ahead.js';

const config = DEFAULT_CONFIG;

function readBiofilter(state: SimulationState): BacteriaReadout {
  return bacteriaReadout(state, config, readHourAhead(state, config));
}

const noPeak = (): null => null;

function projectPeak(state: SimulationState): CycleProjection | null {
  return projectNitritePeak(state, config, readHourAhead(state, config));
}

const perCm2 = nitrogenCycleDefaults.bacteriaPerCm2;
const RNG_SEED = 2026;

function tank(): SimulationState {
  return createSimulation({ tankCapacity: 200 }, RNG_SEED);
}

interface BedTank {
  type?: SubstrateType;
  ato?: boolean;
  lit?: boolean;
  scape?: HardscapeType[];
  tapKh?: number;
}

/** Mulm on an inert bed, which comes out of the bag with none: something for the cycle to run on. */
const MULM_GRAMS = 2.6;

function bedTank({ type = 'gravel', ato = false, lit = true, scape = [], tapKh }: BedTank = {}): SimulationState {
  const fresh = createSimulation(
    {
      tankCapacity: 200,
      tapKh,
      substrate: { type },
      hardscape: { items: scape.map((piece, i) => ({ id: `${piece}-${i}`, type: piece })) },
      ato: { enabled: ato },
      light: { enabled: lit },
    },
    RNG_SEED
  );
  if (type === 'aqua_soil') return fresh;
  return produce(fresh, (draft) => void (draft.equipment.substrate.organicReserve = portion(SUBSTRATE_ORGANIC_COMPOSITION, MULM_GRAMS)));
}

/** Comammox at `aob` of their ceiling, Nitrosomonas at `starters` of it and NOB at `nob`. */
function colonised(
  state: SimulationState,
  { aob = 0, starters = 0, nob, ammonia = 0, nitrite = 0 }: { aob?: number; starters?: number; nob: number; ammonia?: number; nitrite?: number }
): SimulationState {
  const { surface, bed, media } = colonyQuarters(state);
  return produce(state, (draft) => {
    draft.resources.surfaceComammox = aob * surface.ceiling;
    draft.resources.surfaceNitrosomonas = starters * surface.ceiling;
    draft.resources.surfaceNob = nob * surface.ceiling;
    draft.resources.bedComammox = aob * bed.ceiling;
    draft.resources.bedNitrosomonas = starters * bed.ceiling;
    draft.resources.bedNob = nob * bed.ceiling;
    draft.resources.mediaComammox = aob * media.ceiling;
    draft.resources.mediaNitrosomonas = starters * media.ceiling;
    draft.resources.mediaNob = nob * media.ceiling;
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

/** NH₃ ppm that lands an hour, a standing meal by its mean over the day. */
const arrivingBy = (ahead: HourAhead, { rates }: Pick<BacteriaReadout, 'rates'>): number =>
  rates.wasteToAmmonia + rates.gillsToAmmonia + rates.foodToAmmonia * meanOverDay(ahead.rot.food);

/**
 * A stocked tank read at zero toxins, its AOB sized so that what they clear
 * while holding ammonia at its edge is `share` of what arrives an hour over the day. A sump's
 * media have room for all of them.
 */
function aobClearingAtEdge(share: number): SimulationState {
  const roomy = produce(stocked(), (draft) => void (draft.equipment.filter.type = 'sump'));
  const base = colonised(roomy, { aob: 0, nob: 0.9 });
  const arriving = arrivingBy(readHourAhead(base, config), readBiofilter(base));
  const r = base.resources;
  const perUnit =
    getPpm(colonyCapacity('comammox', 1, r.temperature, r.oxygen), r.water) *
    monodFactor(alertLines(base).ammonia, nitrogenCycleDefaults.comammox.halfSaturation);
  const mediaComammox = (share * arriving) / perUnit;
  expect(mediaComammox).toBeLessThanOrEqual(colonyQuarters(base).media.ceiling);
  return produce(base, (draft) => {
    draft.resources.mediaComammox = mediaComammox;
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

function enginePeak(state: SimulationState, config = DEFAULT_CONFIG): Pick<CycleProjection, 'hours' | 'ppm'> & { end: SimulationState } {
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
  return { hours, ppm, end: running };
}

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

    expect(readout.aob.ceiling).toBeCloseTo(colonisableSurface(state) * perCm2, 6);
    expect(readout.aob.pct).toBeCloseTo(100, 6);
    expect(readout.nob.pct).toBeCloseTo(50, 6);
    expect(readout.colonisation).toBeCloseTo(75, 6);
    expect(readout.surface).toBe(colonisableSurface(state));
    expect(readout.aob.onMedia).toBe(state.resources.mediaComammox);
  });

  it('calls a fresh tank uncycled and one with its colonies grown cycled', () => {
    expect(readBiofilter(tank()).cycled).toBe(false);
    expect(readBiofilter(colonised(tank(), { aob: 0.1, nob: 0.1 })).cycled).toBe(true);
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

    expect(at(6.5).underEdge).toBe(true);
    expect(at(6.5).cycled).toBe(true);
    expect(at(8).underEdge).toBe(false);
    expect(at(8).cycled).toBe(false);
  });

  it('withholds it from colonies too small to hold a feeding, and says so', () => {
    const faded = colonised(tank(), { aob: 1e-9, nob: 1e-9 });
    const readout = readBiofilter(faded);

    expect(readout.underEdge).toBe(true);
    expect(readout.cycled).toBe(false);
    expect(bacteriaSummary(readout, noPeak)).toContain('on colonies too small to hold a feeding');
  });

  it('withholds it from a colony whose ceiling covers the load only with ammonia past its edge', () => {
    const under = aobClearingAtEdge(0.5);
    const readout = readBiofilter(under);
    const throughput = getPpm(
      colonyCapacity('comammox', guildPopulation(under.resources, 'aob'), under.resources.temperature, under.resources.oxygen),
      under.resources.water
    );

    expect(readout.underEdge).toBe(true);
    expect(throughput).toBeGreaterThan(readout.rates.wasteToAmmonia + readout.rates.gillsToAmmonia);
    expect(readout.cycled).toBe(false);
    expect(readBiofilter(aobClearingAtEdge(1.5)).cycled).toBe(true);
  });

  it('withholds it from a colony big enough for the load on more than its habitat is delivered', () => {
    const fed = aobClearingAtEdge(3);
    const buried = produce(fed, (draft) => {
      draft.equipment.substrate.type = 'gravel';
      draft.resources.bedComammox = fed.resources.mediaComammox;
      draft.resources.mediaComammox = 0;
    });

    expect(readBiofilter(fed).cycled).toBe(true);
    expect(readBiofilter(buried).underEdge).toBe(true);
    expect(readBiofilter(buried).cycled).toBe(false);
  });

  it('reads the colony’s load net of what the flora take, down to none where they take it all', () => {
    const state = produce(aobClearingAtEdge(0.5), (draft) => {
      draft.resources.ammonia = getMassFromPpm(0.05, draft.resources.water);
      draft.resources.kh /= 4;
    });
    const ahead = readHourAhead(state, config);
    const arriving = getMassFromPpm(arrivingBy(ahead, bacteriaReadout(state, config, ahead)), state.resources.water);
    const withFlora = (share: number): BacteriaReadout =>
      bacteriaReadout(state, config, {
        ...ahead,
        waterUptake: { ...ahead.waterUptake, ammonia: share * arriving },
        algae: mapKinds((kind) => ({ ...ahead.algae[kind], waterUptake: { ...ahead.algae[kind].waterUptake, ammonia: 0 } })),
      });

    expect(withFlora(0).holds.aob).toBe(false);
    expect(withFlora(0.4).holds.aob).toBe(false);
    expect(withFlora(0.6).holds.aob).toBe(true);
    expect(2 * arriving).toBeLessThan(state.resources.ammonia);
    expect(withFlora(2).holds.aob).toBe(true);
  });

  describe('on the two kinds of ammonia oxidiser', () => {
    /** Where nitrite comes to rest, ppm, on these colonies held as they are under the load the readout judges them on. */
    const nitriteAtRest = (state: SimulationState): number => {
      const ahead = readHourAhead(state, config);
      const { water, temperature } = state.resources;
      const load = getMassFromPpm(arrivingBy(ahead, bacteriaReadout(state, config, ahead)), water) - ahead.waterUptake.ammonia - sum(ALGAE_KINDS.map((kind) => ahead.algae[kind].waterUptake.ammonia));
      const quarters = colonyQuarters(state);
      let [ammonia, nitrite] = [0, 0];
      for (let hour = 0; hour < 24 * 120; hour++) {
        ammonia += load;
        const chain = nitrify({ ammonia, nitrite, water, temperature, ph: ahead.ph }, state.resources, quarters, ahead.oxygen);
        ammonia -= chain.ammoniaConsumed;
        nitrite += chain.nitriteProduced - chain.nitriteConsumed;
      }
      return getPpm(nitrite, water);
    };

    it('withholds the word from a Nitrosomonas-led colony whose nitrite rests over its line, and gives it to one whose rests under', () => {
      const verdicts = [0.03, 0.04, 0.045, 0.05, 0.055, 0.08].map((nob) => {
        const state = colonised(stocked(), { starters: 0.5, nob });
        const readout = readBiofilter(state);
        expect(readout.underEdge && readout.holds.aob).toBe(true);
        return { cycled: readout.cycled, rests: nitriteAtRest(state) < alertLines(state).nitrite };
      });
      expect(verdicts.map(({ cycled }) => cycled)).toEqual(verdicts.map(({ rests }) => rests));
      expect(new Set(verdicts.map(({ rests }) => rests)).size).toBe(2);
    });

    it('gives it to comammox alone, which clear their own nitrite, while they hold the load', () => {
      const state = colonised(stocked(), { aob: 0.2, nob: 0 });
      const readout = readBiofilter(state);
      expect(nitriteAtRest(state)).toBeLessThan(alertLines(state).nitrite);
      expect(readout.turnsOver.nob).toBe(true);
      expect(readout.cycled).toBe(true);
      expect(readBiofilter(colonised(stocked(), { starters: 0.2, nob: 0 })).cycled).toBe(false);
    });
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
    const overfed = produce(createSimulation({ tankCapacity: 100 }, RNG_SEED), (draft) => {
      draft.resources.food = ofFood(2);
    });
    const { rates } = readBiofilter(overfed);
    const moved =
      (tick(overfed, config).resources.ammonia - overfed.resources.ammonia) /
      overfed.resources.water;

    expect(rates.foodToAmmonia).toBeGreaterThan(0);
    expect(rates.netAmmonia / moved).toBeCloseTo(1, 2);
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
    const { algae } = readHourAhead(blooming, config);
    const sunk = ALGAE_KINDS.reduce((sum, kind) => sum + algae[kind].settled.nutrients.nitrate, 0);
    const ammoniaTaken = (bloomNitrogen(next) + sunk - bloomNitrogen(blooming)) * NO3_TO_NH3_MASS_RATIO;
    const moved = (next.resources.ammonia - blooming.resources.ammonia) / water;

    expect(rates.algaeAmmoniaUptake).toBeGreaterThan(0);
    expect(rates.algaeAmmoniaUptake / getPpm(ammoniaTaken, water)).toBeCloseTo(1, 6);
    expect(Math.abs(rates.netAmmonia - moved)).toBeLessThan(0.01 * rates.algaeAmmoniaUptake);
  });

  it('nets nitrite the way the next tick moves it, climbing and falling', () => {
    const climbing = colonised(stocked(), { starters: 0.5, nob: 0.001, ammonia: 1 });
    const falling = colonised(stocked(), { aob: 0.001, nob: 0.5, nitrite: 1 });

    for (const state of [climbing, falling]) {
      const { rates } = readBiofilter(state);
      const engine = engineNitrite(state);
      const moved =
        (tick(state, config).resources.nitrite - state.resources.nitrite) / state.resources.water;

      expect(rates.ammoniaToNitrite / engine.produced).toBeCloseTo(1, 2);
      expect(rates.nitriteToNitrate / engine.cleared).toBeCloseTo(1, 2);
      expect(rates.netNitrite / moved).toBeCloseTo(1, 2);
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
      expect(Math.abs(projection.hours - engine.hours) / engine.hours).toBeLessThan(0.06);
      expect(Math.abs(projection.ppm - engine.ppm) / engine.ppm).toBeLessThan(0.025);
    });

    it.each([
      ['stays clean', 0, 1],
      ['clogs on the way there', 0.1, 1 / 3],
    ])('finds it as well for a colony on the media of a filter that %s', (_, trappedShare, flowLeft) => {
      const straining = withTunable(config, 'decomposition.trappedShare', trappedShare);
      const aired = createSimulation(
        { tankCapacity: 200, tapKh: 12, substrate: { type: 'none' }, light: { enabled: false }, airPump: { enabled: true }, ato: { enabled: false } },
        RNG_SEED
      );
      const { ceiling } = colonyQuarters(aired).media;
      const state = produce(aired, (draft) => {
        draft.resources.waste = ofFood(20);
        draft.resources.mediaNitrosomonas = 0.8 * ceiling;
        draft.resources.mediaNob = 0.8 * ceiling;
      });
      const projection = projectNitritePeak(state, straining, readHourAhead(state, straining))!;
      const engine = enginePeak(state, straining);

      expect(READINGS.filter_flow.read(engine.end)).toBeLessThanOrEqual(flowLeft * READINGS.filter_flow.read(state));
      expect(Math.abs(projection.hours - engine.hours) / engine.hours).toBeLessThan(0.06);
      expect(Math.abs(projection.ppm - engine.ppm) / engine.ppm).toBeLessThan(0.025);
    });

    it('finds it as well where fish eat of a body, which would peak higher left to rot', () => {
      const bare = createSimulation(
        { tankCapacity: 200, tapKh: 12, substrate: { type: 'none' }, light: { enabled: false }, airPump: { enabled: true } },
        RNG_SEED
      );
      const stocked = [1, 2, 3].reduce((state) => applyAction(state, { type: 'addFish', species: 'angelfish' }).state, bare);
      const state = produce(colonised(stocked, { aob: 0.025, starters: 0.025, nob: 0.005 }), (draft) => {
        draft.resources.carrion = portion(FISH_COMPOSITION, 2);
      });
      const ahead = readHourAhead(state, config);
      const projection = projectNitritePeak(state, config, ahead)!;
      const uneaten = projectNitritePeak(state, config, { ...ahead, fish: [] })!;
      const engine = enginePeak(state);

      expect(engine.end.fish).toHaveLength(3);
      expect(Math.abs(projection.hours - engine.hours) / engine.hours).toBeLessThan(0.06);
      expect(Math.abs(projection.ppm - engine.ppm) / engine.ppm).toBeLessThan(0.025);
      expect((uneaten.ppm - engine.ppm) / engine.ppm).toBeGreaterThan(0.05);
    });
  });

  it('says when the peak comes', () => {
    const state = bedTank({ lit: false });
    const projection = projectPeak(state)!;
    expect(bacteriaSummary(readBiofilter(state), () => projection)).toContain(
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
    expect(bacteriaSummary(readBiofilter(lit), () => projection)).toContain(
      `The cycle alone peaks nitrite at ${projection.ppm.toFixed(2)} ppm in ${Math.round(projection.hours / 24)} d; the algae here will shift it.`
    );

    const plantedDark = applyAction(bedTank({ lit: false }), { type: 'addPlant', species: 'anubias' }).state;
    expect(projectPeak(plantedDark)!.feeders).toEqual(['plants']);
    const plantedLit = applyAction(lit, { type: 'addPlant', species: 'anubias' }).state;
    expect(bacteriaSummary(readBiofilter(plantedLit), () => projectPeak(plantedLit))).toContain(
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

  it('has no peak to give where nitrite is still climbing at the horizon, and the summary says the colony is not catching up', () => {
    const state = bedTank({ lit: false });
    expect(projectNitritePeak(state, config, readHourAhead(state, config), Math.floor(projectPeak(state)!.hours / 2))).toBeNull();
    const behind = readBiofilter(colonised(stocked(), { starters: 0.5, nob: 0.001, ammonia: 1 }));
    expect(bacteriaSummary(behind, () => null)).toContain('the colony is not catching up');
  });

  it('cannot project a tank with no water', () => {
    const dry = tank();
    dry.resources.water = 0;
    expect(projectPeak(dry)).toBeNull();
  });
});

describe('bacteriaSummary', () => {
  it('reads a fresh tank as uncycled while its ammonia climbs, new colony and all', () => {
    let state = bedTank();
    for (let hour = 0; hour < 24 * 5; hour++) state = tick(state, config);
    const readout = readBiofilter(state);
    const summary = bacteriaSummary(readout, () => projectPeak(state));

    expect(readout.aob.count).toBeGreaterThan(0);
    expect(summary).toContain('Uncycled');
    expect(summary).toContain('The cycle alone peaks nitrite at');
  });

  it('keeps a cycled tank off the uncycled line while a feeding is still being worked down', () => {
    const readout = readBiofilter(aobClearingAtEdge(1.5));

    expect(readout.cycled).toBe(true);
    expect(readout.rates.netAmmonia).toBeGreaterThan(0);
    expect(bacteriaSummary(readout, noPeak)).not.toContain('Uncycled');
  });

  it('lets a nitrite wobble on a cycled tank pass, however far its NOB trail', () => {
    const readout = readBiofilter(colonised(stocked(), { aob: 0.5, nob: 0.2, ammonia: 0.05 }));

    expect(readout.cycled).toBe(true);
    expect(readout.rates.netNitrite).toBeGreaterThan(0);
    expect(bacteriaSummary(readout, noPeak)).toMatch(/^Cycled\./);
  });

  it('reports the rise rather than blaming the nitrite oxidisers, who are no longer the only ones clearing it', () => {
    const readout = readBiofilter(colonised(stocked(), { starters: 0.5, nob: 0.001, ammonia: 1 }));
    const summary = bacteriaSummary(readout, () => ({ hours: 30, ppm: 2, feeders: [] }));

    expect(readout.rates.netNitrite).toBeGreaterThan(0);
    expect(summary).toContain('Nitrite rising at');
    expect(summary).toContain('The cycle alone peaks nitrite at');
  });

  describe('with the surfaces as the limit', () => {
    const FULL = 'more load has nowhere to go';
    /** `days` in water topped back up to these levels, ppm, every hour. */
    const heldAt = (
      start: SimulationState,
      days: number,
      { ammonia, nitrite = 5, ph }: { ammonia: number; nitrite?: number; ph: number }
    ): BacteriaReadout => {
      const topped = (state: SimulationState): SimulationState => {
        const water = state.tank.capacity;
        const levels = { water, ammonia: getMassFromPpm(ammonia, water), nitrite: getMassFromPpm(nitrite, water), ph };
        return { ...state, resources: withPh(state.resources, levels) };
      };
      let state = topped(start);
      for (let hour = 0; hour < days * 24; hour++) state = topped(tick(state, config));
      return readBiofilter(state);
    };
    const half = (state: SimulationState): SimulationState => colonised(state, { aob: 0.5, nob: 0.5 });

    it.each([
      ['neutral', 7],
      ['alkaline', 8],
    ])('says so of glutted colonies at rest in %s water, over bare glass and a bed alike', (_, ph) => {
      for (const start of [tank(), bedTank()]) {
        const readout = heldAt(half(start), 90, { ammonia: 5, ph });
        expect(bacteriaSummary(readout, noPeak)).toContain(FULL);
      }
    });

    it('says so over a bed whose poorly fed grains leave most of the ceiling empty', () => {
      const { surface, bed, media } = colonyQuarters(bedTank());
      expect(bed.ceiling).toBeGreaterThan(surface.ceiling + media.ceiling);
      const readout = heldAt(half(bedTank()), 90, { ammonia: 5, ph: 7 });
      expect(readout.aob.pct).toBeLessThan(50);
      expect(bacteriaSummary(readout, noPeak)).toContain(FULL);
    });

    it('does not of a colony still growing into a glut', () => {
      expect(bacteriaSummary(heldAt(tank(), 40, { ammonia: 5, ph: 7 }), noPeak)).not.toContain(FULL);
    });

    it('does not of one at rest on too little free NH₃ to fill them', () => {
      expect(bacteriaSummary(heldAt(half(tank()), 90, { ammonia: 0.04, ph: 7 }), noPeak)).not.toContain(FULL);
    });
  });

  it('reads a colony below its ceiling as room left rather than as a shortfall', () => {
    const summary = bacteriaSummary(
      readBiofilter(colonised(tank(), { aob: 0.5, nob: 0.5 })),
      noPeak
    );
    expect(summary).toMatch(/^Cycled\./);
    expect(summary).toContain('50\u00a0% of the biofilm this tank offers');
  });
});

describe('the presets’ biofilters', () => {
  it.each(['community', 'low-tech-planted', 'nano-shrimp', 'overcrowded'] as const)(
    'the %s tank opens cycled and reads so every hour of a week under its keeper',
    (id) => {
      const { state, keeper } = openPreset(id);
      const verdicts = [readBiofilter(state).cycled];
      runForward(state, { keeper, config, days: 7, observe: (hour) => verdicts.push(readBiofilter(hour).cycled) });
      expect(verdicts.filter((cycled) => !cycled)).toEqual([]);
    }
  );

  it('the high-tech tank opens uncycled, its plants named for it', () => {
    const readout = readBiofilter(openPreset('high-tech').state);
    expect(readout.cycled).toBe(false);
    expect(bacteriaSummary(readout, noPeak)).toBe('The plants take the ammonia before a colony can grow on it.');
  });
});
