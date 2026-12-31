import { expect, it } from 'vitest';
import { PRESETS } from '../../presets/index.js';
import { SHELVES } from './captions.js';

it('every preset stands on a shelf, once', () => {
  expect(SHELVES.flatMap(({ tanks }) => tanks).sort()).toEqual(PRESETS.map(({ id }) => id).sort());
});
