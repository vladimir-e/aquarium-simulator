import { describe, it, expect } from 'vitest';
import {
  assimilationCeiling,
  drawBroodBuffer,
  eggsReady,
  hatchling,
  mature,
  maxStructuralLength,
  organics,
  size,
  stepDeb,
  structuralLength,
  wetMass,
  type DebFluxes,
  type DebHour,
  type DebParams,
  type DebStep,
} from './deb.js';
import type { DebState } from '../tank/state.js';
import {
  maxReserveDensity,
  NO_STRESS,
  reserveDensity,
  structureOrganics,
  totalBurned,
  wellFed,
  type DebStress,
} from '../organism/reserve.js';
import { fromAmP, readEntry } from './amp.js';
import { HOURS_PER_DAY } from '../base/clock.js';
import { GENERALISED_ANIMAL } from '../tests/amp.js';

const animal: DebParams = fromAmP(readEntry(GENERALISED_ANIMAL));
const { E0 } = animal;
const Lm = maxStructuralLength(animal);
const YEAR = 365 * HOURS_PER_DAY;
const SEASON = 90 * HOURS_PER_DAY;

const FEAST = 1;
const WHOLE = animal.kappaX;
const atReference = (fromGut: number): DebHour => ({ fromGut, reserveYield: WHOLE, tau: 1, supply: 1, omega: 1 });

function fish(L: number, e: number, o: Partial<DebState> = {}): DebState {
  const structure = L ** 3;
  return {
    structure,
    reserve: e * maxReserveDensity(animal) * structure,
    maturity: animal.EHp,
    broodBuffer: 0,
    wearLoad: 0,
    hazard: 0,
    ...o,
  };
}

function live(from: DebState, hours: number, hour: DebHour): DebStep[] {
  const steps: DebStep[] = [];
  let state = from;
  for (let t = 0; t < hours; t++) {
    const step = stepDeb(state, animal, hour);
    steps.push(step);
    state = step.state;
  }
  return steps;
}

/** Grams the hour mobilised of the reserve `before` it, for all but repair. */
const mobilised = (before: DebState, { state, fluxes }: DebStep): number =>
  before.reserve + fluxes.assimilated - fluxes.burned.healing - state.reserve;

/** Grams it took off the gut and neither built nor passed. */
const excess = ({ fromGut }: Pick<DebHour, 'fromGut'>, { returned, assimilated, feces }: DebFluxes): number =>
  fromGut - returned - assimilated - feces;

const spawned = (s: DebState): DebState => drawBroodBuffer(s, eggsReady(s, animal) * E0).state;

const last = <T,>(xs: readonly T[]): T => xs[xs.length - 1];
const most = (xs: readonly number[]): number => xs.reduce((a, b) => Math.max(a, b), -Infinity);
const rising = (xs: readonly number[]): boolean => xs.every((x, i) => i === 0 || x > xs[i - 1]);
const product = (...axes: readonly number[][]): number[][] =>
  axes.reduce<number[][]>((rows, axis) => rows.flatMap((row) => axis.map((x) => [...row, x])), [[]]);

const tolerance = (expected: number): number => 1e-9 * Math.max(Math.abs(expected), 1e-12);
const near = (actual: number, expected: number): boolean => Math.abs(actual - expected) <= tolerance(expected);
const expectNear = (actual: number, expected: number): void => {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance(expected));
};

const lifeOnFeast = live(hatchling(animal), 9 * YEAR, atReference(FEAST));
const stateAt = (hour: number): DebState => lifeOnFeast[hour - 1].state;
const starvingJuvenile = fish(0.3 * Lm, 0.5, { maturity: animal.EHp / 2 });

