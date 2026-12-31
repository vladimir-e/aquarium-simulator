import { DEFAULT_CONFIG } from '../../index.js';
import { READINGS } from '../../readings/index.js';
import type { Point } from '../draw/pen.js';
import { severityOf, sideOut, worst, type Edge, type Edges, type Severity } from '../bands/bands.js';
import { GAUGES, GAUGE_IDS, say, type Gauge, type GaugeId, type Reads } from '../bands/gauges.js';
import { anchors } from '../scene/anchors.js';
import { camera, type Shot, type Spot3 } from '../scene/camera.js';
import { FILTERS } from '../scene/devices.js';
import { bedHeight, lampLit, type Animal, type Scene } from '../scene/scene.js';
import type { LabTank } from '../terms.js';
import { AMOUNTS, sayAmount, sayAmountWithUnit, shows } from './amounts.js';
import { flowsOf, widthsOf, type Flow, type Rest } from './flows.js';
import { isMediaAtFault, leadersOf, type Leader, type VesselStates } from './leaders.js';
import type { End, Lens, PlaceId, VesselSpec } from './lenses.js';
import { recordOf, standingOf } from './standing.js';
import { alongPath, bowed, rimOf, type Path } from './path.js';

/** The width of a line of text, in pixels, in one of the overlay's own hands. */
export type Measure = (text: string, hand: Hand) => number;
export type Hand = 'amount' | 'name' | 'title' | 'line';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PlacedVessel {
  id: GaugeId;
  x: number;
  y: number;
  /** The same place across, of the tank's width from its middle. */
  across: number;
  radius: number;
  value: string;
  unit: string;
  name: string;
  severity: Severity | null;
  /** 0–1 of its glass. */
  fill: number;
  /** Where its band ends, on the same measure. */
  ticks: number[];
  nameBox: Box;
  /** What the flows drawn leave out, as it is written under the name. */
  rest: { says: string; box: Box } | null;
}

/** An end of a ribbon that goes where some animals go. */
interface Trailing {
  end: 'from' | 'to';
  ids: string[];
  /** Where it is laid out from: the middle of their places. */
  rest: Point;
}

export interface Ribbon {
  id: string;
  path: Path;
  width: number;
  isWrong: boolean;
  trailing: Trailing | null;
  label: { text: string; share: number; width: number };
  says: string;
}

export interface PlacedLeader {
  id: string;
  title: string;
  line: string;
  isWrong: boolean;
  at: Point;
  animal: string | null;
  box: Box;
}

export interface Note {
  text: string;
  x: number;
  y: number;
  width: number;
}

export interface Picture {
  vessels: PlacedVessel[];
  ribbons: Ribbon[];
  leaders: PlacedLeader[];
  notes: Note[];
  /** Everything folded, told in full: how much, on which side, by what. */
  told: string[];
  /** The filter's media take the stain. */
  isMediaStained: boolean;
}

export const LABEL_HEIGHT = 20;
const NAME_HEIGHT = 19;
const REST_HEIGHT = 15;
const LEADER_HEIGHT = 38;
const RADIUS = { usual: 27, large: 31 } as const;

/** What of a picture a lens may write on, and how large. */
export interface Room {
  /** The edges a label keeps inside. */
  edges: Box;
  /** What something else has of it already. */
  taken: readonly Box[];
  /** Where the row of leaders under the tank starts and ends. */
  row: readonly [from: number, to: number];
  /** Its glasses and the room about them, to those of the large tank. */
  scale: number;
}

const overlap = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

const outside = (box: Box, room: Box): number => box.width * box.height - overlap(box, room);

const PLENTY = 1.2;

/** How full a glass stands: against its band, from nothing where the band runs over many times its own foot; without a band, against the most on record. */
function measureOf(id: GaugeId, edges: Edges, record: number): (value: number) => number {
  const { unit }: Gauge = GAUGES[id];
  if (unit === '%') return (value) => value / 100;
  const { low, high } = edges[id] ?? {};
  if (!high) return (value) => value / (record * PLENTY || 1);
  if (low && high.alert < low.alert * 3) {
    const room = (high.alert - low.alert) * 0.15;
    return (value) => (value - low.alert + room) / (high.alert - low.alert + 2 * room);
  }
  return (value) => value / (high.alert * PLENTY);
}

