import { TAU, disc, linear, polygon, within, type Pen, type Point } from '../draw/pen.js';
import { flat } from '../scene/camera.js';
import type { Bench } from '../scene/devices.js';
import { FILTERS } from '../scene/devices.js';
import { lampAt } from '../scene/layers.js';
import type { Over, OverFrame } from '../scene/renderer.js';
import { bedHeight } from '../scene/scene.js';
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