const regimes: { name: string; from: DebState; hour: DebHour }[] = [
  { name: 'feasting', from: hatchling(animal), hour: atReference(FEAST) },
  { name: 'feasting on a lean meal', from: hatchling(animal), hour: { ...atReference(FEAST), reserveYield: 0.4 * animal.kappaX } },
  { name: 'fasting', from: stateAt(3 * YEAR), hour: atReference(0) },
  {
    name: 'stressed, paced and healing',
    from: stateAt(YEAR),
    hour: {
      fromGut: 2e-5,
      reserveYield: WHOLE,
      tau: 1.7,
      supply: 1.7,
      omega: 0.6,
      stress: { assimilation: 0.7, maintenance: 1.4, growthCost: 1.3, eggCost: 1 },
      healing: 1e-7,
    },
  },
  {
    name: 'fed at ω = 0.4 on a spent buffer',
    from: spawned(stateAt(9 * YEAR)),
    hour: { fromGut: FEAST, reserveYield: WHOLE, tau: 1, supply: 1, omega: 0.4 },
  },
  { name: 'fed without oxygen', from: stateAt(YEAR), hour: { fromGut: FEAST, reserveYield: WHOLE, tau: 1, supply: 1, omega: 0 } },
  { name: 'an adult on an empty buffer at low e', from: fish(0.8 * Lm, 0.05), hour: atReference(2e-6) },
  { name: 'a starving juvenile', from: starvingJuvenile, hour: atReference(0) },
  { name: 'a starving juvenile without oxygen', from: starvingJuvenile, hour: { fromGut: 0, reserveYield: WHOLE, tau: 1, supply: 1, omega: 0 } },
];

const lives = regimes.map((regime) => ({ ...regime, steps: live(regime.from, 2 * YEAR, regime.hour) }));

describe.each(lives)(
  'two years $name',
  ({ from, hour, steps }) => {
    const hours = steps.map((step, t) => ({ before: t === 0 ? from : steps[t - 1].state, ...step }));

    it('closes the ledger every hour', () => {
      const open = hours.findIndex(({ before, state, fluxes }) => {
        const stored = organics(state, animal) - organics(before, animal);
        const gap = fluxes.assimilated - (stored + totalBurned(fluxes));
        return Math.abs(gap) > Math.max(1e-15, 1e-12 * (fluxes.assimilated + mobilised(before, { state, fluxes })));
      });
      expect(open).toBe(-1);
    });

    it('keeps every stock non-negative and finite', () => {
      const sound = (stock: number): boolean => Number.isFinite(stock) && stock >= 0;
      expect(hours.findIndex(({ state }) => !Object.values(state).every(sound))).toBe(-1);
    });

    it('grows only once somatic maintenance is paid in full', () => {
      const { tau, stress = NO_STRESS } = hour;
      const somaticUpkeep = (V: number): number => animal.pM * stress.maintenance * V * tau;
      const unpaid = hours.findIndex(
        ({ before, fluxes }) =>
          fluxes.toStructure > 0 && !near(fluxes.burned.maintenance, somaticUpkeep(before.structure))
      );
      expect(unpaid).toBe(-1);
    });
  }
);

