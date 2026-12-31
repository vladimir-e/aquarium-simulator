import { expose } from 'comlink';
import { forecast } from '../hands/forecast.js';
import { carryOn } from '../hands/keeping.js';

const runner = { run: carryOn, forecast };

export type Runner = typeof runner;

expose(runner);
