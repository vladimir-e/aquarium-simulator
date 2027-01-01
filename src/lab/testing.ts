import type { StoreApi } from 'zustand';
import { DEFAULT_CONFIG, applyAction, bloomCoverage, createSimulation, frySize, type Action, type SimulationConfig, type SimulationState } from '../index.js';
import { historyOf, openKeeper, type Keeper } from '../keeper/index.js';
import { PRESETS, type PresetId } from '../presets/index.js';
import { passHour } from '../readings/index.js';
import { DAY } from './figures.js';
import { REPAIR, recordedDay, type Fare, type FaredHour, type JudgedHour } from './run/day.js';
import { noDays } from './run/days.js';
import { hourOf, type LastHour } from './run/hour.js';
import type { Species } from './draw/catalogue.js';
import type { Pen } from './draw/pen.js';
import { candidatesFor } from './hands/candidates.js';
import { forecastOf, twoDaysOf, type Forecast } from './hands/forecast.js';
import { HANDS } from './hands/index.js';
import { carryOn, lifeOf } from './hands/keeping.js';
import { LEFT, runName, tableOf, type Table } from './lenses/advice.js';
import { once } from './once.js';
import { createLab, type Lab } from './tank/lab.js';
import { carried, handled } from './tank/tank.js';
import type { RunTank } from './tank/runner.js';
import { freshTank, openFresh } from './grow/fresh.js';
import type { DeviceId, LabTank, Reach } from './terms.js';

await Promise.all(PRESETS.map(({ id }) => openFresh(id)));

/** Where a canvas throws: at which arguments of a call it takes no number under nothing. */
const RADII: Record<string, readonly number[]> = { arc: [2], ellipse: [2, 3], arcTo: [4], createRadialGradient: [2, 5], roundRect: [4] };

const gradient = {
  addColorStop: (offset: number): void => {
    if (!(offset >= 0 && offset <= 1)) throw new Error(`addColorStop(${offset})`);
  },
};

export interface TestPen {
  pen: Pen;
  marks: () => number;
  /** How each picture was laid down, and at what alpha. */
  pictures: { image: HTMLCanvasElement; alpha: number }[];
}

/** A pen that counts the marks it makes, and throws where a canvas would or where it would draw nothing without a word. */
export function testPen(): TestPen {
  let marks = 0;
  const pictures: TestPen['pictures'] = [];
  const pen = new Proxy({ globalAlpha: 1 } as Record<string, unknown>, {
    get: (own, name: string): unknown =>
      own[name] ??
      ((...args: unknown[]): unknown => {
        const says = `${name}(${args.join()})`;
        for (const arg of args) if (typeof arg === 'number' && !Number.isFinite(arg)) throw new Error(says);
        for (const at of RADII[name] ?? []) if ((args[at] as number) < 0) throw new Error(says);
        if (name === 'drawImage') pictures.push({ image: args[0] as HTMLCanvasElement, alpha: own.globalAlpha as number });
        if (['fill', 'stroke', 'fillRect', 'strokeRect'].includes(name)) marks++;
        return name.startsWith('create') ? gradient : undefined;
      }),
  });
  return { pen: pen as unknown as Pen, marks: () => marks, pictures };
}

/** A tank a test builds: new, at 2 pm, with what these actions put in it. Every one has to take. */
export function tankOf(kit: Partial<SimulationConfig>, ...actions: Action[]): SimulationState {
  return acted({ ...createSimulation({ tankCapacity: 150, ...kit }, 1), tick: 14 }, ...actions);
}

const acted = (tank: SimulationState, ...actions: Action[]): SimulationState =>
  actions.reduce((state, action) => {
    const { state: after } = applyAction(state, action, DEFAULT_CONFIG);
    if (after === state) throw new Error(`The tank does not take ${JSON.stringify(action)}`);
    return after;
  }, tank);

export const fishOf = (count: number, species: Extract<Action, { type: 'addFish' }>['species']): Action[] =>
  Array.from({ length: count }, () => ({ type: 'addFish', species, size: 60 }));

/** A tank as the lab holds it, from its state and as much of its record as a test writes. */
export const labTankOf = (state: SimulationState, own: Partial<LabTank> = {}): LabTank => ({
  state,
  keeper: { schedule: [] },
  taken: [],
  history: historyOf(state, DEFAULT_CONFIG),
  hour: null,
  day: [],
  days: noDays(),
  done: [],
  ...own,
});

/** One hour done to someone, as a test writes it: where it left them is worked out. */
type Dealt = Partial<Pick<Fare, 'costs'>> & { earned?: number };

