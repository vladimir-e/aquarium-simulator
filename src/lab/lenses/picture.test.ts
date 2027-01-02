import { describe, expect, it } from 'vitest';
import { PRESETS } from '../../presets/index.js';
import { GAUGES, say } from '../bands/gauges.js';
import { edgesOf, severityOf, worst } from '../bands/bands.js';
import { ROOM, plateShot } from '../plate/shot.js';
import { boxOf } from '../scene/box.js';
import { layScene } from '../scene/scene.js';
import { freshTank } from '../grow/fresh.js';
import type { LabTank } from '../terms.js';
import { BUSY, fishOf, labTankOf, livedDay, tankOf } from '../testing.js';
import { sayAmount } from './amounts.js';
import { flowsOf } from './flows.js';
import { LENS_IDS, lensOf, type LensId } from './lenses.js';
import { pictureOf, type Box, type Picture, type Room } from './picture.js';

const draw = (id: LensId, tank: LabTank, shot = plateShot(tank.state.tank.capacity), room = ROOM): Picture =>
  pictureOf({ lens: lensOf(id), tank, scene: layScene(tank.state), shot, room, measure: (text) => text.length * 6.5 });

const TANKS: LabTank[] = [BUSY, ...PRESETS.map(({ id }) => freshTank(id))];

const meet = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

const shareUnder = (a: Box, b: Box): number =>
  (Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))) / (a.width * a.height);

describe.each(LENS_IDS)('the %s lens on a tank', (id) => {
  it('shows the engine’s own figures in its vessels, each stained as it stands', () => {
    for (const tank of TANKS) {
      const { vessels } = draw(id, tank);
      expect(vessels.length).toBeGreaterThan(0);
      const edges = edgesOf(tank.state);
      for (const vessel of vessels) {
        const value = GAUGES[vessel.id].read(tank.state);
        expect(vessel.value).toBe(say(vessel.id, value));
        const severity = severityOf(vessel.id, value, edges);
        expect(vessel.severity).toBe(vessel.id === 'ammonia' && severity ? worst([severity, severityOf('freeAmmonia', GAUGES.freeAmmonia.read(tank.state), edges)]) : severity);
      }
    }
  });

  it('writes each flow’s own figure, and only inside the picture', () => {
    for (const tank of TANKS) {
      const { flows } = flowsOf(lensOf(id), tank.hour!);
      const { ribbons, labels } = draw(id, tank);
      for (const { of, text } of labels) {
        const flow = flows.find(({ spec }) => spec.id === of);
        if (flow) expect(text.match(/[\d.]+/)![0]).toBe(sayAmount(flow.spec.stock, flow.amount, tank.state.tank.capacity, flow.spec));
      }
      for (const { path } of ribbons) for (const [x, y] of path.flat()) expect([x > 0 && x < 1180, y > 0 && y < 500]).toEqual([true, true]);
    }
  });

  it('tells every ribbon, whether or not there was room for its figure', () => {
    for (const tank of TANKS) for (const { says } of draw(id, tank).ribbons) expect(says).toMatch(/^.+: .+/);
  });

  it('writes no word over a glass, a name, a leader or another word', () => {
    for (const tank of TANKS) {
      const { vessels, leaders, labels } = draw(id, tank);
      const others = [...vessels.flatMap(({ x, y, radius, nameBox }) => [{ x: x - radius, y: y - radius, width: 2 * radius, height: 2 * radius }, nameBox]), ...leaders.map(({ box }) => box)];
      labels.forEach(({ box, text }, i) => {
        for (const other of [...others, ...labels.slice(i + 1).map((label) => label.box)]) expect([text, shareUnder(box, other) <= 0.1]).toEqual([text, true]);
      });
    }
  });

  it('hangs no vessel or leader over another', () => {
    for (const tank of TANKS) {
      const { vessels, leaders } = draw(id, tank);
      const boxes = [...vessels.map(({ x, y, radius }) => ({ x: x - radius, y: y - radius, width: 2 * radius, height: 2 * radius })), ...leaders.map(({ box }) => box)];
      boxes.forEach((box, i) => boxes.slice(i + 1).forEach((other) => expect(meet(box, other)).toBe(false)));
    }
  });
});

