import { expose } from 'comlink';
import { DEFAULT_CONFIG, type SimulationState } from '../../index.js';
import { runForward, type Keeper, type Run } from '../../keeper/index.js';
import { forecast } from '../hands/forecast.js';

/** Hours between the samples a tank's history keeps: eight a day, 2 pm among them. */
const SAMPLE_EVERY = 3;

const runner = {
  run: (state: SimulationState, keeper: Keeper, untilTick: number): Run =>
    runForward(state, { keeper, config: DEFAULT_CONFIG, untilTick, sampleEvery: SAMPLE_EVERY }),
  forecast,
};

export type Runner = typeof runner;

expose(runner);
