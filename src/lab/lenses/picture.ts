import { READINGS } from '../../readings/index.js';
import type { Point } from '../draw/pen.js';
import { isOut, severityOf, sideOut, worst, type Edge, type Edges, type Severity } from '../bands/bands.js';
import { GAUGES, GAUGE_IDS, say, type Gauge, type GaugeId, type Reads } from '../bands/gauges.js';
import { anchors } from '../scene/anchors.js';
import { camera, type Shot, type Spot3 } from '../scene/camera.js';
import { PLANTS, type Species } from '../draw/catalogue.js';
import { FILTERS } from '../scene/devices.js';
import { bedHeight, lampLit, waterlineOf, type Animal, type Scene } from '../scene/scene.js';
import type { LabTank } from '../terms.js';
import { rateUnit, sayAmount, sayAmountInWords, sayPeriod } from './amounts.js';
import { inTank } from './movers.js';
import { flowsOf, widthsOf, type Flow } from './flows.js';
import { isMediaAtFault, leadersOf, type Leader, type VesselStates } from './leaders.js';
import type { End, FlowSpec, Lens, PlaceId, VesselSpec } from './lenses.js';
import { pullsOnPh, type PullRibbon } from './pulls.js';
import { standingOf } from './standing.js';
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
  /** 0–1 of its glass; none for a figure nothing says how much of is enough. */
  fill: number | null;
  /** Where its band ends, on the same measure. */
  ticks: number[];
  nameBox: Box;
}

/** An end of a ribbon that goes where some animals go. */
interface Trailing {
  end: 'from' | 'to';
  ids: string[];
  /** Where it is laid out from: the middle of their places. */
  rest: Point;
}

/** The dye a mark takes: blue for what is followed, red for what is wrong, ink for what goes on beside it, the lamp's for light. */
export type Tone = 'alcian' | 'alizarin' | 'ink' | 'lamp';

export interface Ribbon {
  id: string;
  path: Path;
  width: number;
  tone: Exclude<Tone, 'lamp'>;
  trailing: Trailing | null;
  says: string;
}

/** Words written on the picture, over everything else in it. */
export interface Label {
  /** The ribbon it is of, or the note. */
  of: string;
  text: string;
  tone: Tone;
  box: Box;
}

export interface PlacedLeader {
  id: string;
  title: string;
  line: string;
  isWrong: boolean;
  at: Point;
  animal: string | null;
  /** Who it names, where it names some. */
  species?: Species;
  box: Box;
}

export interface Picture {
  vessels: PlacedVessel[];
  ribbons: Ribbon[];
  leaders: PlacedLeader[];
  labels: Label[];
  /** Whether the lamp's light is drawn going down, and whether through leaves. */
  beams: 'none' | 'open' | 'shaded';
  /** Everything no ribbon is drawn for, told in full: how much, on which side, by what. */
  told: string[];
  /** The filter's media take the stain. */
  isMediaStained: boolean;
}

/** Where the lamp's light is drawn going down, across from the tank's middle: over open bed, and over leaves. */
export const OPEN_BEAM = -0.08;
export const SHADED_BEAM = 0.29;

const LABEL_HEIGHT = 20;
const NAME_HEIGHT = 19;
const LEADER_HEIGHT = 38;
const RADIUS = { usual: 27, large: 31 } as const;

/** What of a picture a lens may write on, and how large. */
export interface Room {
  /** The edges a label keeps inside. */
  edges: Box;
  /** What something else has of it already. */
  taken: readonly Box[];
  /** Where the row of leaders under the tank starts and ends, where they fit between: a longer one takes what it needs up to the edges. */
  row: readonly [from: number, to: number];
  /** Its glasses and the room about them, to those of the large tank. */
  scale: number;
  /** Too small for words: its glasses and its ribbons, and nothing written beside them. */
  isBare?: true;
  /** Pixels across of the handle the waterline is dragged by, where it has one. */
  handle?: number;
}

const overlap = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

const PLENTY = 1.2;

/** How full a glass stands: against its band, from nothing where the band runs over many times its own foot. None for a figure with no band. */
export function measureOf(id: GaugeId, edges: Edges): ((value: number) => number) | null {
  const { unit }: Gauge = GAUGES[id];
  if (unit === '%') return (value) => value / 100;
  const { low, high } = edges[id] ?? {};
  if (!high) return low ? (value): number => value / (low.watch * 2) : null;
  if (low && high.alert < low.alert * 3) {
    const room = (high.alert - low.alert) * 0.15;
    return (value) => (value - low.alert + room) / (high.alert - low.alert + 2 * room);
  }
  return (value) => value / (high.alert * PLENTY);
}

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
    air: { at: beside('air', 0) },
    rim: { at: beside('rim', 0) },
    heater: spot(heater),
    room: spot([-box.width / 2, box.height * 0.55, 0], -px(16)),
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