it('lays a lens out over a tank as small as the room it is given', () => {
  const room: Room = { edges: { x: 4, y: 4, width: 364, height: 278 }, taken: [], row: [4, 368], scale: 0.45 };
  for (const tank of TANKS) {
    const { width, height } = boxOf(tank.state.tank.capacity);
    const shot = { ...plateShot(tank.state.tank.capacity), cx: 175, cy: 160, inch: Math.min(230 / width, 130 / height) };
    for (const id of LENS_IDS) {
      const { vessels, ribbons } = draw(id, tank, shot, room);
      expect(vessels.map((vessel) => vessel.id)).toEqual(draw(id, tank).vessels.map((vessel) => vessel.id));
      for (const { x, y, radius } of vessels) expect([x - radius >= 0, x + radius <= 372, y - radius >= 0, y + radius <= 286]).toEqual([true, true, true, true]);
      for (const { path } of ribbons) for (const [x, y] of path.flat()) expect([x > -20 && x < 392, y > -20 && y < 306]).toEqual([true, true]);
      vessels.forEach((a, i) => vessels.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.radius + b.radius)));
    }
  }
});

it('hangs the names of a tank where every kind is failing inside the picture, and leaves out only what it has no room for', () => {
  const { state } = freshTank('community');
  const ailing = labTankOf({ ...state, fish: state.fish.map((fish) => ({ ...fish, health: 20 })) });
  const failing = { ...ailing, day: livedDay(ailing.state, () => ({ costs: { temperature: 1.5, ph: 1.4 } })) };
  const { x, width } = ROOM.edges;
  for (const perLetter of [4.7, 6.5, 9]) {
    const { leaders } = pictureOf({ lens: lensOf('life'), tank: failing, scene: layScene(failing.state), shot: plateShot(failing.state.tank.capacity), room: ROOM, measure: (text) => text.length * perLetter });
    for (const { box } of leaders) expect([box.x >= x, box.x + box.width <= x + width]).toEqual([true, true]);
    leaders.forEach((one, i) => leaders.slice(i + 1).forEach((other) => expect(meet(one.box, other.box)).toBe(false)));
    if (perLetter < 5) expect(leaders).toHaveLength(4);
  }
});

describe('what is wrong', () => {
  const state = tankOf({ filter: { enabled: true } }, ...fishOf(4, 'neon_tetra'));
  const line = edgesOf(state).nitrite!.high!;
  const standing = (ppm: number): LabTank => {
    const { resources } = state;
    return { ...BUSY, state: { ...state, resources: { ...resources, nitrite: ppm * resources.water, mediaNob: 50 } } };
  };

  it('stains the vessel, the flow that feeds it and the media whose bacteria should have cleared it', () => {
    const picture = draw('cycle', standing((line.watch + line.alert) / 2));
    expect(picture.vessels.filter(({ severity }) => severity === 'watch').map(({ id }) => id)).toEqual(['nitrite']);
    expect(picture.ribbons.filter(({ tone }) => tone === 'alizarin').map(({ id }) => id)).toEqual(['nitrite-made']);
    expect(picture.isMediaStained).toBe(true);
    expect(picture.leaders.find(({ id }) => id === 'filterBacteria')!.isWrong).toBe(true);
  });

  it('stains nothing in a tank with nothing standing', () => {
    const picture = draw('cycle', standing(0));
    expect([picture.isMediaStained, picture.ribbons.some(({ tone }) => tone === 'alizarin'), picture.leaders.some(({ isWrong }) => isWrong)]).toEqual([false, false, false]);
  });
});
