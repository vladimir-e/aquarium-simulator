import { expose } from 'comlink';
import { DEFAULT_CONFIG, type SimulationState } from '../../index.js';
import { runForward, type Keeper, type Run } from '../../keeper/index.js';
import { forecast } from '../hands/forecast.js';
import { SAMPLE_EVERY } from './sampling.js';

const runner = {
  run: (state: SimulationState, keeper: Keeper, untilTick: number): Run =>
    runForward(state, { keeper, config: DEFAULT_CONFIG, untilTick, sampleEvery: SAMPLE_EVERY }),
  forecast,
};

export type Runner = typeof runner;

expose(runner);