const mostOnRecord = (id: GaugeId, { history }: LabTank, now: number): number => {
  const read = recordOf(id, history);
  return history.ticks.reduce((most, _, sample) => Math.max(most, read(sample) ?? most), now);
};

const HANGING: Partial<Record<string, string>> = { '%': 'of 100' };

interface Ground {
  /** Pixels here for so many on the large tank. */
  px: (large: number) => number;
  scene: Scene;
  at: (spot: Spot3) => Point;
}

function placeVessel(spec: VesselSpec, { scene, at, px }: Ground): { at: Point; across: number } {
  const { box, kit } = scene;
  const isBeside = kit.filter !== null && FILTERS[kit.filter.type].stands === 'beside';
  if (spec.overFilter && isBeside) {
    const media = FILTERS[kit.filter!.type].media(scene);
    const [x] = at(media);
    const [, top] = at([media[0], media[1] / 0.48, media[2]]);
    return { at: [x + px(6), top - px(46)], across: 0.5 };
  }
  const [across, up] = (!isBeside && spec.crowded) || spec.at;
  return { at: at([across * box.width, up * box.height, box.depth * 0.11]), across };
}

/** The animals a flow is drawn to: the heaviest kind here. */
function crowdOf({ animals, box }: Scene): Animal[] {
  const weights = new Map<string, number>();
  for (const { species, length } of animals) weights.set(species, (weights.get(species) ?? 0) + length ** 3);
  const [heaviest] = [...weights].sort((a, b) => b[1] - a[1])[0] ?? [];
  const kind = animals.filter(({ species }) => species === heaviest);
  if (kind[0]?.level === 'school') return kind;
  const off = (one: Animal): number => Math.abs(one.x / box.width + 0.05);
  return [...kind].sort((a, b) => off(a) - off(b)).slice(0, 1);
}

const middleOf = (points: Point[]): Point => [points.reduce((sum, [x]) => sum + x, 0) / points.length, points.reduce((sum, [, y]) => sum + y, 0) / points.length];

/** Places with no spot of their own: each is taken beside the vessel its flow runs to or from. */
const BESIDE = { bed: -0.15, air: 0.18, rim: -0.09 } as const satisfies Partial<Record<PlaceId, number>>;

type Places = Record<PlaceId, { at: Point; animals?: string[] } | null> & { beside: (place: keyof typeof BESIDE, across: number) => Point };

/** The plant a flow is drawn to: a tall one, well over to the right. */
function plantOf({ plants, box }: Scene): Scene['plants'][number] | null {
  const tallest = Math.max(0, ...plants.map(({ height }) => height));
  const off = ({ x }: { x: number }): number => Math.abs(x / box.width - 0.33);
  return plants.filter(({ height }) => height >= tallest / 2).reduce<Scene['plants'][number] | null>((a, b) => (a && off(a) <= off(b) ? a : b), null);
}

