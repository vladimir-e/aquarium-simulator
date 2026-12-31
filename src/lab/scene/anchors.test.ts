import { describe, expect, it } from 'vitest';
import { FILTER_TYPES } from '../../index.js';
import { tankOf } from '../testing.js';
import { anchors } from './anchors.js';
import { FILTERS } from './devices.js';
import { layScene } from './scene.js';

describe('anchors', () => {
  it('hangs the media of each filter where it stands', () => {
    for (const type of FILTER_TYPES) {
      const scene = layScene(tankOf({ filter: { enabled: true, type } }));
      const [x, y] = anchors(scene).filter!;
      expect(x > scene.box.width / 2).toBe(FILTERS[type].stands === 'beside');
      expect(y).toBeGreaterThan(0);
    }
  });

  it('has none for a device the tank does not have', () => {
    const off = { enabled: false };
    expect(anchors(layScene(tankOf({ filter: off, heater: off })))).toMatchObject({ filter: null, heater: null });
  });

  it('keeps the glass on the front pane, over the bed and under the waterline', () => {
    const scene = layScene(tankOf({}));
    const { bed, glass } = anchors(scene);
    expect(bed[1]).toBeLessThan(glass[1]);
    expect(glass[1]).toBeLessThan(scene.waterline);
    expect(glass[2]).toBe(0);
  });
});