/** The last hours of a tank as a test writes them, by who went through them and how many hours ago each ended: they end on the tank as it stands. One dealt a whole day held still through the day before it. */
export function livedDay(state: SimulationState, deal: (ago: number, who: { species: Species; id: string }) => Dealt | null, hours = DAY): JudgedHour[] {
  const held: { species: Species; id: string; condition: number }[] = [
    ...state.fish.map(({ species, id, health }) => ({ species, id, condition: health })),
    ...state.colonies.map(({ species, condition }) => ({ species, id: species, condition })),
    ...state.plants,
  ];
  const day = Array.from({ length: 2 * DAY }, (_, ago): FaredHour => ({ tick: state.tick - ago, fares: {} }));
  for (const { species, id, condition } of held) {
    let left = condition;
    day.forEach(({ fares }, ago) => {
      const dealt = ago < hours ? deal(ago, { species, id }) : hours === DAY && deal(DAY - 1, { species, id }) ? {} : null;
      if (!dealt) return;
      const { costs = {}, earned = 0 } = dealt;
      (fares[species] ??= {})[id] = { condition: left, costs, gains: { [REPAIR]: earned } };
      left += Object.values(costs).reduce((sum, points) => sum + points, 0) - earned;
    });
  }
  return recordedDay([], day.reverse());
}

/** Two days of a tank, by what came of them. */
interface Ahead {
  told: Forecast;
  /** The tank as they leave it. */
  ends: SimulationState;
  takenOut: ReadonlySet<string>;
}

const runsOf = once((_: LabTank) => new Map<string, Ahead>());

/** The two days ahead of a tank, left alone or with an act done, lived once however often they are asked for. */
export function ahead(tank: LabTank, reach?: Reach): Ahead {
  const [runs, name] = [runsOf(tank), reach ? runName(reach) : LEFT];
  const known = runs.get(name);
  if (known) return known;
  const lived = twoDaysOf(lifeOf(reach ? handled(tank, reach) : tank));
  const run = { told: forecastOf(lived), ends: lived.hours.at(-1)!, takenOut: new Set([...lived.takenOut.values()].flat()) };
  runs.set(name, run);
  return run;
}

/** Every act on a tank tried two days ahead, once however often it is asked for. */
export const tableFor = once((tank: LabTank): Table =>
  tableOf(tank, { [LEFT]: ahead(tank).told, ...Object.fromEntries(candidatesFor(tank).map((reach) => [runName(reach), ahead(tank, reach).told])) })!
);

/** A tank some hours on, under its keeper. */
export const livedOn = (tank: LabTank, hours: number): LabTank => (hours === 0 ? tank : carried(tank, carryOn(lifeOf(tank), tank.state.tick + hours)));

/** A tank with a device set so by hand. */
export const setTo = (tank: LabTank, device: DeviceId, settings: object): LabTank => handled(tank, { hand: device, settings: { ...(HANDS[device].start(tank.state, tank.keeper) as object), ...settings } });

/** The hour that opens from a tank, its keeper seeing to it first. */
export const hourFrom = (state: SimulationState, keeper: Keeper): LastHour => hourOf(passHour(state, DEFAULT_CONFIG, openKeeper(state, keeper, DEFAULT_CONFIG)));

export const BUSY_ID: PresetId = 'overcrowded';

/** A tank with something in it for every verb: fry, a body, film on the glass, room on the floor, a slipped waterline. */
function busy(): LabTank {
  const tank = freshTank(BUSY_ID);
  const { state } = tank;
  const { film } = state.algae;
  const thicker = 40 / bloomCoverage(state, 'film');
  const grown = {
    ...state,
    resources: { ...state.resources, water: state.resources.water * 0.93, carrion: { ...state.equipment.substrate.organicReserve } },
    algae: { ...state.algae, film: { ...film, budget: { ...film.budget, structure: film.budget.structure * thicker } } },
  };
  return {
    ...tank,
    state: acted(
      grown,
      { type: 'addFish', species: 'guppy', size: frySize('guppy') + 1 },
      { type: 'addPlant', species: 'java_fern', initialSize: 95 },
      { type: 'addPlant', species: 'anubias', initialSize: 90 },
      { type: 'addColony', species: 'nerite', count: 8 }
    ),
  };
}

export const BUSY = busy();

/** A lab with one tank open, that runs nothing unless it is given how. */
export function labWith(tank: LabTank, run: RunTank = () => new Promise<never>(() => {})): StoreApi<Lab> {
  return createLab(run, () => {}, { load: () => Promise.resolve({ tanks: {}, outdated: [] }), keep: () => {}, forget: () => {} }, { tanks: { [BUSY_ID]: tank }, outdated: [] });
}