describe('the hour', () => {
  it('reads its assimilation ceiling off its surface, paced by its supply and ω and cut by assimilation stress', () => {
    const ceiling = (L: number, hour: Pick<DebHour, 'supply' | 'omega' | 'stress'>): number =>
      assimilationCeiling(fish(L, 1), animal, hour);
    const base = { supply: 1, omega: 1 };
    expectNear(ceiling(0.8, base), 4 * ceiling(0.4, base));
    expectNear(ceiling(0.4, { supply: 1.5, omega: 1 }), 1.5 * ceiling(0.4, base));
    expectNear(ceiling(0.4, { supply: 1, omega: 0.3 }), 0.3 * ceiling(0.4, base));
    expectNear(ceiling(0.4, { ...base, stress: { ...NO_STRESS, assimilation: 0.5 } }), 0.5 * ceiling(0.4, base));
  });

  it('owes, mobilises and wears at τ whatever its supply', () => {
    const s = fish(0.6, 0.8);
    const [short, whole] = [0.3, 1.5].map((supply) => stepDeb(s, animal, { fromGut: FEAST, reserveYield: WHOLE, tau: 1.5, supply, omega: 1 }));
    expectNear(short.fluxes.assimilated, whole.fluxes.assimilated / 5);
    for (const flux of ['owed', 'shortfall'] as const) expect(short.fluxes[flux]).toBe(whole.fluxes[flux]);
    expectNear(mobilised(s, short), mobilised(s, whole));
    expect(short.state.wearLoad).toBe(whole.state.wearLoad);
  });

  it('wastes a grown fish fed without limit once its supply falls far enough under τ', () => {
    const wasted = last(live(fish(0.8 * Lm, 1), SEASON, { fromGut: FEAST, reserveYield: WHOLE, tau: 1.5, supply: 0.3, omega: 1 }));
    expect(wasted.fluxes.shortfall).toBeGreaterThan(0);
    expect(wasted.state.structure).toBeLessThan(fish(0.8 * Lm, 1).structure);
  });

  it('assimilates κ_X of what it takes from the gut, up to its ceiling, passes κ_P, excretes the rest and returns what it did not take', () => {
    const s = fish(0.5, 0.6);
    const hour = { reserveYield: WHOLE, tau: 1.3, supply: 1.3, omega: 0.8 };
    const ceiling = assimilationCeiling(s, animal, hour);
    const taken = ceiling / animal.kappaX;

    const scarce = stepDeb(s, animal, { ...hour, fromGut: taken }).fluxes;
    expectNear(scarce.assimilated, ceiling);
    expectNear(scarce.feces, animal.kappaP * taken);
    expectNear(excess({ fromGut: taken }, scarce), (1 - animal.kappaX - animal.kappaP) * taken);
    expect(scarce.returned).toBe(0);

    const plenty = stepDeb(s, animal, { ...hour, fromGut: 100 * taken }).fluxes;
    expectNear(plenty.assimilated, ceiling);
    expectNear(plenty.returned, 99 * taken);
  });

  it('builds at its meal’s reserve yield, eats and passes as much, and excretes what it does not build', () => {
    const s = fish(0.5, 0.6);
    const whole = stepDeb(s, animal, atReference(FEAST)).fluxes;
    const lean = stepDeb(s, animal, { ...atReference(FEAST), reserveYield: 0.3 * animal.kappaX }).fluxes;
    expectNear(lean.assimilated, 0.3 * whole.assimilated);
    expect(lean.returned).toBe(whole.returned);
    expect(lean.feces).toBe(whole.feces);
    expectNear(excess(atReference(FEAST), lean), excess(atReference(FEAST), whole) + 0.7 * whole.assimilated);
  });

  it('never mobilises more reserve than it holds', () => {
    const speck = fish(1e-4, 1);
    const hours = [1, 5, 20].map((tau) => stepDeb(speck, animal, { fromGut: 0, reserveYield: WHOLE, tau, supply: tau, omega: 1 }));
    expect(hours.every(({ state }) => state.reserve >= 0)).toBe(true);
  });

  it('burns the growth overhead: a cm³ of structure costs [E_G] and holds κ_G·[E_G]', () => {
    const s = fish(0.4, 1);
    const priced = [1, 2].every((growthCost) => {
      const { state, fluxes } = stepDeb(s, animal, { ...atReference(FEAST), stress: { ...NO_STRESS, growthCost } });
      const grown = state.structure - s.structure;
      return (
        near(grown, (fluxes.toStructure + fluxes.burned.growth) / (growthCost * animal.EG)) &&
        near(fluxes.toStructure, structureOrganics(animal) * grown)
      );
    });
    expect(priced).toBe(true);
  });

  it('paces every cost by τ', () => {
    const s = fish(0.6, 0.8);
    const slow = stepDeb(s, animal, { fromGut: 0, reserveYield: WHOLE, tau: 1, supply: 1, omega: 0.5 });
    const fast = stepDeb(s, animal, { fromGut: 0, reserveYield: WHOLE, tau: 2, supply: 2, omega: 0.5 });
    expectNear(mobilised(s, fast), 2 * mobilised(s, slow));
    expectNear(fast.fluxes.burned.maintenance, 2 * slow.fluxes.burned.maintenance);
    expectNear(fast.fluxes.burned.development, 2 * slow.fluxes.burned.development);
  });

  it('moves the flux each stress names', () => {
    const s = fish(0.6, 0.9);
    const hour = atReference(FEAST);
    const plain = stepDeb(s, animal, hour).fluxes;
    const stressed = (o: Partial<DebStress>): DebFluxes =>
      stepDeb(s, animal, { ...hour, stress: { ...NO_STRESS, ...o } }).fluxes;

    expectNear(stressed({ assimilation: 0.5 }).assimilated, plain.assimilated / 2);
    expect(stressed({ maintenance: 1.5 }).burned.maintenance).toBeGreaterThan(plain.burned.maintenance);
    expect(stressed({ growthCost: 1.5 }).toStructure).toBeLessThan(plain.toStructure);
  });

  it('burns nothing negative anywhere in the domain, so no input mints mass', () => {
    const s = fish(0.6, 0.9, { broodBuffer: 20 * E0 });
    const domain = product([0, 1], [1, 3], [1, 3], [1, 3], [0, 1], [0, 1e-6], [0, animal.kappaX]).map(
      ([assimilation, maintenance, growthCost, eggCost, omega, healing, reserveYield]): DebHour => ({
        fromGut: FEAST,
        reserveYield,
        tau: 1,
        supply: 1,
        omega,
        healing,
        stress: { assimilation, maintenance, growthCost, eggCost },
      })
    );
    const minting = domain.findIndex(({ stress, ...hour }) => {
      const { fluxes } = stepDeb(s, animal, { ...hour, stress });
      return Object.values(fluxes.burned).some((grams) => grams < 0) || excess(hour, fluxes) < 0;
    });
    expect(minting).toBe(-1);
  });

  it('pays healing from reserve at the hour’s oxygen, never more than the reserve holds', () => {
    const s = fish(0.6, 0.5);
    const plain = stepDeb(s, animal, atReference(0));
    const healed = stepDeb(s, animal, { ...atReference(0), healing: 1e-6 });
    expectNear(healed.fluxes.burned.healing, 1e-6);
    expectNear(plain.state.reserve - healed.state.reserve, 1e-6);
    expectNear(stepDeb(s, animal, { fromGut: 0, reserveYield: WHOLE, tau: 1, supply: 1, omega: 0.5, healing: 1e-6 }).fluxes.burned.healing, 5e-7);

    const greedy = stepDeb(s, animal, { ...atReference(0), healing: 1 });
    expectNear(greedy.fluxes.burned.healing, plain.state.reserve);
    expect(greedy.state.reserve).toBe(0);
  });
});