/** Shares of the way along a ribbon its words may stand at, best first: about the middle, or by the end that keeps still, which the other swings little about. */
const outFrom = (best: number, from = 0, until = 1): number[] =>
  Array.from({ length: 21 }, (_, i) => i / 20)
    .filter((share) => share >= from && share <= until)
    .sort((a, b) => Math.abs(a - best) - Math.abs(b - best));
const STANDS = {
  still: outFrom(0.5),
  overRim: outFrom(0.4, 0, 0.45),
  from: outFrom(0.65, 0.65),
  to: outFrom(0.35, 0, 0.35),
} as const;

/** The most of a label that may be under something else, or off the picture. */
const HIDDEN_AT_MOST = 0.05;

/** The first of some places for a label that keeps it clear of all that is taken, or the clearest; null where none is clear enough. */
function clearest(boxes: readonly Box[], edges: Box, taken: readonly Box[]): Box | null {
  let [best, least]: [Box | null, number] = [null, HIDDEN_AT_MOST];
  for (const box of boxes) {
    const area = box.width * box.height;
    const hidden = (area - overlap(box, edges) + taken.reduce((sum, other) => sum + overlap(box, other), 0)) / area;
    if (hidden === 0) return box;
    if (hidden < least) [best, least] = [box, hidden];
  }
  return best;
}

/** Pixels a glass's ticks stand out of it. */
const TICK = 6;

/** A place as near as can be to where it was, so far from every edge. */
const kept = ([x, y]: Point, room: number, edges: Box): Point => [
  Math.max(edges.x + room, Math.min(edges.x + edges.width - room, x)),
  Math.max(edges.y + room, Math.min(edges.y + edges.height - room, y)),
];

const boxAt = ([x, y]: Point, width: number): Box => ({ x: x - width / 2, y: y - LABEL_HEIGHT / 2, width, height: LABEL_HEIGHT });

/** On a ribbon, and then to either side of it. */
function placesAlong(path: Path, shares: readonly number[], across: number, width: number): Box[] {
  const on = shares.map((share) => alongPath(path, share));
  const beside = shares.flatMap((share, i) => {
    const [[ax, ay], [bx, by]] = [alongPath(path, share - 0.02), alongPath(path, share + 0.02)];
    const long = Math.hypot(bx - ax, by - ay) || 1;
    const [nx, ny] = [(ay - by) / long, (bx - ax) / long];
    const off = Math.abs(nx) * (width / 2) + Math.abs(ny) * (LABEL_HEIGHT / 2) + across / 2 + 3;
    const [x, y] = on[i]!;
    return [1, -1].map((sign): Point => [x + nx * off * sign, y + ny * off * sign]);
  });
  return [...on, ...beside].map((point) => boxAt(point, width));
}

interface Spotted {
  x: number;
  y: number;
  z: number;
}

interface Standing3 extends Spotted {
  id: string;
}

/** Pixels a ring keeps from a glass or a name. */
const RING_ROOM = 8;

/** Whether something in front of a place in the tank stands over it: a plant or a stone nearer the pane, or a larger animal. */
function isHidden(one: Spotted & { id: string }, { animals, plants, hardscape }: Scene, at: Ground['at'], inch: number): boolean {
  const [x, y] = at([one.x, one.y, one.z]);
  const covers = (place: Spotted, wide: number, high: number, up: number): boolean => {
    if (place.z >= one.z) return false;
    const [cx, cy] = at([place.x, place.y + up, place.z]);
    return ((x - cx) / (wide * inch)) ** 2 + ((y - cy) / (high * inch)) ** 2 < 1;
  };
  return (
    plants.some((plant) => {
      const { spread, height } = PLANTS[plant.species];
      return plant.id !== one.id && plant.form !== 'carpet' && covers(plant, (0.32 * spread * plant.height) / height, plant.height * 0.45, plant.height * 0.42);
    }) ||
    hardscape.some((piece) => covers(piece, 3 * piece.scale, 2.4 * piece.scale, 2 * piece.scale)) ||
    animals.some((other) => other.id !== one.id && covers(other, other.length * 0.5, other.length * 0.35, 0))
  );
}

