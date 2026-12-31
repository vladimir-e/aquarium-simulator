import { expect, it } from 'vitest';
import { bloomCoverage, getGhMass, getKhMass, getMassFromPpm, scaleOrganics, type AlgaeKind, type Organics, type SimulationState } from '../../index.js';
import { READING_IDS } from '../../readings/index.js';
import type { Side } from '../bands/bands.js';
import { GAUGES, gaugeOf, type GaugeId } from '../bands/gauges.js';
import { forecast, type Forecast } from '../hands/forecast.js';
import { reached, type Act } from '../hands/index.js';
import { lifeOf } from '../hands/keeping.js';
import { JUDGED, outOf, type Judged } from '../lenses/judging.js';
import { putsRight } from '../lenses/mends.js';
import { standingOf } from '../lenses/standing.js';
import type { LabTank } from '../terms.js';
import { fishOf, labTankOf, tankOf } from '../testing.js';
import { triesOf } from './remedies.js';
import { WORDS } from './words.js';

const HOME = tankOf(
  { tankCapacity: 150, filter: { enabled: true }, light: { enabled: true }, substrate: { type: 'gravel' }, initialTemperature: 25, roomTemperature: 22 },
  ...fishOf(6, 'neon_tetra'),
  ...fishOf(2, 'angelfish'),
  { type: 'addFish', species: 'guppy', size: 20 },
  { type: 'addColony', species: 'pest_snail', count: 30 },
  { type: 'addColony', species: 'nerite', count: 6 },
  { type: 'addColony', species: 'cherry_shrimp', count: 20 },
  { type: 'addColony', species: 'amano_shrimp', count: 6 },
  { type: 'addPlant', species: 'amazon_sword', initialSize: 95 },
  { type: 'addPlant', species: 'java_fern', initialSize: 60 },
  { type: 'addPlant', species: 'monte_carlo', initialSize: 60 }
);

const organics = (grams: number): Organics => scaleOrganics(HOME.equipment.substrate.organicReserve, grams / HOME.equipment.substrate.organicReserve.grams);

type Put = { resources?: Partial<SimulationState['resources']>; equipment?: { [D in keyof SimulationState['equipment']]?: Partial<SimulationState['equipment'][D]> }; environment?: Partial<SimulationState['environment']> };

const put = (state: SimulationState, { resources, equipment = {}, environment }: Put): SimulationState => ({
  ...state,
  resources: { ...state.resources, ...resources },
  environment: { ...state.environment, ...environment },
  equipment: { ...state.equipment, ...Object.fromEntries(Object.entries(equipment).map(([device, own]) => [device, { ...state.equipment[device as 'filter'], ...own }])) },
});

const { water } = HOME.resources;
const ppm = (of: number): number => getMassFromPpm(of, water);

const settled = put(HOME, { resources: { mediaNitrosomonas: 5000, mediaComammox: 20000, mediaNob: 20000, surfaceNob: 3000, surfaceComammox: 3000 } });
const rich = put(settled, {
  resources: { water: water * 0.8, ammonia: ppm(0.6), nitrite: ppm(0.3), nitrate: ppm(60), phosphate: ppm(4), potassium: ppm(15), iron: ppm(0.3), waste: organics(3), carrion: organics(1), food: organics(0.2) },
  equipment: { substrate: { organicReserve: organics(20) }, filter: { debris: organics(6) } },
});
const bloomed = (state: SimulationState, coverage: number): SimulationState => ({
  ...state,
  algae: Object.fromEntries(
    Object.entries(state.algae).map(([kind, bloom]) => {
      const budget = { ...HOME.plants[0]!.budget, ...bloom.budget, structure: 1 };
      const each = { ...bloom, condition: 100, budget };
      const covers = bloomCoverage({ ...state, algae: { ...state.algae, [kind]: each } }, kind as AlgaeKind);
      return [kind, { ...each, budget: { ...budget, structure: coverage / covers } }];
    })
  ) as SimulationState['algae'],
});
const hungry = (state: SimulationState): SimulationState => ({
  ...state,
  fish: state.fish.map((fish) => ({ ...fish, health: 60, budget: { ...fish.budget, reserve: fish.budget.reserve * 0.02 } })),
  colonies: state.colonies.map((colony) => ({ ...colony, condition: 60, budget: { ...colony.budget, reserve: colony.budget.reserve * 0.02 } })),
  plants: state.plants.map((plant) => ({ ...plant, condition: 50, budget: { ...plant.budget, reserve: 0, stores: { nitrate: 0, phosphate: 0, potassium: 0, iron: 0 } } })),
});

const CO2_ON = { enabled: true, schedule: { startHour: 0, duration: 24 } };