describe('oxygen', () => {
  it('holds reserve density at or below 1 for two years in every regime at full oxygen', () => {
    const densities = lives
      .filter(({ hour }) => hour.omega === 1)
      .flatMap(({ steps }) => steps.map(({ state }) => reserveDensity(state, animal)));
    expect(most(densities)).toBeLessThanOrEqual(1 + 1e-9);
  });

  it('scales all it takes in and mobilises by ω and leaves maintenance owed at τ', () => {
    const s = fish(0.8, 0.8);
    const tau = 1.5;
    const wholly = { ...animal, kappaR: 1 };
    const [none, thin, full] = [0, 0.5, 1].map((omega) => stepDeb(s, wholly, { fromGut: FEAST, reserveYield: WHOLE, tau, supply: tau, omega }));
    expect(none.fluxes.assimilated).toBe(0);
    expectNear(thin.fluxes.assimilated, full.fluxes.assimilated / 2);
    expect(mobilised(s, none)).toBe(0);
    expectNear(mobilised(s, thin), mobilised(s, full) / 2);
    const owed = (animal.pM * s.structure + animal.kJ * animal.EHp) * tau;
    const paidOrShort = [none, thin, full].map(
      ({ fluxes: { burned, shortfall } }) => burned.maintenance + burned.development + shortfall
    );
    expect(paidOrShort.every((total) => near(total, owed))).toBe(true);
  });

  it('holds at L_m on a full reserve only at full oxygen, short of the share of its upkeep its oxygen cannot burn below it', () => {
    const grown = fish(Lm, 1);
    const owed = (tau: number): number => animal.pM * grown.structure * tau;
    const at = (tau: number, omega: number): DebFluxes =>
      stepDeb(grown, animal, { fromGut: FEAST, reserveYield: WHOLE, tau, supply: tau, omega }).fluxes;
    const taus = [1, 1.4];

    const holds = taus.every((tau) => {
      const { toStructure, shortfall } = at(tau, 1);
      return toStructure < 1e-12 * owed(tau) && shortfall < 1e-12 * owed(tau);
    });
    expect(holds).toBe(true);

    const short = taus.every((tau) =>
      [0.8, 0.5, 0.2].every((omega) => near(at(tau, omega).shortfall, owed(tau) * (1 - omega)))
    );
    expect(short).toBe(true);
  });

  it('burns none of itself without oxygen, its upkeep unpaid whole, however starved', () => {
    for (const s of [fish(0.8 * Lm, 1), fish(0.8 * Lm, 0, { broodBuffer: 1e-3 }), starvingJuvenile]) {
      const { state, fluxes } = stepDeb(s, animal, { fromGut: FEAST, reserveYield: WHOLE, tau: 1, supply: 1, omega: 0, healing: 1e-6 });
      expect(totalBurned(fluxes)).toBe(0);
      expect(fluxes.shortfall).toBe(fluxes.owed);
      expect(state.structure).toBe(s.structure);
    }
  });

  it('burns more the more oxygen there is, out of reserve, buffer or structure', () => {
    for (const s of [fish(0.8 * Lm, 1), fish(0.8 * Lm, 0.001, { broodBuffer: 1e-5 }), fish(0.8 * Lm, 0), starvingJuvenile]) {
      const burned = [0, 0.1, 0.3, 0.6, 1].map((omega) =>
        totalBurned(stepDeb(s, animal, { fromGut: 0, reserveYield: WHOLE, tau: 1, supply: 1, omega }).fluxes)
      );
      expect(rising(burned)).toBe(true);
    }
  });

  it('pays an upkeep its reserve covers out of nothing else, however short its oxygen leaves it', () => {
    const grown = fish(Lm, 1, { broodBuffer: 1e-3 });
    const { state, fluxes } = stepDeb(grown, animal, { fromGut: 0, reserveYield: WHOLE, tau: 1, supply: 1, omega: 0.4 });
    expect(fluxes.shortfall).toBeGreaterThan(0);
    expect(state.structure).toBeGreaterThanOrEqual(grown.structure);
    expect(state.broodBuffer).toBeGreaterThanOrEqual(1e-3);
  });

  it('runs short every hour of a fed season at ω = 0.4 near L_m', () => {
    const hypoxic = live(stateAt(9 * YEAR), SEASON, { fromGut: FEAST, reserveYield: WHOLE, tau: 1, supply: 1, omega: 0.4 });
    expect(hypoxic.every(({ fluxes }) => fluxes.shortfall > 0)).toBe(true);
  });
});