/** One animal or plant for each leader that names some: one that can be seen, picked so that their labels can hang side by side. */
function pickOnes(leaders: Leader[], { scene, at }: Ground, inch: number, taken: readonly Box[]): Map<Leader, Standing3> {
  const { box } = scene;
  const standing: Standing3[] = [...scene.animals, ...scene.plants.map(({ id, x, y, z, height }) => ({ id, x, y: y + height * 0.55, z }))];
  const isCrowded = ({ x, y, z }: Spotted): boolean => {
    const [px, py] = at([x, y, z]);
    return taken.some((each) => px > each.x - RING_ROOM && px < each.x + each.width + RING_ROOM && py > each.y - RING_ROOM && py < each.y + each.height + RING_ROOM);
  };
  const kinds = leaders.flatMap((leader) => {
    const { names } = leader;
    const all = 'ones' in names ? standing.filter(({ id }) => names.ones.includes(id)) : [];
    const clear = all.filter((one) => !isCrowded(one));
    const seen = clear.filter((one) => !isHidden(one, scene, at, inch));
    const ones = seen.length > 0 ? seen : clear.length > 0 ? clear : all;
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

/** Pixels between two leaders side by side. */
const GAP = 10;

interface Hung {
  leader: Leader;
  at: Point;
  width: number;
}

const lengthOf = (row: readonly Hung[]): number => row.reduce((sum, { width }) => sum + width + GAP, -GAP);

/** As many of the leaders, the first first, as there is room for in a row between two edges. */
const fitting = <H extends Hung>(leaders: readonly H[], [from, to]: Room['row']): H[] => leaders.filter((_, i) => lengthOf(leaders.slice(0, i + 1)) <= to - from);

/** Leaders in a row under the tank, in the order of what they name, none over another: between `near` and `far` where they fit, and out toward the edges, to the right first, where they do not. */
function inRow(leaders: readonly Hung[], [near, far]: Room['row'], [first, last]: Room['row'], y: number): Map<Leader, Box> {
  const row = [...leaders].sort((a, b) => a.at[0] - b.at[0]);
  const length = lengthOf(row);
  const right = Math.min(last, Math.max(far, near + length));
  const left = Math.max(first, Math.min(near, right - length));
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

/** Pixels across a ribbon that carries no figure. */
const PULL_WIDTH = 5;

/** A ribbon before it has its place: where it runs and what is written on it. */
interface Run {
  id: string;
  ends: Pick<FlowSpec, 'from' | 'to' | 'bow' | 'aside'>;
  width: number;
  tone: Ribbon['tone'];
  text: string | null;
  says: string;
}

/** Everything a lens lays over a tank, worked out from the tank alone: the same tank looks the same every time. */
export function pictureOf({ lens, tank, scene, shot, room, measure }: Subject): Picture {
  const { state, hour } = tank;
  const liters = state.tank.capacity;
  const project = camera(scene.box, shot);
  const ground: Ground = { px: (large) => large * room.scale, scene, at: (spot) => project(...spot).slice(0, 2) as unknown as Point };
  const { at, px } = ground;
  const places = placesOf(ground);
  const { edges, reads: read } = standingOf(tank);
  const states = statesOf(read, edges);
  const here = lens.vessels.filter(({ id, onlyOut, only }) => read[id] !== null && (!onlyOut || isOut(states[id])) && (!only || only === (room.isBare ? 'small' : 'large')));
  const { flows, rest } = hour ? flowsOf({ ...lens, vessels: here }, hour) : { flows: [], rest: [] };

  const vessels = here.map((spec): PlacedVessel => {
    const { id, name = GAUGES[id].name } = spec;
    const placed = placeVessel(spec, ground);
    const { across } = placed;
    const radius = px(spec.large ? RADIUS.large : RADIUS.usual);
    const [x, y] = room.isBare ? kept(placed.at, radius + TICK, room.edges) : placed.at;
    const value = read[id]!;
    const measured = measureOf(id, edges);
    const { low, high } = edges[id] ?? {};
    const severity = states[id] ?? null;
    const width = measure(name, 'name') + (isOut(severity) ? 30 : 14);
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
      fill: measured && Math.max(0.04, Math.min(1, measured(value))),
      ticks: measured ? [low, high].filter((edge): edge is Edge => edge !== undefined).map(({ watch }) => measured(watch)).filter((share) => share > 0.02 && share < 0.98) : [],
      nameBox: { x: x - width / 2, y: y + radius + 5, width, height: NAME_HEIGHT },
    };
  });
  const vesselOf = (id: GaugeId): PlacedVessel | undefined => vessels.find((one) => one.id === id);

  const taken: Box[] = [...room.taken, ...vessels.flatMap(({ x, y, radius, nameBox }) => [{ x: x - radius, y: y - radius, width: 2 * radius, height: 2 * radius }, nameBox])];
  if (room.handle) {
    const [x, y] = at([-scene.box.width / 2, waterlineOf(state), 0]);
    taken.push({ x: x - room.handle / 2, y: y - room.handle / 2, width: room.handle, height: room.handle });
  }

  const { edges: walls } = room;
  const foot = walls.y + walls.height - LEADER_HEIGHT;
  const floor = Math.min(foot, at([0, 0, 0])[1] + px(16));
  const [edge] = at([scene.box.width / 2, 0, scene.box.depth]);
  const texts = room.isBare ? [] : leadersOf(lens.leaders, tank, states);
  const chosen = pickOnes(texts, ground, shot.inch, taken);
  const named = texts.flatMap((leader) => {
    const { names } = leader;
    const one = chosen.get(leader);
    const point = 'place' in names ? places[names.place]?.at : one && at([one.x, one.y, one.z]);
    if (!point) return [];
    const width = Math.max(measure(leader.title, 'title'), measure(leader.line, 'line')) + 18;
    return [{ leader, at: point, animal: scene.animals.some(({ id }) => id === one?.id) ? one!.id : null, width, atFilter: 'place' in names && names.place === 'filter' }];
  });
  const byFilter = ({ at: [x, y], width }: Hung): Box =>
    x > edge
      ? { x: Math.min(walls.x + walls.width - width, x - px(98)), y: Math.min(foot, at([scene.box.width / 2, 0, 0])[1] - px(4)), width, height: LEADER_HEIGHT }
      : { x: Math.min(walls.x + walls.width - width, edge + px(26)), y: Math.min(floor - px(60), y + px(20)), width, height: LEADER_HEIGHT };
  const boxes = new Map(named.filter(({ atFilter }) => atFilter).map((each) => [each.leader, byFilter(each)]));
  const ends = [walls.x, Math.min(walls.x + walls.width, ...[...boxes.values()].map(({ x }) => x - GAP))] as const;
  for (const [leader, box] of inRow(fitting(named.filter(({ atFilter }) => !atFilter), ends), room.row, ends, floor)) boxes.set(leader, box);
  const leaders = named.flatMap(({ leader, at: point, animal }): PlacedLeader[] => {
    const { id, title, line, isWrong, species } = leader;
    const box = boxes.get(leader);
    return box ? [{ id, title, line, isWrong, at: point, animal, ...(species && { species }), box }] : [];
  });
  taken.push(...leaders.map(({ box }) => box));

  const labels: Label[] = [];
  const write = (of: string, text: string, tone: Tone, boxes: readonly Box[]): void => {
    const box = room.isBare ? null : clearest(boxes, walls, taken);
    if (!box) return;
    taken.push(box);
    labels.push({ of, text, tone, box });
  };
  const widthOf = (text: string): number => measure(text, 'amount') + 12;

  const isLight = lens.vessels.some(({ id }) => id === 'phosphate') && lampLit(state);
  if (isLight) for (const { of, text, spots } of lampNotes(tank, ground)) write(of, text, 'lamp', spots.map((spot) => boxAt(spot, widthOf(text))));

  const pushing = pushingFlows(vessels, flows, edges, read);
  const wide = widthsOf(flows, liters);
  const withUnit = new Set<string>();
  const carrying = flows.map((flow, i): Run => {
    const { spec, amount } = flow;
    const figure = sayAmount(spec.stock, amount, liters, spec);
    const unit = rateUnit(spec.stock, spec);
    const hasUnit = spec.isOnce || (figure !== null && !withUnit.has(unit));
    if (hasUnit) withUnit.add(unit);
    const sign = lens.isSigned ? (spec.side === 'feeds' ? '+' : '−') : '';
    return {
      id: spec.id,
      ends: spec,
      width: wide[i]!,
      tone: pushing.has(flow) ? 'alizarin' : spec.isInk ? 'ink' : 'alcian',
      text: figure && [`${sign}${figure}`, hasUnit && unit, spec.tag].filter(Boolean).join(' '),
      says: `${GAUGES[vesselIdOf(spec)].name}: ${inTank(spec.who, state)} ${spec.did} ${sayAmountInWords(spec.stock, amount, liters, spec)}${spec.how ? ` ${spec.how}` : ''} ${spec.isOnce ? 'in the last hour' : sayPeriod(spec.stock)}`,
    };
  });
  const pulls = vesselOf('ph') && hour ? pullsOnPh(hour, state) : [];
  const pushes = (pull: PullRibbon): boolean => isOut(states.ph) && pull.pushes === sideOut('ph', read.ph, edges);
  const pulling = pulls.map((pull): Run => ({ id: pull.id, ends: pull, width: PULL_WIDTH, tone: pushes(pull) ? 'alizarin' : pull.isInk ? 'ink' : 'alcian', text: pull.text, says: pull.says }));

  const placeless: string[] = [];
  const ribbons = [...pulling, ...carrying]
    .sort((a, b) => b.width - a.width)
    .flatMap(({ id, ends, width, tone, text, says }): Ribbon[] => {
      const run = pathOf(ends, vesselOf, places, ground);
      if (!run) {
        placeless.push(says);
        return [];
      }
      const { path, trailing } = run;
      if (text) write(id, text, tone, placesAlong(path, STANDS[path.length > 1 ? 'overRim' : (trailing?.end ?? 'still')], width, widthOf(text)));
      return [{ id, path, width, tone, trailing, says }];
    });

  return {
    vessels,
    ribbons,
    leaders,
    labels,
    beams: !isLight ? 'none' : state.plants.length > 0 ? 'shaded' : 'open',
    told: [
      ...placeless,
      ...rest.map(({ vessel, side, stock, amount, causes }) => `${GAUGES[vessel].name}: ${causes.join(', ')} ${side === 'feeds' ? 'added' : 'took'} ${sayAmountInWords(stock, amount, liters)} ${sayPeriod(stock)}`),
    ],
    isMediaStained: here.some(({ id }) => id === 'nitrite') && scene.kit.filter !== null && isMediaAtFault(tank, states),
  };
}

/** The vessel a flow is told of. */
const vesselIdOf = ({ from, to, side }: FlowSpec): GaugeId => ((side === 'feeds' ? to : from) as { vessel: GaugeId }).vessel;

/** How every figure stands. A glass holds what is dissolved of its stock in every form, and is as wrong as the worst of them. */
function statesOf(read: Reads, edges: Edges): VesselStates {
  const states: VesselStates = Object.fromEntries(GAUGE_IDS.map((id) => [id, severityOf(id, read[id], edges)]));
  if (states.ammonia) states.ammonia = worst([states.ammonia, states.freeAmmonia ?? null]);
  return states;
}

/** The largest flow on the side that pushes each vessel out of its band. */
function pushingFlows(vessels: PlacedVessel[], flows: Flow[], edges: Edges, read: Reads): Set<Flow> {
  const out = vessels.filter(({ severity }) => isOut(severity));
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

function pathOf(spec: Run['ends'], vesselOf: (id: GaugeId) => PlacedVessel | undefined, places: Places, ground: Ground): { path: Path; trailing: Trailing | null } | null {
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
function lampNotes({ state }: LabTank, { scene, at, px }: Ground): { of: string; text: string; spots: Point[] }[] {
  const { box } = scene;
  const near = ([x, up, z]: Spot3, dy: number): Point[] =>
    [0, -0.02, 0.02, -0.05, 0.05, -0.09, 0.09, -0.14, 0.14].flatMap((aside) => {
      const [left, top] = at([x + aside * box.width, up, z]);
      return [0, -14, 10].map((lift): Point => [left, top + px(dy + lift)]);
    });
  const bed = { none: 'the floor', sand: 'open sand', gravel: 'open gravel', aqua_soil: 'open soil' }[state.equipment.substrate.type];
  const under = READINGS.floor_par.read(state);
  return [
    { of: 'lamp', text: `${state.equipment.light.par} PAR at the lamp`, spots: near([box.width * OPEN_BEAM, box.height * 1.16, box.depth / 2], 18) },
    { of: 'bed', text: `${READINGS.light.read(state).toFixed(0)} on ${bed}`, spots: near([box.width * OPEN_BEAM, 0, 0], -26) },
    ...(state.plants.length > 0 ? [{ of: 'leaves', text: `${under.toFixed(0)} under the leaves`, spots: near([box.width * SHADED_BEAM, 0, 0], -26) }] : []),
  ];
}
