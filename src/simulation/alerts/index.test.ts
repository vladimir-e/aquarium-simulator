import { describe, it, expect } from 'vitest';
import { bloomAt } from '../tests/blooms.js';
import { produce, type Draft } from 'immer';
import {
  alerts,
  checkAlerts,
  bloomAlert,
  bloomAlerts,
  bloomLevel,
  highAmmoniaAlert,
  ammoniaAlertLine,
  highCo2Alert,
  highNitrateAlert,
  highNitriteAlert,
  lowOxygenAlert,
  waterLevelAlert,
  waterLevelAlertLine,
  BLOOM_COVERAGE_LINE,
  PLANT_LIGHT_LINE,
  type Alert,
} from './index.js';
import { DEFAULT_CONFIG, configRange, type TunableConfig } from '../config/index.js';
import { computeFishVitality } from '../systems/fish-health.js';
import { stockColony } from '../livestock/colonies/body.js';
import { fishRecord } from '../tests/fish.js';
import { liveHour } from '../systems/metabolism.js';
import { NO_STRESS } from '../systems/reserve.js';
import { plantLightTaken } from '../plants/canopy.js';
import { plantRecord } from '../tests/plant.js';
import {
  CO2_EDGE,
  FREE_AMMONIA_EDGE,
  NITRATE_EDGE,
  NITRITE_EDGE,
  OXYGEN_EDGE,
} from '../livestock/tolerance.js';
import { createSimulation, type AlertState, type SimulationState } from '../state.js';
import { getPh } from '../core/carbonate.js';
import { ALGAE_KINDS, bloomCoverage, type AlgaeKind } from '../algae/index.js';

const CAPACITY = 100;
const config = DEFAULT_CONFIG;
const LEVEL_LINE = waterLevelAlertLine(config);

type Setter = (draft: Draft<SimulationState>, value: number) => void;

interface Case {
  alert: Alert;
  flag: keyof AlertState;
  source: string;
  set: Setter;
  firing: number;
  quiet: number;
  edge: { value: number; fires: boolean };
  decimals: number;
}

const ppm =
  (resource: 'ammonia' | 'nitrite' | 'nitrate'): Setter =>
  (draft, value): void => {
    draft.resources[resource] = value * draft.resources.water;
  };

/** The coverage line, as near under it as grams of bloom read back. */
const ON_THE_LINE = BLOOM_COVERAGE_LINE * (1 - 1e-12);

const CASES: Case[] = [
  {
    alert: waterLevelAlert,
    flag: 'waterLevelCritical',
    source: 'evaporation',
    set: (draft, percent): void => {
      draft.resources.water = (percent / 100) * CAPACITY;
    },
    firing: LEVEL_LINE / 2,
    quiet: (LEVEL_LINE + 100) / 2,
    edge: { value: LEVEL_LINE, fires: false },
    decimals: 1,
  },
  ...ALGAE_KINDS.map(
    (kind, i): Case => ({
      alert: bloomAlerts[i],
      flag: kind,
      source: 'algae',
      set: (draft, mass): void => {
        draft.algae[kind] = bloomAt(draft, kind, mass);
      },
      firing: BLOOM_COVERAGE_LINE + 5,
      quiet: BLOOM_COVERAGE_LINE / 2,
      edge: { value: ON_THE_LINE, fires: false },
      decimals: 1,
    })
  ),
  {
    alert: highAmmoniaAlert,
    flag: 'highAmmonia',
    source: 'nitrogen-cycle',
    set: (draft, free): void => {
      draft.resources.ammonia =
        (free / FREE_AMMONIA_EDGE) * ammoniaAlertLine(draft) * draft.resources.water;
    },
    firing: FREE_AMMONIA_EDGE * 2,
    quiet: FREE_AMMONIA_EDGE / 2,
    edge: { value: FREE_AMMONIA_EDGE, fires: false },
    decimals: 3,
  },
  {
    alert: highNitriteAlert,
    flag: 'highNitrite',
    source: 'nitrogen-cycle',
    set: ppm('nitrite'),
    firing: NITRITE_EDGE * 2,
    quiet: NITRITE_EDGE / 2,
    edge: { value: NITRITE_EDGE, fires: false },
    decimals: 3,
  },
  {
    alert: highNitrateAlert,
    flag: 'highNitrate',
    source: 'nitrogen-cycle',
    set: ppm('nitrate'),
    firing: NITRATE_EDGE * 2,
    quiet: NITRATE_EDGE / 2,
    edge: { value: NITRATE_EDGE, fires: false },
    decimals: 1,
  },
  {
    alert: lowOxygenAlert,
    flag: 'lowOxygen',
    source: 'gas-exchange',
    set: (draft, oxygen): void => {
      draft.resources.oxygen = oxygen;
    },
    firing: OXYGEN_EDGE / 2,
    quiet: OXYGEN_EDGE * 2,
    edge: { value: OXYGEN_EDGE, fires: false },
    decimals: 1,
  },
  {
    alert: highCo2Alert,
    flag: 'highCo2',
    source: 'gas-exchange',
    set: (draft, co2): void => {
      draft.resources.co2 = co2;
    },
    firing: CO2_EDGE + 5,
    quiet: CO2_EDGE / 2,
    edge: { value: CO2_EDGE, fires: false },
    decimals: 1,
  },
];

