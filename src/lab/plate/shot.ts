import { boxOf } from '../scene/box.js';
import type { Shot } from '../scene/camera.js';

/** The picture the tank has on the plate, and the room its glass has in it. */
export const PICTURE = { width: 1180, height: 500 } as const;
const GLASS = { width: 586, height: 246 } as const;

/** The large tank as the plate shows it: as big as its glass can stand beside the finding. */
export function plateShot(capacity: number): Shot {
  const { width, height } = boxOf(capacity);
  return { cx: 628, cy: 286, inch: Math.min(GLASS.width / width, GLASS.height / height), yaw: -0.3, pitch: 0.15 };
}
