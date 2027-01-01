import { tankConditions } from '../../index.js';
import { once } from '../once.js';

/** The conditions a tank stands in, read off it once. */
export const surroundingsOf = once(tankConditions);
