import {
  FILTER_SPECS,
  createHardscapeItem,
  createSimulation,
  calculateHardscapeSlots,
  liftHardscape,
  placeHardscape,
  rescape,
  settlePassiveResources,
  DEFAULT_CONFIG,
  HARDSCAPE_SURFACE,
  SUBSTRATE_SURFACE_PER_LITER,
  type HardscapeType,
  type SimulationState,
  type SubstrateType,
} from '../../index.js';
import { LITERS_PER_GALLON } from '../figures.js';
import { numberOf } from '../draw/random.js';
import type { BuildId } from '../terms.js';
import { hand, picks, withCurrent, type Hand } from './hand.js';

const PIECES = Object.keys(HARDSCAPE_SURFACE) as HardscapeType[];

const PIECE: Record<HardscapeType, { name: string; does: string }> = {
  neutral_rock: { name: 'dark stone', does: 'It does nothing to the water: a place to hide and for film to grow.' },
  calcite_rock: { name: 'limestone', does: 'It dissolves in soft water, and raises KH and GH as it does.' },
  driftwood: { name: 'driftwood', does: 'It leaches tannins for months, and they spend KH and lower pH.' },
  plastic_decoration: { name: 'ornament', does: 'It does nothing to the water.' },
};

const BEDS = Object.keys(SUBSTRATE_SURFACE_PER_LITER) as SubstrateType[];

const BED: Record<SubstrateType, { name: string; does: string }> = {
  none: { name: 'bare glass', does: 'Nothing to root in and nothing to vacuum.' },
  sand: { name: 'sand', does: 'It holds no food of its own.' },
  gravel: { name: 'gravel', does: `It holds no food of its own, and room for ${Number((SUBSTRATE_SURFACE_PER_LITER.gravel / SUBSTRATE_SURFACE_PER_LITER.sand).toFixed(1))} times the bacteria sand has.` },
  aqua_soil: { name: 'planted soil', does: 'It comes full of plant food, leaches ammonia for weeks and takes KH out of the water.' },
};

const SIZES = [5, 10, 15, 20, 29, 40, 55, 75, 125, 180];

const sizeNow = ({ tank }: SimulationState): number => Math.round(tank.capacity / LITERS_PER_GALLON);

/** Each piece takes the lowest number no other has, and stands where that number has its place. */
function freeId(items: readonly { id: string }[]): string {
  const taken = items.map(({ id }) => numberOf(id));
  let n = 0;
  while (taken.includes(n)) n++;
  return `piece-${n}`;
}

/** This tank's fittings on a new one. The engine makes tanks empty, so nothing that lives or is dissolved comes along. */
function refit({ equipment, environment, resources, rng }: SimulationState, gallons: number): SimulationState {
  const tankCapacity = gallons * LITERS_PER_GALLON;
  const { filter, substrate, hardscape, autoDoser, heater, co2Generator, ...rest } = equipment;
  const fresh = createSimulation(
    {
      ...rest,
      ...environment,
      tankCapacity,
      initialTemperature: resources.temperature,
      heater: { ...heater, isOn: false },
      co2Generator: { ...co2Generator, isOn: false },
      autoDoser: { ...autoDoser, dosedToday: false },
      filter: { enabled: filter.enabled, type: filter.type },
      substrate: { type: substrate.type },
      hardscape: { items: hardscape.items.slice(0, calculateHardscapeSlots(tankCapacity)) },
    },
    rng.seed
  );
  return settlePassiveResources(fresh, DEFAULT_CONFIG.optics);
}

const pieceName = ({ equipment }: SimulationState, id: string): string => {
  const { items } = equipment.hardscape;
  const piece = items.find((item) => item.id === id);
  if (!piece) return 'stone';
  const alike = items.filter(({ type }) => type === piece.type);
  const { name } = PIECE[piece.type];
  return alike.length === 1 ? name : `${name} ${alike.indexOf(piece) + 1}`;
};

