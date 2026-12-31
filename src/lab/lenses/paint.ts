import { disc, linear, polygon, within, type Pen, type Point } from '../draw/pen.js';
import { flat } from '../scene/camera.js';
import type { Bench } from '../scene/devices.js';
import { FILTERS } from '../scene/devices.js';
import { lampAt } from '../scene/layers.js';
import type { Over, OverFrame } from '../scene/renderer.js';
import { bedHeight } from '../scene/scene.js';
import { alongPath, carriedBy, type Path } from './path.js';
import { LABEL_HEIGHT, type Hand, type Measure, type Picture, type PlacedLeader, type Ribbon } from './picture.js';

const ALCIAN = { line: '#0b76a3', text: '#075b7f' };
const ALIZARIN = { line: '#c01e5c', text: '#c01e5c' };
const INK_2 = '#46565f';
const LAMP_TEXT = '#7a5a10';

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

function paintRibbon(pen: Pen, path: Path, { width, isWrong }: Ribbon, time: number): void {
  const { line } = isWrong ? ALIZARIN : ALCIAN;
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

function paintLabel(pen: Pen, [x, y]: Point, text: string, width: number, color: string): void {
  pen.fillStyle = 'rgba(255,255,255,.94)';
  pen.beginPath();
  pen.roundRect(x - width / 2, y - LABEL_HEIGHT / 2, width, LABEL_HEIGHT, LABEL_HEIGHT / 2);
  pen.fill();
  pen.fillStyle = color;
  pen.fillText(text, x, y + 4.5);
}

/** A ring on what a leader names, and the hairline from it to the label. */
function paintLeader(pen: Pen, { box, isWrong }: PlacedLeader, [x, y]: Point): void {
  const above = y > box.y + box.height;
  const to: Point = [Math.max(box.x + 12, Math.min(box.x + box.width - 12, x)), above ? box.y + box.height : box.y + 1];
  const line = (color: string, width: number): void => {
    pen.strokeStyle = color;
    pen.lineWidth = width;
    pen.beginPath();
    pen.moveTo(x, y);
    pen.lineTo(...to);
    pen.stroke();
  };
  line('rgba(255,255,255,.7)', 3.5);
  line(isWrong ? ALIZARIN.line : INK_2, 1);
  disc(pen, x, y, 3.6, '#fff');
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

/** The lamp's light as it is spent on the way down. */
function paintBeam({ pen, at, scene }: Bench): void {
  const { box, waterline } = scene;
  const { y, half } = lampAt(scene);
  const middle = box.depth * 0.4;
  const [centre, floor] = [-box.width * 0.08, bedHeight(scene, 0, middle)];
  const spread = (up: number, reach: number): [Point, Point] => [flat(at(centre - reach, up, middle)), flat(at(centre + reach, up, middle))];
  within(pen, () => {
    pen.fillStyle = linear(pen, [0, at(0, y, middle)[1]], [0, at(0, floor, middle)[1]], [[0, 'rgba(242,193,78,.15)'], [1, 'rgba(242,193,78,.06)']]);
    for (let inset = 1; inset > 0.3; inset -= 0.13) {
      const [[a, b], [c, d], [e, f]] = [spread(y, half * 0.32 * inset), spread(waterline, half * 0.3 * inset), spread(floor, half * 0.17 * inset)];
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
  ({ ribbons, leaders, notes, isMediaStained }: Picture): Over =>
  (frame) => {
    const { bench, time, whereIs } = frame;
    const { pen } = bench;
    within(pen, () => {
      pen.lineCap = 'round';
      pen.lineJoin = 'round';
      if (isMediaStained) stainMedia(bench);
      if (notes.length > 0) paintBeam(bench);
      const runs = ribbons.map((ribbon) => ({ ribbon, path: ribbon.trailing ? carriedBy(ribbon.path, ribbon.trailing.end, carried(ribbon, frame)) : ribbon.path }));
      for (const { ribbon, path } of runs) paintRibbon(pen, path, ribbon, time);
      for (const leader of leaders) {
        const place = leader.animal ? whereIs(leader.animal) : null;
        const [x, y] = place ? bench.at(...place) : leader.at;
        paintLeader(pen, leader, [x, y]);
      }
      pen.font = TYPE.amount;
      pen.textAlign = 'center';
      for (const { ribbon, path } of runs) paintLabel(pen, alongPath(path, ribbon.label.share), ribbon.label.text, ribbon.label.width, (ribbon.isWrong ? ALIZARIN : ALCIAN).text);
      for (const { x, y, text, width } of notes) paintLabel(pen, [x, y], text, width, LAMP_TEXT);
    });
  };