function tank({ set }: Case, value: number, triggered = false, tick = 0): SimulationState {
  return produce(createSimulation({ tankCapacity: CAPACITY }), (draft) => {
    set(draft, value);
    draft.tick = tick;
    for (const flag of Object.keys(draft.alertState) as (keyof AlertState)[]) {
      draft.alertState[flag] = triggered;
    }
  });
}

describe.each(CASES)('$alert.id', (c) => {
  it('fires one warning on crossing, stamped with the tick', () => {
    const result = c.alert.check(tank(c, c.firing, false, 42), config);

    expect(result.log).toMatchObject({ severity: 'warning', source: c.source, tick: 42 });
    expect(result.alertState[c.flag]).toBe(true);
  });

  it('stays quiet while latched, and clears once the condition passes', () => {
    const held = c.alert.check(tank(c, c.firing, true), config);
    expect(held.log).toBeNull();
    expect(held.alertState[c.flag]).toBe(true);

    const cleared = c.alert.check(tank(c, c.quiet, true), config);
    expect(cleared.log).toBeNull();
    expect(cleared.alertState[c.flag]).toBe(false);
  });

  it('treats the threshold itself as the documented side', () => {
    expect(c.alert.check(tank(c, c.edge.value), config).log !== null).toBe(c.edge.fires);
  });

  it('prints a reading just past its line on the harm side of it, never on the line', () => {
    const past = c.edge.value * (1 + Math.sign(c.firing - c.edge.value) * 1e-4);
    const message = c.alert.check(tank(c, past), config).log!.message;

    expect(message).not.toContain(c.edge.value.toFixed(c.decimals));
  });
});

function tuned(waterLevelStressThreshold: number): TunableConfig {
  return { ...config, livestock: { ...config.livestock, waterLevelStressThreshold } };
}

describe('waterLevelAlert', () => {
  it('stays quiet on an empty tank', () => {
    expect(waterLevelAlert.check(tank(CASES[0]!, 0), config).log).toBeNull();
  });

  it('reports the level and the share of capacity', () => {
    const message = waterLevelAlert.check(tank(CASES[0]!, 15), config).log!.message;
    expect(message).toContain('15.0L');
    expect(message).toContain('15.0%');
  });

  it('fires exactly where the water starts to harm livestock, wherever that is tuned', () => {
    for (const line of [30, 50, 70]) {
      const at = tuned(line);
      for (const percent of [line - 5, line, line + 5]) {
        const state = tank(CASES[0]!, percent);
        const fish = fishRecord();
        const hour = liveHour(fish, { tau: 1, supply: 1, omega: 1, stress: NO_STRESS }, 0, at.livestock);
        const { stressors } = computeFishVitality(
          fish,
          hour,
          state.resources,
          [],
          state.resources.water,
          CAPACITY,
          at.livestock
        ).breakdown;
        const harmed = stressors.find((s) => s.key === 'waterLevel')!.amount > 0;

        expect(waterLevelAlert.check(state, at).log !== null).toBe(harmed);
      }
    }
  });
});

describe('bloomLevel', () => {
  it('is the further of its coverage and the plants’ light it takes, each over its line, led by that figure', () => {
    expect(bloomLevel(2 * BLOOM_COVERAGE_LINE, PLANT_LIGHT_LINE)).toEqual({ level: 2, leads: 'coverage' });
    expect(bloomLevel(BLOOM_COVERAGE_LINE, 3 * PLANT_LIGHT_LINE)).toEqual({ level: 3, leads: 'light' });
  });
});

