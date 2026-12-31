import { TAU, disc, linear, polygon, within, type Pen, type Point } from '../draw/pen.js';
import { flat } from '../scene/camera.js';
import { ANIMALS, PLANTS, isAnimal, type Species } from '../draw/catalogue.js';
import type { Bench } from '../scene/devices.js';
import { FILTERS } from '../scene/devices.js';
import { lampAt } from '../scene/layers.js';
import type { Over, OverFrame } from '../scene/renderer.js';
import { bedHeight, type Scene } from '../scene/scene.js';
import { carriedBy, rimOf, type Path } from './path.js';
import { OPEN_BEAM, SHADED_BEAM, type Hand, type Measure, type Picture, type PlacedLeader, type Ribbon } from './picture.js';

const INK_2 = '#46565f';
const ALIZARIN = '#c01e5c';
const DYE: Record<Ribbon['tone'], string> = { alcian: '#0b76a3', alizarin: ALIZARIN, ink: INK_2 };

const SANS = "'Sofia Sans Variable', system-ui, sans-serif";
const CONDENSED = "'Sofia Sans Condensed Variable', 'Sofia Sans Variable', system-ui, sans-serif";

/** The overlay's type, for what is painted and for what is measured to be laid out. */
const TYPE: Record<Hand, string> = {
  amount: `640 13px ${SANS}`,
  name: `620 13px ${SANS}`,
  title: `620 13.5px ${SANS}`,
  line: `500 13px ${CONDENSED}`,
};

/** Measures in the overlay's own type, each text once. */
export function measureIn(pen: Pen): Measure {
  const known = new Map<string, number>();
  return (text, hand) => {
    const key = `${hand} ${text}`;
    const found = known.get(key);
    if (found !== undefined) return found;
    pen.font = TYPE[hand];
    const { width } = pen.measureText(text);
    known.set(key, width);
    return width;
  };
}

const trace = (pen: Pen, path: Path): void => {
  pen.beginPath();
  pen.moveTo(...path[0]![0]);
  for (const [, b, c, d] of path) pen.bezierCurveTo(...b, ...c, ...d);
};

const BEADS_APART = 11;
/** Pixels a second. */
const PACE = 14;

function paintRibbon(pen: Pen, path: Path, { width, tone }: Ribbon, time: number): void {
  const line = DYE[tone];
  const stroke = (color: string, alpha: number, wide: number): void => {
    pen.strokeStyle = color;
    pen.globalAlpha = alpha;
    pen.lineWidth = wide;
    pen.stroke();
  };
  trace(pen, path);
  stroke('#fff', 0.8, width + 4);
  stroke(line, 0.34, width);
  pen.setLineDash([0.01, BEADS_APART]);
  pen.lineDashOffset = -((time * PACE) % BEADS_APART);
  stroke(line, 1, Math.max(2.2, width * 0.46));
  pen.setLineDash([]);
  pen.globalAlpha = 1;
}

/** Pixels from the middle of a ring to its line: about an animal, that it may be seen, and on a place. */
const ABOUT = 8;
const ON = 3.6;

/** A ring on what a leader names, and the hairline from it to the label. */
function paintLeader(pen: Pen, { box, isWrong, animal }: PlacedLeader, [x, y]: Point): void {
  const above = y > box.y + box.height;
  const to: Point = [Math.max(box.x + 12, Math.min(box.x + box.width - 12, x)), above ? box.y + box.height : box.y + 1];
  const from = rimOf([x, y], animal ? ABOUT : ON, to);
  const line = (color: string, width: number): void => {
    pen.strokeStyle = color;
    pen.lineWidth = width;
    pen.beginPath();
    pen.moveTo(...from);
    pen.lineTo(...to);
    if (animal) {
      pen.moveTo(x + ABOUT, y);
      pen.arc(x, y, ABOUT, 0, TAU);
    }
    pen.stroke();
  };
  line('rgba(255,255,255,.7)', 3.5);
  line(isWrong ? ALIZARIN : INK_2, animal ? 1.3 : 1);
  if (animal) return;
  disc(pen, x, y, ON, '#fff');
  pen.lineWidth = 1.5;
  pen.stroke();
}

function stainMedia({ pen, scene, ...bench }: Bench): void {
  const { filter } = scene.kit;
  if (!filter) return;
  within(pen, () => {
    pen.globalCompositeOperation = 'multiply';
    pen.fillStyle = 'rgba(192,30,92,.42)';
    pen.beginPath();
    FILTERS[filter.type].trace({ pen, scene, ...bench });
    pen.fill();
  });
}

/** The lamp's light as it is spent on the way down: across from the tank's middle, and as wide as `reach` of the lamp. */
function paintBeam({ pen, at, scene }: Bench, across: number, reach: number): void {
  const { box, waterline } = scene;
  const { y, half } = lampAt(scene);
  const middle = box.depth * 0.4;
  const [centre, floor] = [box.width * across, bedHeight(scene, box.width * across, middle)];
  const spread = (up: number, share: number): [Point, Point] => [flat(at(centre - half * reach * share, up, middle)), flat(at(centre + half * reach * share, up, middle))];
  within(pen, () => {
    pen.fillStyle = linear(pen, [0, at(0, y, middle)[1]], [0, at(0, floor, middle)[1]], [[0, 'rgba(242,193,78,.15)'], [1, 'rgba(242,193,78,.06)']]);
    for (let inset = 1; inset > 0.3; inset -= 0.13) {
      const [[a, b], [c, d], [e, f]] = [spread(y, 0.32 * inset), spread(waterline, 0.3 * inset), spread(floor, 0.17 * inset)];
      polygon(pen, [a, b, d, f, e, c]);
      pen.fill();
    }
  });
}

