import { DEFAULT_CONFIG } from '../../simulation/config/index.js';
import { runCase } from './cases.js';

/** A process the command hands cases to, one after another, by name. */
process.on('message', (id: string) => {
  process.send!(runCase(id, DEFAULT_CONFIG));
});