/** Where each place stands on the picture; null for one the tank does not have. */
function placesOf({ scene, at, px }: Ground): Places {
  const { box, waterline, hardscape } = scene;
  const { filter, heater, diffuser, bed, glass } = anchors(scene);
  const spot = (place: Spot3 | null, dx = 0): { at: Point } | null => {
    if (!place) return null;
    const [x, y] = at(place);
    return { at: [x + dx, y] };
  };
  const piece = (isIt: (type: string) => boolean): { at: Point } | null => {
    const found = hardscape.find(({ type }) => isIt(type));
    return found ? spot([found.x, found.y + 2.2 * found.scale, found.z]) : null;
  };
  const crowd = crowdOf(scene);
  const plant = plantOf(scene);
  const beside: Places['beside'] = (place, across) => {
    const x = Math.max(-0.46, Math.min(0.46, across)) * box.width;
    if (place === 'bed') return at([x, bedHeight(scene, x, 0), 0]);
    const [ax, ay] = at(place === 'air' ? [x, waterline, box.depth * 0.5] : [x, box.height, box.depth * 0.4]);
    return [ax, ay - px(place === 'air' ? 46 : 34)];
  };
  return {
    animals: crowd.length > 0 ? { at: middleOf(crowd.map(({ x, y, z }) => at([x, y, z]))), animals: crowd.map(({ id }) => id) } : null,
    beside,
    plants: plant && spot([plant.x, plant.y + plant.height * 0.55, plant.z]),
    bed: spot([-box.width * 0.29, bed[1], 0]),
    glass: spot([-box.width * 0.46, glass[1] * 0.75, 0]),
    filter: spot(filter),
    surface: spot([box.width * 0.17, waterline, box.depth * 0.5]),
    air: { at: beside('air', 0) },
    rim: { at: beside('rim', 0) },
    heater: spot(heater),
    room: spot([-box.width / 2, box.height * 0.55, 0], -px(30)),
    wood: piece((type) => type === 'driftwood'),
    stone: piece((type) => type === 'calcite_rock'),
    diffuser: spot(diffuser),
    water: spot([-box.width * 0.17, box.height * 0.3, 0]),
  };
}

/** Over the rim and down the hoses to a filter that stands beside the tank. */
function overRim(from: Point, { scene, at, px }: Ground, media: Point): Path {
  const { box } = scene;
  const rim = at([box.width / 2 + 2.2, box.height + 2.6, box.depth * 0.44]);
  const [x, y] = [media[0] - px(30), media[1]];
  return [
    [from, [from[0] + px(90), from[1] - px(70)], [rim[0] - px(60), rim[1] - px(16)], rim],
    [rim, [rim[0] + px(60), rim[1] + px(16)], [x - px(6), y - px(150)], [x, y]],
  ];
}

const isPlace = (end: End): end is readonly PlaceId[] => Array.isArray(end);

/** Shares of the way along a ribbon its figure may stand at, best first: about the middle, or nearer the end that keeps still. */
const outFrom = (best: number): number[] => Array.from({ length: 21 }, (_, i) => i / 20).sort((a, b) => Math.abs(a - best) - Math.abs(b - best));
const STANDS = {
  still: outFrom(0.5),
  overRim: outFrom(0.4).filter((share) => share < 0.48),
  from: outFrom(0.62),
  to: outFrom(0.38),
} as const;

function roomiest(boxes: { share: number; box: Box }[], edges: Box, taken: readonly Box[]): { share: number; box: Box } {
  const cost = (box: Box): number => outside(box, edges) + taken.reduce((sum, other) => sum + overlap(box, other), 0);
  let best = boxes[0]!;
  for (const each of boxes) if (cost(each.box) < cost(best.box)) best = each;
  return best;
}

/** One animal for each leader that names some, picked so that their labels can hang side by side. */
function pickAnimals(leaders: Leader[], { animals, box }: Scene): Map<Leader, Animal> {
  const kinds = leaders.flatMap((leader) => {
    const { names } = leader;
    const ones = 'animals' in names ? animals.filter(({ id }) => names.animals.includes(id)) : [];
    return ones.length > 0 ? [{ leader, ones, middle: ones.reduce((sum, { x }) => sum + x, 0) / ones.length }] : [];
  });
  kinds.sort((a, b) => a.middle - b.middle);
  return new Map(
    kinds.map(({ leader, ones }, i) => {
      const target = ((i + 0.5) / kinds.length - 0.5) * 0.8 * box.width;
      return [leader, ones.reduce((a, b) => (Math.abs(b.x - target) < Math.abs(a.x - target) ? b : a))];
    })
  );
}