describe('maintenance priority', () => {
  /** Grams of its own structure an hour that grew none of it burned. */
  const shrunk = (before: DebState, { state }: DebStep): number =>
    structureOrganics(animal) * (before.structure - state.structure);

  it('starving, draws the buffer first, then structure', () => {
    const before = spawned(stateAt(3 * YEAR));
    const fast = live(before, 3000, atReference(0));

    const shrank = fast.map(({ state }, t) => state.structure < (t === 0 ? before : fast[t - 1].state).structure);

    expect(fast.findIndex(({ state }, t) => shrank[t] && state.broodBuffer > 0)).toBe(-1);

    const bufferPays = fast.findIndex(({ fluxes }) => fluxes.shortfall > 0);
    const shrinks = shrank.indexOf(true);
    expect(bufferPays).toBeGreaterThanOrEqual(0);
    expect(shrinks).toBeGreaterThan(bufferPays);
    expect(last(fast).state.structure).toBeLessThan(before.structure);
  });

  it('owes its somatic and maturity maintenance at τ, however fed and however oxygenated', () => {
    const state = fish(0.6 * Lm, 0.7, { maturity: animal.EHp / 2 });
    const stress = { ...NO_STRESS, maintenance: 2 };
    const owed = (animal.pM * 2 * state.structure + animal.kJ * state.maturity) * 1.5;
    for (const [fromGut, omega] of [[0, 1], [FEAST, 1], [FEAST, 0.3]]) {
      expectNear(stepDeb(state, animal, { fromGut, reserveYield: WHOLE, tau: 1.5, supply: 1.5, omega, stress }).fluxes.owed, owed);
    }
  });

  it('falls short by its whole upkeep with nothing stored, and by none of it on a full reserve below L_m', () => {
    const empty = stepDeb(fish(0.8 * Lm, 0), animal, { fromGut: 0, reserveYield: WHOLE, omega: 1, tau: 1.5, supply: 1.5, stress: { ...NO_STRESS, maintenance: 2 } });
    expect(empty.fluxes.shortfall).toBeCloseTo(empty.fluxes.owed, 15);
    expect(stepDeb(fish(0.8 * Lm, 1), animal, atReference(0)).fluxes.shortfall).toBe(0);
  });

  it('counts unpaid maturity maintenance in the shortfall', () => {
    const starving = fish(0.8 * Lm, 0.001);
    const hour = stepDeb(starving, animal, atReference(0));
    expect(hour.fluxes.shortfall).toBeGreaterThan(shrunk(starving, hour));
  });

  it('pays a somatic shortfall from the buffer before maturity maintenance, both as starvation', () => {
    const starving = fish(0.8 * Lm, 0.001);
    const bare = stepDeb(starving, animal, atReference(0));
    const somaticDue = shrunk(starving, bare);
    const maturityDue = bare.fluxes.shortfall - somaticDue;

    const broodBuffer = somaticDue + maturityDue / 2;
    const buffered = stepDeb({ ...starving, broodBuffer }, animal, atReference(0));
    expect(buffered.state.structure).toBe(starving.structure);
    expect(buffered.state.broodBuffer).toBe(0);
    expectNear(buffered.fluxes.burned.starvation, broodBuffer);
  });

  it('pays a juvenile’s somatic shortfall from its surplus before maturity takes the rest', () => {
    const juvenile = fish(0.5 * Lm, 0.4, { maturity: animal.EHp / 10 });
    const { state, fluxes } = stepDeb(juvenile, animal, atReference(0));
    expect(fluxes.shortfall).toBeGreaterThan(0);
    expect(state.structure).toBeGreaterThanOrEqual(juvenile.structure);
    expectNear(fluxes.burned.starvation, fluxes.shortfall);
    expect(state.maturity).toBeGreaterThan(juvenile.maturity);
  });

  it('rejuvenates a starving juvenile with or without oxygen, and holds an adult at puberty', () => {
    const matured = (omega: number): number =>
      last(live(starvingJuvenile, 2 * YEAR, { fromGut: 0, reserveYield: WHOLE, tau: 1, supply: 1, omega })).state.maturity;
    expect([1, 0].every((omega) => matured(omega) < starvingJuvenile.maturity)).toBe(true);
    expect(stepDeb(fish(0.8 * Lm, 0.001), animal, atReference(0)).state.maturity).toBe(animal.EHp);
  });
});

