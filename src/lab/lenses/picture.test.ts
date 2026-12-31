import { describe, expect, it } from 'vitest';
import { PRESETS } from '../../presets/index.js';
import { GAUGES, say } from '../hands/gauges.js';
import { edgesOf, severityOf } from '../hands/bands.js';
import { plateShot } from '../plate/shot.js';
import { layScene } from '../scene/scene.js';
import { freshTank } from '../tank/tank.js';
import type { LabTank } from '../terms.js';
import { BUSY, fishOf, tankOf } from '../testing.js';
import { sayAmount } from './amounts.js';
import { flowsOf } from './flows.js';
import { LENS_IDS, lensOf, type LensId } from './lenses.js';
import { pictureOf, type Box, type Picture } from './picture.js';

const draw = (id: LensId, tank: LabTank): Picture =>
  pictureOf({ lens: lensOf(id), tank, scene: layScene(tank.state), shot: plateShot(tank.state.tank.capacity), measure: (text) => text.length * 6.5 });

const TANKS: LabTank[] = [BUSY, ...PRESETS.map(({ id }) => freshTank(id))];

const meet = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

describe.each(LENS_IDS)('the %s lens on a tank', (id) => {
  it('shows the engine’s own figures in its vessels, each stained as it stands', () => {
    for (const tank of TANKS) {
      const { vessels } = draw(id, tank);
      expect(vessels.length).toBeGreaterThan(0);
      const edges = edgesOf(tank.state);
      for (const vessel of vessels) {
        const value = GAUGES[vessel.id].read(tank.state);
        expect(vessel.value).toBe(say(vessel.id, value));
        expect(vessel.severity).toBe(severityOf(vessel.id, value, edges));
      }
    }
  });

  it('writes each flow’s figure on its ribbon, inside the picture', () => {
    for (const tank of TANKS) {
      const { flows } = flowsOf(lensOf(id), tank.hour!);
      const { ribbons } = draw(id, tank);
      for (const { id: ribbon, label, path } of ribbons) {
        const { spec, amount } = flows.find((flow) => flow.spec.id === ribbon)!;
        expect(label.text.split(' ')[0]).toBe(sayAmount(spec.stock, amount));
        for (const [x, y] of path.flat()) expect([x > 0 && x < 1180, y > 0 && y < 500]).toEqual([true, true]);
      }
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
    expect(picture.ribbons.filter(({ isWrong }) => isWrong).map(({ id }) => id)).toEqual(['nitrite-made']);
    expect(picture.isMediaStained).toBe(true);
    expect(picture.leaders.find(({ id }) => id === 'filterBacteria')!.isWrong).toBe(true);
  });

  it('stains nothing in a tank with nothing standing', () => {
    const picture = draw('cycle', standing(0));
    expect([picture.isMediaStained, picture.ribbons.some(({ isWrong }) => isWrong), picture.leaders.some(({ isWrong }) => isWrong)]).toEqual([false, false, false]);
  });
});