describe('bloomAlert', () => {
  const planted = (kind: AlgaeKind, mass: number): SimulationState =>
    produce(createSimulation({ tankCapacity: CAPACITY }), (draft) => {
      draft.plants = [
        plantRecord({ id: 'carpet', species: 'monte_carlo', size: 80 }),
        plantRecord({ id: 'sword', species: 'amazon_sword', size: 80 }),
      ];
      draft.algae[kind] = bloomAt(draft, kind, mass);
    });
  const unplanted = (kind: AlgaeKind, mass: number): SimulationState => ({ ...planted(kind, mass), plants: [] });
  const attenuated = (end: 'min' | 'max'): TunableConfig => ({
    ...config,
    optics: {
      ...config.optics,
      algaeAbsorption: configRange('optics.algaeAbsorption')![end],
    },
  });
  const fires = (kind: AlgaeKind, state: SimulationState, at = config): boolean => bloomAlert(kind).check(state, at).log !== null;

  it.each(ALGAE_KINDS)('fires for %s exactly where its level passes 1: coverage past its line, or the plants’ light it takes past its own', (kind) => {
    for (let mass = 5; mass <= 95; mass += 5) {
      for (const state of [planted(kind, mass), unplanted(kind, mass)]) {
        const taken = plantLightTaken(state, config.optics)[kind] * 100;
        expect(fires(kind, state)).toBe(bloomCoverage(state, kind) > BLOOM_COVERAGE_LINE || taken > PLANT_LIGHT_LINE);
      }
    }
  });

  it.each(ALGAE_KINDS)('fires for %s at its coverage line on the light it takes alone, once that passes its line', (kind) => {
    const dense = attenuated('max');
    const state = planted(kind, ON_THE_LINE);

    expect(plantLightTaken(state, dense.optics)[kind] * 100).toBeGreaterThan(PLANT_LIGHT_LINE);
    expect(fires(kind, state, dense)).toBe(true);
    expect(fires(kind, state, attenuated('min'))).toBe(false);
    expect(fires(kind, unplanted(kind, ON_THE_LINE), dense)).toBe(false);
  });

  it('is each kind’s own: one kind’s bloom raises its flag alone', () => {
    const state = produce(createSimulation({ tankCapacity: CAPACITY }), (draft) => {
      draft.algae.film = bloomAt(draft, 'film', BLOOM_COVERAGE_LINE + 10);
    });
    const { alertState } = checkAlerts(state, config);
    expect(alertState.film).toBe(true);
    expect(alertState.greenWater).toBe(false);
  });

  it.each(ALGAE_KINDS)('names for %s the figure that leads its level', (kind) => {
    const message = (state: SimulationState, at: TunableConfig): string => bloomAlert(kind).check(state, at).log!.message;
    const dense = attenuated('max');
    const byLight = planted(kind, BLOOM_COVERAGE_LINE);
    const byCoverage = unplanted(kind, 2 * BLOOM_COVERAGE_LINE);

    expect(bloomLevel(BLOOM_COVERAGE_LINE, plantLightTaken(byLight, dense.optics)[kind] * 100).leads).toBe('light');
    expect(message(byLight, dense)).toContain("of the plants' light");
    expect(message(byLight, dense)).not.toContain('coverage');
    expect(message(byCoverage, config)).toContain('coverage');
    expect(message(byCoverage, config)).not.toContain("plants' light");
  });

  it('names the verb that takes its kind out', () => {
    const message = (kind: AlgaeKind): string => bloomAlert(kind).check(planted(kind, 2 * BLOOM_COVERAGE_LINE), config).log!.message;
    expect(message('greenWater')).toContain('water change');
    expect(message('film')).toContain('scrub');
  });
});

describe('highAmmoniaAlert', () => {
  const at = (tanPpm: number, kh: number): SimulationState =>
    produce(createSimulation({ tankCapacity: CAPACITY, tapKh: kh }), (draft) => {
      draft.resources.ammonia = tanPpm * draft.resources.water;
    });

  it('reads free NH₃, so one test-kit reading fires in hard water and not in soft', () => {
    const soft = at(0.5, 1);
    const hard = at(0.5, 12);

    expect(getPh(hard.resources)).toBeGreaterThan(getPh(soft.resources));
    expect(highAmmoniaAlert.check(hard, config).log).not.toBeNull();
    expect(highAmmoniaAlert.check(soft, config).log).toBeNull();
  });

  it('fires at the first edge of a shrimp in the tank, short of the fish’s line', () => {
    const shrimp = { ...at(0, 5), colonies: [stockColony('cherry_shrimp', 10)] };
    const between = (ammoniaAlertLine(shrimp) + ammoniaAlertLine({ ...shrimp, colonies: [] })) / 2;
    const poisoned = produce(shrimp, (draft) => void (draft.resources.ammonia = between * draft.resources.water));
    expect(highAmmoniaAlert.check(poisoned, config).log).not.toBeNull();
    expect(highAmmoniaAlert.check({ ...poisoned, colonies: [] }, config).log).toBeNull();
  });

  it('draws its total-ammonia line lower as pH climbs', () => {
    expect(ammoniaAlertLine(at(0, 12))).toBeLessThan(ammoniaAlertLine(at(0, 1)));
  });
});

describe('checkAlerts', () => {
  it('registers every alert once', () => {
    expect(new Set(alerts.map((a) => a.id)).size).toBe(alerts.length);
    for (const { alert } of CASES) expect(alerts).toContain(alert);
  });

  it('is silent on a fresh tank', () => {
    const result = checkAlerts(createSimulation({ tankCapacity: CAPACITY }), config);

    expect(result.logs).toEqual([]);
    expect(Object.values(result.alertState).every((flag) => !flag)).toBe(true);
  });

  it('collects the logs that fire and merges every flag', () => {
    const state = produce(createSimulation({ tankCapacity: CAPACITY }), (draft) => {
      draft.resources.water = 10;
      draft.resources.co2 = CO2_EDGE + 5;
      draft.alertState.highCo2 = true;
    });
    const result = checkAlerts(state, config);

    expect(result.logs.map((l) => l.source)).toEqual(['evaporation']);
    expect(result.alertState.waterLevelCritical).toBe(true);
    expect(result.alertState.highCo2).toBe(true);
  });
});
