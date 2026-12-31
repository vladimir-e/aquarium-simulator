import { expose } from 'comlink';
import { forecast } from '../hands/forecast.js';
import { mendFor } from '../lenses/lead.js';
import { carryOn } from '../hands/keeping.js';

const runner = { run: carryOn, forecast, mend: mendFor };

export type Runner = typeof runner;

expose(runner);
