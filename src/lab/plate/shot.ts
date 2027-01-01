import { boxOf } from '../scene/box.js';
import type { Room } from '../lenses/picture.js';
import type { Shot } from '../scene/camera.js';

/** The picture the tank has on the plate, and the room its glass has in it. */
export const PICTURE = { width: 1180, height: 500 } as const;

/** What a lens has of the picture: all but the bar over it and the corner the finding is told in. */
export const ROOM: Room = {
  edges: { x: 12, y: 58, width: 1156, height: 424 },
  taken: [{ x: 0, y: 0, width: 288, height: 356 }],
  row: [250, 904],
  scale: 1,
  handle: 34,
};

/** What the picture is shrunk to in the corner. */
export const CORNER_SCALE = 0.4672;

/** What of it the corner has room for. */
const CORNER = { x: 284, y: 28, width: 764, height: 476 } as const;

/** The same picture shrunk into the corner: its glasses drawn larger to be read there, and nothing written beside them. */
export const CORNER_ROOM: Room = { edges: CORNER, taken: [], row: [0, 0], scale: 1.42, isBare: true };

const GLASS = { width: 586, height: 246 } as const;

/** The large tank as the plate shows it: as big as its glass can stand beside the finding. */
export function plateShot(capacity: number): Shot {
  const { width, height } = boxOf(capacity);
  return { cx: 628, cy: 286, inch: Math.min(GLASS.width / width, GLASS.height / height), yaw: -0.3, pitch: 0.15 };
}