/** Leaders in a row under the tank, in the order of what they name, none over another. */
function inRow(leaders: { leader: Leader; at: Point; width: number }[], [left, right]: Room['row'], y: number): Map<Leader, Box> {
  const GAP = 10;
  const row = [...leaders].sort((a, b) => a.at[0] - b.at[0]);
  const xs: number[] = [];
  let from = left;
  row.forEach(({ at, width }, i) => {
    xs[i] = Math.max(from, at[0] - 26);
    from = xs[i]! + width + GAP;
  });
  let until = right;
  for (let i = row.length - 1; i >= 0; i--) {
    xs[i] = Math.min(xs[i]!, until - row[i]!.width);
    until = xs[i]! - GAP;
  }
  return new Map(row.map(({ leader, width }, i) => [leader, { x: xs[i]!, y, width, height: LEADER_HEIGHT }]));
}

export interface Subject {
  lens: Lens;
  tank: LabTank;
  scene: Scene;
  shot: Shot;
  room: Room;
  measure: Measure;
}

/** Everything a lens lays over a tank, worked out from the tank alone: the same tank looks the same every time. */
export function pictureOf({ lens, tank, scene, shot, room, measure }: Subject): Picture {
  const { state, hour } = tank;
  const project = camera(scene.box, shot);
  const ground: Ground = { px: (large) => large * room.scale, scene, at: (spot) => project(...spot).slice(0, 2) as unknown as Point };
  const { at, px } = ground;
  const places = placesOf(ground);
  const { edges, reads: read } = standingOf(tank);
  const here = lens.vessels.filter(({ id }) => read[id] !== null);
  const states = statesOf(read, edges);
  const { flows, rest } = hour ? flowsOf({ ...lens, vessels: here }, hour) : { flows: [], rest: [] };

  const vessels = here.map((spec): PlacedVessel => {
    const { id, name = GAUGES[id].name } = spec;
    const { at: [x, y], across } = placeVessel(spec, ground);
    const radius = px(spec.large ? RADIUS.large : RADIUS.usual);
    const value = read[id]!;
    const measured = measureOf(id, edges, mostOnRecord(id, tank, value));
    const { low, high } = edges[id] ?? {};
    const severity = states[id] ?? null;
    const width = measure(name, 'name') + (severity && severity !== 'safe' ? 30 : 14);
    const { unit }: Gauge = GAUGES[id];
    return {
      id,
      x,
      y,
      across,
      radius,
      value: say(id, value),
      unit: HANGING[unit] ?? unit,
      name,
      severity,
      fill: Math.max(0.04, Math.min(1, measured(value))),
      ticks: [low, high].filter((edge): edge is Edge => edge !== undefined).map(({ watch }) => measured(watch)).filter((share) => share > 0.02 && share < 0.98),
      nameBox: { x: x - width / 2, y: y + radius + 5, width, height: NAME_HEIGHT },
      rest: restOf(rest.filter(({ vessel }) => vessel === id), [x, y + radius + 5 + NAME_HEIGHT + 2], measure),
    };
  });
  const vesselOf = (id: GaugeId): PlacedVessel | undefined => vessels.find((one) => one.id === id);

  const taken: Box[] = [
    ...room.taken,
    ...vessels.flatMap(({ x, y, radius, nameBox, rest: left }) => [{ x: x - radius, y: y - radius, width: 2 * radius, height: 2 * radius }, nameBox, ...(left ? [left.box] : [])]),
  ];

  const { edges: walls } = room;
  const foot = walls.y + walls.height - LEADER_HEIGHT;
  const floor = Math.min(foot, at([0, 0, 0])[1] + px(16));
  const [edge] = at([scene.box.width / 2, 0, scene.box.depth]);
  const texts = leadersOf(lens.leaders, tank, states);
  const chosen = pickAnimals(texts, scene);
  const named = texts.flatMap((leader) => {
    const { names } = leader;
    const animal = chosen.get(leader);
    const point = 'place' in names ? places[names.place]?.at : animal && at([animal.x, animal.y, animal.z]);
    if (!point) return [];
    const width = Math.max(measure(leader.title, 'title'), measure(leader.line, 'line')) + 18;
    return [{ leader, at: point, animal: animal?.id ?? null, width, atFilter: 'place' in names && names.place === 'filter' }];
  });
  const row = inRow(named.filter(({ atFilter }) => !atFilter), room.row, floor);
  const leaders = named.map(({ leader, at: point, animal, width, atFilter }): PlacedLeader => {
    const { id, title, line, isWrong } = leader;
    const isBeside = point[0] > edge;
    const box = !atFilter
      ? row.get(leader)!
      : isBeside
        ? { x: Math.min(walls.x + walls.width - width, point[0] - px(98)), y: Math.min(foot, at([scene.box.width / 2, 0, 0])[1] - px(4)), width, height: LEADER_HEIGHT }
        : { x: Math.min(walls.x + walls.width - width, edge + px(26)), y: Math.min(floor - px(60), point[1] + px(20)), width, height: LEADER_HEIGHT };
    return { id, title, line, isWrong, at: point, animal, box };
  });
  taken.push(...leaders.map(({ box }) => box));

  const wide = widthsOf(flows, state.tank.capacity);
  const pushing = pushingFlows(vessels, flows, edges, read);
  const withUnit = new Set<string>();
  const ribbons = flows
    .map((flow, i) => ({ flow, width: wide[i]! }))
    .sort((a, b) => b.width - a.width)
    .flatMap(({ flow, width }): Ribbon[] => {
      const { spec, amount } = flow;
      const run = pathOf(flow, vesselOf, places, ground);
      if (!run) return [];
      const { path, trailing } = run;
      const { unit } = AMOUNTS[spec.stock];
      const first = !withUnit.has(unit);
      withUnit.add(unit);
      const text = [sayAmount(spec.stock, amount), first && `${unit}/h`, spec.tag].filter(Boolean).join(' ');
      const long = measure(text, 'amount') + 12;
      const spots = STANDS[path.length > 1 ? 'overRim' : (trailing?.end ?? 'still')].map((share) => {
        const [x, y] = alongPath(path, share);
        return { share, box: { x: x - long / 2, y: y - LABEL_HEIGHT / 2, width: long, height: LABEL_HEIGHT } };
      });
      const { share, box } = roomiest(spots, walls, taken);
      taken.push(box);
      return [{ id: spec.id, path, width, isWrong: pushing.has(flow), trailing, label: { text, share, width: long }, says: `${spec.says}: ${sayAmount(spec.stock, amount)} ${unit} in the last hour` }];
    });

  return {
    vessels,
    ribbons,
    leaders,
    notes: lens.vessels.some(({ id }) => id === 'phosphate') ? lampNotes(tank, ground, measure) : [],
    told: rest.map(({ vessel, side, stock, amount, causes }) => `${GAUGES[vessel].name}, ${side === 'feeds' ? 'other feeds' : 'other drains'}: ${sayAmountWithUnit(stock, amount)} in the last hour, by ${causes.join(', ')}`),
    isMediaStained: here.some(({ id }) => id === 'nitrite') && scene.kit.filter !== null && isMediaAtFault(tank, states),
  };
}

