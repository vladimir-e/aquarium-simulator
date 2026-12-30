import { DEFAULT_CONFIG } from '../../simulation/config/index.js';
import { runCase, type Outcome } from './cases.js';

function outcomeOf(id: string): Outcome {
  try {
    return runCase(id, DEFAULT_CONFIG);
  } catch (error) {
    return { kind: 'lost', id, faults: [`${id}: threw ${String(error)}`] };
  }
}

/** A process the command hands cases to, one after another, by name. */
process.on('message', (id: string) => {
  process.send!(outcomeOf(id));
});
