import { expose } from 'comlink';
import type { Run } from '../../keeper/index.js';
import { forecast } from '../hands/forecast.js';
import { live, type Life } from '../hands/keeping.js';
import { SAMPLE_EVERY } from './sampling.js';

const runner = {
  run: (life: Life, untilTick: number): Run => live(life, { untilTick, sampleEvery: SAMPLE_EVERY }),
  forecast,
};

export type Runner = typeof runner;

expose(runner);