/** How every figure stands. A glass holds what is dissolved of its stock in every form, and is as wrong as the worst of them. */
function statesOf(read: Reads, edges: Edges): VesselStates {
  const states: VesselStates = Object.fromEntries(GAUGE_IDS.map((id) => [id, severityOf(id, read[id], edges)]));
  if (states.ammonia) states.ammonia = worst([states.ammonia, states.freeAmmonia ?? null]);
  return states;
}

/** Under this share of its side the rest is told, and not written on the tank. */
const SHOWN_SHARE = 0.02;

function restOf(rest: Rest[], [x, y]: Point, measure: Measure): PlacedVessel['rest'] {
  const shown = rest.filter(({ share, stock, amount }) => share >= SHOWN_SHARE && shows(stock, amount));
  if (shown.length === 0) return null;
  const says = `others ${shown.map(({ side, stock, amount }) => `${side === 'feeds' ? '+' : '−'}${sayAmount(stock, amount)}`).join(' ')}`;
  const width = measure(says, 'line') + 10;
  return { says, box: { x: x - width / 2, y, width, height: REST_HEIGHT } };
}

/** The largest flow on the side that pushes each vessel out of its band. */
function pushingFlows(vessels: PlacedVessel[], flows: Flow[], edges: Edges, read: Reads): Set<Flow> {
  const out = vessels.filter(({ severity }) => severity === 'watch' || severity === 'alert');
  return new Set(
    out.flatMap(({ id }) => {
      const isHigh = sideOut(id, read[id], edges) !== 'low';
      const pushes = flows.filter(({ spec }) => {
        const end = isHigh ? spec.to : spec.from;
        return !isPlace(end) && end.vessel === id;
      });
      return pushes.length > 0 ? [pushes.reduce((a, b) => (b.amount > a.amount ? b : a))] : [];
    })
  );
}