/** How far the animals a ribbon trails have come from where it was laid out. */
function carried({ trailing }: Ribbon, { bench, whereIs }: OverFrame): Point {
  const spots = (trailing?.ids ?? []).flatMap((id) => {
    const place = whereIs(id);
    return place ? [bench.at(...place)] : [];
  });
  if (!trailing || spots.length === 0) return [0, 0];
  const mean = (axis: 0 | 1): number => spots.reduce((sum, spot) => sum + spot[axis], 0) / spots.length;
  return [mean(0) - trailing.rest[0], mean(1) - trailing.rest[1]];
}

/** Paints a lens over each frame: its stain, its ribbons with their beads, its leaders. Nothing in it moves but the beads and what trails a fish. */
export const painter =
  ({ ribbons, leaders, beams, isMediaStained }: Picture): Over =>
  (frame) => {
    const { bench, time, whereIs } = frame;
    const { pen } = bench;
    within(pen, () => {
      pen.lineCap = 'round';
      pen.lineJoin = 'round';
      if (isMediaStained) stainMedia(bench);
      if (beams !== 'none') paintBeam(bench, OPEN_BEAM, 1);
      if (beams === 'shaded') paintBeam(bench, SHADED_BEAM, 0.55);
      const runs = ribbons.map((ribbon) => ({ ribbon, path: ribbon.trailing ? carriedBy(ribbon.path, ribbon.trailing.end, carried(ribbon, frame)) : ribbon.path }));
      for (const { ribbon, path } of runs) paintRibbon(pen, path, ribbon, time);
      for (const leader of leaders) {
        const place = leader.animal ? whereIs(leader.animal) : null;
        const [x, y] = place ? bench.at(...place) : leader.at;
        paintLeader(pen, leader, [x, y]);
      }
    });
  };

/** More of a kind than this are ringed together, and not one by one. */
const A_FEW = 8;
/** Of a crowd, how many a ring is drawn about. */
const MOST_RINGED = 40;
/** How far across one ring over a crowd may reach, and how wide a gap ends it, of the tank's width. */
const [REACHES, PARTS] = [0.42, 0.12];

/** Some that live here in the crowds they are seen as, along the tank. A school is one, and a few are each their own. Where they swim to does not part them. */
function crowdsOf<T extends { x: number }>(all: readonly T[], isSchool: boolean, width: number): T[][] {
  if (all.length <= A_FEW) return all.map((one) => [one]);
  if (isSchool) return [[...all]];
  const crowds: T[][] = [];
  for (const one of [...all].sort((a, b) => a.x - b.x)) {
    const last = crowds.at(-1);
    if (last && one.x - last[0]!.x <= REACHES * width && one.x - last.at(-1)!.x <= PARTS * width) last.push(one);
    else crowds.push([one]);
  }
  return crowds;
}

interface Reached {
  x: number;
  y: number;
  across: number;
  up: number;
}

/** Rings every one of a species where it swims or stands, and a crowd of them in one. `scale` is what the picture is shrunk by, so that a ring is as wide on the small tank as on any. */
export function ringer(species: Species, scene: Scene, scale: number): Over {
  const own = <T extends { species: Species }>(all: readonly T[]): T[] => all.filter((one) => one.species === species).slice(0, MOST_RINGED);
  const isSchool = isAnimal(species) && ANIMALS[species].level === 'school';
  const [animals, plants] = [crowdsOf(own(scene.animals), isSchool, scene.box.width), crowdsOf(own(scene.plants), false, scene.box.width)];
  const line = 2.4 / scale;
  const room = 6 / scale;
  return ({ bench: { pen, at, inch }, whereIs }) => {
    const ring = ({ x, y, across, up }: Reached): void => {
      pen.beginPath();
      pen.ellipse(x, y, across, up, 0, 0, TAU);
      pen.strokeStyle = 'rgba(255,255,255,.85)';
      pen.lineWidth = line * 2;
      pen.stroke();
      pen.strokeStyle = DYE.alcian;
      pen.lineWidth = line;
      pen.stroke();
    };
    const about = (crowd: readonly Reached[]): void => {
      const [first] = crowd;
      if (!first) return;
      if (crowd.length === 1) return ring(first);
      const [left, right] = [Math.min(...crowd.map(({ x, across }) => x - across)), Math.max(...crowd.map(({ x, across }) => x + across))];
      const [top, foot] = [Math.min(...crowd.map(({ y, up }) => y - up)), Math.max(...crowd.map(({ y, up }) => y + up))];
      ring({ x: (left + right) / 2, y: (top + foot) / 2, across: (right - left) / 2 + room, up: (foot - top) / 2 + room });
    };
    within(pen, () => {
      for (const crowd of animals) {
        about(
          crowd.flatMap(({ id, length }) => {
            const place = whereIs(id);
            if (!place) return [];
            const [x, y, near] = at(...place);
            const r = Math.max((crowd.length > 1 ? 5 : 9) / scale, length * inch * near * 0.72);
            return [{ x, y, across: r, up: r }];
          })
        );
      }
      for (const crowd of plants) {
        about(
          crowd.map(({ x, y, z, height }) => {
            const [px, py, near] = at(x, y, z);
            const drawing = PLANTS[species as keyof typeof PLANTS];
            const tall = height * inch * near;
            return { x: px, y: py - tall * 0.42, across: Math.max(room, (tall / drawing.height) * drawing.spread * 0.32), up: Math.max(5 / scale, tall * 0.52) };
          })
        );
      }
    });
  };
}