describe('a life on unlimited food', () => {
  it('fills its reserve toward e = 1 and never past it', () => {
    const lean = live(fish(0.5, 0.3), 2 * YEAR, atReference(FEAST));
    expect(reserveDensity(last(lean).state, animal)).toBeCloseTo(1, 2);
    expect(most([...lifeOnFeast, ...lean].map(({ state }) => reserveDensity(state, animal)))).toBeLessThanOrEqual(
      1 + 1e-9
    );
  });

  it('never shrinks on its way to L_m and never passes it', () => {
    const structures = [hatchling(animal), ...lifeOnFeast.map(({ state }) => state)].map((s) => s.structure);
    expect(structures.findIndex((V, t) => t > 0 && V < structures[t - 1])).toBe(-1);
    expect(Math.cbrt(most(structures))).toBeLessThan(Lm);
    expect(Math.cbrt(last(structures)) / Lm).toBeGreaterThan(0.99);
  });

  it('assimilates less and grows slower under assimilation stress, however much it eats', () => {
    const fry = hatchling(animal);
    const plain = live(fry, SEASON, atReference(FEAST));
    const stressed = live(fry, SEASON, { ...atReference(FEAST), stress: { ...NO_STRESS, assimilation: 0.6 } });
    expectNear(stressed[0].fluxes.assimilated, 0.6 * plain[0].fluxes.assimilated);
    expect(last(stressed).state.structure).toBeLessThan(last(plain).state.structure);
  });

  it('reaches puberty once, one way, and fills no buffer before it', () => {
    const puberty = lifeOnFeast.findIndex(({ state }) => mature(state, animal));
    expect(puberty).toBeGreaterThan(0);
    expect(lifeOnFeast.slice(0, puberty).every(({ state }) => state.broodBuffer === 0)).toBe(true);
    expect(lifeOnFeast.slice(puberty).every(({ state }) => state.maturity === animal.EHp)).toBe(true);
    expect(stateAt(2 * YEAR).broodBuffer).toBeGreaterThan(0);

    const fasting = live(stateAt(3 * YEAR), YEAR, atReference(0));
    expect(fasting.every(({ state }) => state.maturity === animal.EHp)).toBe(true);
  });
});