/** Tanks with something wrong with every figure, on either side of its band, and one with nobody in it. */
const TANKS: LabTank[] = [
  bloomed(rich, 40),
  put(rich, { equipment: { filter: { enabled: false } }, resources: { oxygen: 3, ammonia: ppm(1.5), carrion: organics(4) } }),
  put(settled, { equipment: { filter: { enabled: false } }, resources: { nitrite: ppm(3) } }),
  put(settled, { equipment: { filter: { enabled: false } }, resources: { ammonia: ppm(1.5) } }),
  hungry(put(HOME, { equipment: { light: { enabled: false } } })),
  hungry(put(HOME, { resources: { nitrate: 0, phosphate: 0 } })),
  put(settled, { resources: { temperature: 17 }, environment: { roomTemperature: 17, tapWaterTemperature: 25 }, equipment: { heater: { enabled: false } } }),
  put(settled, { resources: { temperature: 34 }, environment: { roomTemperature: 28, tapWaterTemperature: 20 }, equipment: { heater: { enabled: true, targetTemperature: 32 } } }),
  put(settled, { resources: { kh: getKhMass(0.4, water), gh: getGhMass(1, water), co2: 45 }, environment: { tapKh: 5, tapGh: 8 }, equipment: { co2Generator: CO2_ON } }),
  put(settled, { resources: { water: water * 0.3, kh: getKhMass(20, water * 0.3), gh: getGhMass(28, water * 0.3) }, environment: { tapKh: 3, tapGh: 5 } }),
  put(settled, { resources: { co2: 0.1 } }),
  put(settled, { resources: { co2: 0.1 }, equipment: { co2Generator: { ...CO2_ON, bubbleRate: 0.5 } } }),
  tankOf({ tankCapacity: 20, tapKh: 1, tapGh: 2, tapWaterTemperature: 25 }, ...fishOf(1, 'neon_tetra')),
  tankOf({ tankCapacity: 20, tapKh: 14, tapWaterTemperature: 25 }, ...fishOf(1, 'neon_tetra')),
  { ...settled, fish: [], colonies: [] },
  tankOf({ substrate: { type: 'gravel' }, light: { enabled: true } }, ...Array.from({ length: 3 }, () => ({ type: 'addPlant', species: 'amazon_sword', initialSize: 100 }) as const)),
].map((state) => labTankOf(state));

const runs = new Map<LabTank, Map<string, Forecast>>(TANKS.map((tank) => [tank, new Map()]));

function runOf(tank: LabTank, name: string, state: SimulationState): Forecast {
  const known = runs.get(tank)!;
  const run = known.get(name) ?? forecast(lifeOf({ ...tank, state }));
  known.set(name, run);
  return run;
}

/** By how much each way of an act moves a figure in the hour it moves it most, by the least of it that is told. */
function movesOf(gauge: GaugeId, act: Act, tank: LabTank): { most: number; mean: number }[] {
  const left = runOf(tank, 'left', tank.state)[gauge];
  return triesOf(act, tank).map((reach) => {
    const done = runOf(tank, JSON.stringify(reach), reached(tank.state, reach))[gauge];
    const apart = left.map((value, hour) => ((done[hour] ?? 0) - (value ?? 0)) * 10 ** GAUGES[gauge].digits);
    return { most: Math.max(...apart.map(Math.abs)), mean: apart.reduce((sum, value) => sum + value, 0) };
  });
}

it('every act listed for a reading moves it, in some tank', () => {
  const idle = READING_IDS.flatMap((id) => WORDS[id].acts.filter((act) => !TANKS.some((tank) => movesOf(gaugeOf(id), act, tank).some(({ most }) => most >= 1))).map((act) => `${id}: ${JSON.stringify(act)}`));
  expect(idle, 'An act that moves nothing: take it out of `acts` in WORDS, src/lab/page/words.ts.').toEqual([]);
}, 240_000);

const isOutOn = (tank: LabTank, gauge: Judged, side: Side): boolean => {
  const { reads, edges } = standingOf(tank);
  return outOf(gauge, reads[gauge], edges)?.side === side;
};

it('every act a figure is put right by brings it back toward its band, in some tank', () => {
  const idle = JUDGED.flatMap((gauge) =>
    (['low', 'high'] as const)
      .filter((side) => TANKS.some((tank) => standingOf(tank).edges[gauge]?.[side]))
      .flatMap((side) => {
        const acts = putsRight(gauge, side);
        const wrong = TANKS.filter((tank) => isOutOn(tank, gauge, side));
        if (acts.length > 0 && wrong.length === 0) return [`${gauge} ${side}: no tank of this test is out on it`];
        const mends = (act: Act): boolean => wrong.some((tank) => movesOf(gauge, act, tank).some(({ most, mean }) => most >= 1 && (side === 'low' ? mean > 0 : mean < 0)));
        return acts.filter((act) => !mends(act)).map((act) => `${gauge} ${side}: ${JSON.stringify(act)}`);
      })
  );
  expect(idle, 'An act that mends nothing: take it out of MENDS in src/lab/lenses/mends.ts.').toEqual([]);
}, 240_000);