export const BUILDING: Record<BuildId, Hand> = {
  placeHardscape: hand<{ piece: HardscapeType }>({
    name: 'Add stone or wood',
    start: ({ equipment, tank }) => (equipment.hardscape.items.length < tank.hardscapeSlots ? { piece: 'driftwood' } : 'no room'),
    do: (state, { piece }) => placeHardscape(state, createHardscapeItem(freeId(state.equipment.hardscape.items), piece)),
    refusal: ({ tank }) => `This tank has room for ${tank.hardscapeSlots} pieces, and holds them.`,
    title: ({ piece }) => `Add ${piece === 'driftwood' || piece === 'calcite_rock' ? '' : 'a '}${PIECE[piece].name}`,
    button: () => 'Put it in',
    note: ({ piece }) => PIECE[piece].does,
    controls: ({ piece }) => [{ kind: 'pick', label: 'Piece', options: picks(PIECES, piece, (each) => PIECE[each].name, (each) => ({ piece: each })) }],
    moves: ['pieces', 'kh', 'gh', 'ph', 'co2', 'film'],
    follow: () => 'ph',
  }),

  liftHardscape: hand<{ id: string }>({
    name: 'Lift stone or wood out',
    start: ({ equipment }) => (equipment.hardscape.items[0] ? { id: equipment.hardscape.items[0].id } : 'none in it'),
    do: (state, { id }) => liftHardscape(state, id),
    title: ({ id }, state) => `Lift the ${pieceName(state, id)} out`,
    button: () => 'Lift it out',
    note: () => 'The film and bacteria on it leave with it, and the bed it sat on is stirred up.',
    controls: ({ id }, state) => [
      {
        kind: 'pick',
        label: 'Piece',
        options: picks(state.equipment.hardscape.items.map((item) => item.id), id, (each) => pieceName(state, each), (each) => ({ id: each })),
      },
    ],
    moves: ['pieces', 'waste', 'mulm', 'ammoniaBacteria', 'nitriteBacteria', 'film'],
    follow: () => 'ammonia',
  }),

  bed: hand<{ type: SubstrateType }>({
    name: 'Change the bed',
    start: ({ equipment }) => ({ type: equipment.substrate.type === 'aqua_soil' ? 'gravel' : 'aqua_soil' }),
    do: (state, { type }) => rescape(state, type),
    refusal: (_, { type }) => `The bed is ${BED[type].name} already.`,
    title: ({ type }) => (type === 'none' ? 'Take the bed out' : `Lay a bed of ${BED[type].name}`),
    button: ({ type }) => (type === 'none' ? 'Take it out' : 'Lay it'),
    note: ({ type }) => `${BED[type].does} The old bed goes out with the bacteria that lived in it.`,
    controls: ({ type }) => [{ kind: 'pick', label: 'Bed', options: picks(BEDS, type, (each) => BED[each].name, (each) => ({ type: each })) }],
    moves: ['mulm', 'ammoniaBacteria', 'ammonia', 'bedNitrate', 'kh', 'ph'],
    follow: () => 'ammonia',
  }),

  size: hand<{ gallons: number }>({
    name: 'Change the size',
    start: (state) => ({ gallons: SIZES.find((size) => size > sizeNow(state)) ?? SIZES.at(-2)! }),
    do: (state, { gallons }) => (gallons === sizeNow(state) ? state : refit(state, gallons)),
    refusal: (_, { gallons }) => `The tank holds ${gallons} gallons already.`,
    title: ({ gallons }) => `Start a ${gallons} gallon tank`,
    button: () => 'Start the new tank',
    note: ({ gallons }, { equipment: { filter, hardscape } }) => {
      const liters = gallons * LITERS_PER_GALLON;
      const [pieces, room] = [hardscape.items.length, calculateHardscapeSlots(liters)];
      const stones = pieces === 0 ? '' : pieces <= room ? `, and ${pieces === 1 ? 'its one piece' : `all ${pieces} pieces`} of stone and wood` : `, but only ${room} of its ${pieces} pieces of stone and wood: it has no room for more`;
      const small = filter.enabled && liters > FILTER_SPECS[filter.type].maxCapacityLiters;
      return `The clock goes back to the first day. The kit and the kind of bed come along${stones}.${small ? ' The filter is made for a smaller tank than that.' : ''}`;
    },
    leavesBehind: 'Everything alive stays behind, with the water, the bacteria, the history and the record of what was done. It cannot be undone.',
    controls: ({ gallons }, state) => [
      { kind: 'pick', label: 'Gallons', options: picks(withCurrent(SIZES, sizeNow(state)), gallons, String, (each) => ({ gallons: each })) },
    ],
    moves: ['water', 'fish', 'plants', 'ammoniaBacteria', 'nitrate', 'flow'],
    follow: () => 'ammonia',
  }),
};