describe('ageing', () => {
  it('accrues wear per gram mobilised at τ², whatever the oxygen', () => {
    const s = fish(0.6, 0.8);
    const wearPerGram = (tau: number, omega: number): number => {
      const hour = stepDeb(s, animal, { fromGut: 0, reserveYield: WHOLE, tau, supply: tau, omega });
      return (hour.state.wearLoad * hour.state.structure) / (s.structure * mobilised(s, hour));
    };
    expectNear(wearPerGram(1, 0.4), wearPerGram(1, 1));
    expectNear(wearPerGram(2, 1), 4 * wearPerGram(1, 1));
  });

  it('dilutes wear and hazard by the volume ratio, growing or shrinking', () => {
    const worn = { wearLoad: 1e-9, hazard: 1e-5 };
    const hours = [
      { s: fish(0.3, 1, worn), hour: atReference(FEAST) },
      { s: fish(0.8 * Lm, 0.001, worn), hour: atReference(0) },
      { s: fish(0.8 * Lm, 0, worn), hour: atReference(0) },
    ].map(({ s, hour }) => ({ s, ...stepDeb(s, animal, hour) }));
    expect(hours.every(({ s, state }) => state.structure !== s.structure)).toBe(true);
    expect(
      hours.every(({ s, state }) => near(state.hazard * state.structure, (s.hazard + s.wearLoad) * s.structure))
    ).toBe(true);

    const starved = last(hours);
    expect(mobilised(starved.s, starved)).toBe(0);
    expectNear(starved.state.wearLoad, (starved.s.wearLoad * starved.s.structure) / starved.state.structure);
  });

  it('ages faster warm: the hazard a season after hatching rises with τ', () => {
    const hazards = [0.8, 1, 1.3, 1.7].map(
      (tau) => last(live(hatchling(animal), SEASON, { fromGut: FEAST, reserveYield: WHOLE, tau, supply: tau, omega: 1 })).state.hazard
    );
    expect(rising(hazards)).toBe(true);
  });

  it('wears faster with age: the hazard rises year on year', () => {
    expect(rising(Array.from({ length: 9 }, (_, i) => stateAt((i + 1) * YEAR).hazard))).toBe(true);
  });
});