function pathOf({ spec }: Flow, vesselOf: (id: GaugeId) => PlacedVessel | undefined, places: Places, ground: Ground): { path: Path; trailing: Trailing | null } | null {
  const { from, to, bow = 0, aside } = spec;
  const across = (end: End): number => (isPlace(end) ? 0 : (vesselOf(end.vessel)?.across ?? 0));
  const nearby = isPlace(from) ? across(to) : across(from);
  const found = (end: End): { at: Point; vessel?: PlacedVessel; animals?: string[]; place?: PlaceId } | null => {
    if (!isPlace(end)) {
      const vessel = vesselOf(end.vessel);
      return vessel ? { at: [vessel.x, vessel.y], vessel } : null;
    }
    const place = end.find((id) => places[id] !== null);
    if (!place) return null;
    return { ...places[place]!, ...(place in BESIDE && { at: places.beside(place as keyof typeof BESIDE, nearby + (aside ?? BESIDE[place as keyof typeof BESIDE])) }), place };
  };
  const [start, end] = [found(from), found(to)];
  if (!start || !end) return null;
  const { kit } = ground.scene;
  const isBeside = kit.filter !== null && FILTERS[kit.filter.type].stands === 'beside';

  if (isBeside && end.place === 'filter' && start.vessel) {
    const { x, y, radius } = start.vessel;
    return { path: overRim([x + radius, y - ground.px(8)], ground, end.at), trailing: null };
  }
  if (isBeside && start.place === 'filter' && end.vessel) {
    const { x, y, radius } = end.vessel;
    return { path: bowed([x + ground.px(2), start.at[1]], [x + ground.px(2), y + radius], 0), trailing: null };
  }

  const [[, , bendFrom, last]] = bowed(start.at, end.at, bow) as [readonly [Point, Point, Point, Point]];
  const [[first, bendTo]] = bowed(start.at, end.at, bow) as [readonly [Point, Point, Point, Point]];
  const path = bowed(
    start.vessel ? rimOf(first, start.vessel.radius, bendTo) : first,
    end.vessel ? rimOf(last, end.vessel.radius, bendFrom) : last,
    bow
  );
  const trailing: Trailing | null = start.animals ? { end: 'from', ids: start.animals, rest: start.at } : end.animals ? { end: 'to', ids: end.animals, rest: end.at } : null;
  return { path, trailing };
}

/** What the lamp gives, and what of it gets down to the bed, in the open and under the leaves. */
function lampNotes({ state }: LabTank, { scene, at, px }: Ground, measure: Measure): Note[] {
  if (!lampLit(state)) return [];
  const { box } = scene;
  const note = (text: string, spot: Spot3, dy: number): Note => {
    const [x, y] = at(spot);
    return { text, x, y: y + px(dy), width: measure(text, 'amount') + 12 };
  };
  const under = READINGS.floor_par.read(state, DEFAULT_CONFIG);
  return [
    note(`${state.equipment.light.par} PAR at the lamp`, [-box.width * 0.08, box.height * 1.16, box.depth / 2], 18),
    note(`${READINGS.light.read(state).toFixed(0)} on the open bed`, [-box.width * 0.08, 0, 0], -26),
    ...(state.plants.length > 0 ? [note(`${under.toFixed(0)} under the leaves`, [box.width * 0.29, 0, 0], -26)] : []),
  ];
}
