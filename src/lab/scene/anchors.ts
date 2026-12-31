import type { Spot3 } from './camera.js';
import { DIFFUSER_AT, FILTERS, HEATER_AT } from './devices.js';
import { lampAt } from './layers.js';
import { bedHeight, type Place, type Scene } from './scene.js';

/** The places in a tank that a label or a flow can hang from, in the inches a `camera` turns to pixels. A device the tank does not have is null. */
export interface Anchors {
  /** The middle of the filter's media, wherever the filter stands. */
  filter: Spot3 | null;
  heater: Spot3 | null;
  diffuser: Spot3 | null;
  lamp: Spot3 | null;
  /** Open bed near the front pane. */
  bed: Spot3;
  surface: Spot3;
  /** On the front pane, under the waterline. */
  glass: Spot3;
  animals: ReadonlyMap<string, Spot3>;
  plants: ReadonlyMap<string, Spot3>;
}

const placed = (things: readonly (Place & { id: string })[]): Map<string, Spot3> => new Map(things.map(({ id, x, y, z }) => [id, [x, y, z]]));

/** The anchors of a tank at rest. A renderer has them with its animals where they have swum to. */
export function anchors(scene: Scene): Anchors {
  const { box, waterline, kit, animals, plants } = scene;
  const { top, bottom } = HEATER_AT(scene);
  const front = box.depth * 0.15;
  const [bubbleX, bubbleZ] = DIFFUSER_AT(scene);
  return {
    filter: kit.filter && FILTERS[kit.filter.type].media(scene),
    heater: kit.devices.heater && [top[0], (top[1] + bottom[1]) / 2, top[2]],
    diffuser: kit.devices.co2Generator && [bubbleX, bedHeight(scene, bubbleX, bubbleZ) + 1, bubbleZ],
    lamp: kit.lamp ? [0, lampAt(scene).y, box.depth / 2] : null,
    bed: [0, bedHeight(scene, 0, front), front],
    surface: [0, waterline, box.depth / 2],
    glass: [-box.width * 0.4, waterline * 0.6, 0],
    animals: placed(animals),
    plants: placed(plants),
  };
}