describe('brood', () => {
  it('fills its buffer at κ_R of what puberty frees, less as an egg costs more, and burns the rest that hour', () => {
    const s = fish(0.8 * Lm, 1);
    const at = (kappaR: number, eggCost = 1): DebStep =>
      stepDeb(s, { ...animal, kappaR }, { ...atReference(FEAST), stress: { ...NO_STRESS, eggCost } });
    const whole = at(1);
    for (const [kappaR, eggCost] of [[0.95, 1], [0.5, 1], [0.95, 2]]) {
      const { state, fluxes } = at(kappaR, eggCost);
      expect(whole.state.broodBuffer).toBeGreaterThan(0);
      expectNear(state.broodBuffer, (whole.state.broodBuffer * kappaR) / eggCost);
      expect(fluxes.burned.development - whole.fluxes.burned.development).toBeCloseTo(
        whole.state.broodBuffer - state.broodBuffer,
        15
      );
    }
  });

  it('holds as many whole eggs as E_0 goes into its buffer', () => {
    for (const [held, ready] of [[0, 0], [0.5, 0], [7.5, 7]]) {
      expect(eggsReady(fish(0.8, 1, { broodBuffer: held * E0 }), animal)).toBe(ready);
    }
  });

  it('draws a father’s share from the buffer, never more than it holds', () => {
    const s = fish(0.8, 1, { broodBuffer: 3 * E0 });
    const share = drawBroodBuffer(s, E0);
    expect(share.drawn).toBe(E0);
    expectNear(share.state.broodBuffer, 2 * E0);

    const all = drawBroodBuffer(s, 10 * E0);
    expect(all.drawn).toBe(s.broodBuffer);
    expect(all.state.broodBuffer).toBe(0);
  });

  it('hatches at L_b on a full reserve with E_Hb', () => {
    const fry = hatchling(animal);
    expect(structuralLength(fry)).toBeCloseTo(animal.Lb, 12);
    expect(reserveDensity(fry, animal)).toBeCloseTo(1, 12);
    expect(fry).toMatchObject({ maturity: animal.EHb, broodBuffer: 0, wearLoad: 0, hazard: 0 });
    expect(mature(fry, animal)).toBe(false);
  });

  it('pays for its hatchling out of an egg: E_0 covers the hatchling’s organics and E_Hb', () => {
    expect(organics(hatchling(animal), animal) + animal.EHb).toBeLessThanOrEqual(animal.E0);
  });
});

describe('readings', () => {
  it('weighs structure alone with nothing stored, and more with reserve or buffer', () => {
    const bare = fish(0.7, 0);
    expect(wetMass(bare, animal)).toBe(bare.structure);
    expect(wetMass(fish(0.7, 0.5), animal)).toBeGreaterThan(wetMass(bare, animal));
    expect(wetMass(fish(0.7, 0, { broodBuffer: 0.001 }), animal)).toBeGreaterThan(wetMass(bare, animal));
  });

  it('reads well-fed as reserve density on a feast', () => {
    expect(lifeOnFeast.every(({ state }) => near(wellFed(state, animal), reserveDensity(state, animal)))).toBe(true);
  });

  it('reads size 0–100 against L_m, rising as the fish grows', () => {
    expect(size(fish(Lm, 1), animal)).toBeCloseTo(100, 12);
    const yearly = Array.from({ length: 9 }, (_, i) => size(stateAt((i + 1) * YEAR), animal));
    expect(rising(yearly)).toBe(true);
    expect(last(yearly)).toBeLessThan(100);
  });

  it('stays finite at the zero state', () => {
    const zero: DebState = { structure: 0, reserve: 0, maturity: 0, broodBuffer: 0, wearLoad: 0, hazard: 0 };
    const finite = [0, FEAST].every((fromGut) => {
      const { state, fluxes } = stepDeb(zero, animal, atReference(fromGut));
      const { burned, ...flows } = fluxes;
      return [...Object.values(state), ...Object.values(burned), ...Object.values(flows)].every(Number.isFinite);
    });
    expect(finite).toBe(true);
    expect(reserveDensity(zero, animal)).toBe(0);
    expect(wetMass(zero, animal)).toBe(0);
    expect(size(zero, animal)).toBe(0);
  });
});
