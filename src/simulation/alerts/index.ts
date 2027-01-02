/** Every alert, checked on the tank an hour leaves. */

import type { Alert } from './types.js';
import type { LogEntry } from '../tank/logging.js';
import type { AlertState, SimulationState } from '../tank/state.js';
import { waterLevelAlert } from './water-level.js';
import { bloomAlerts } from './bloom.js';
import { highAmmoniaAlert } from './high-ammonia.js';
import { highNitriteAlert } from './high-nitrite.js';
import { highNitrateAlert } from './high-nitrate.js';
import { lowOxygenAlert } from './low-oxygen.js';
import { highCo2Alert } from './high-co2.js';
import { deadBodyAlert } from './dead-body.js';

export type { Alert, AlertResult } from './types.js';
export { waterLevelAlert } from './water-level.js';
export {
  bloomAlert,
  bloomAlerts,
  bloomLevel,
  BLOOM_COVERAGE_LINE,
  PLANT_LIGHT_LINE,
} from './bloom.js';
export { highAmmoniaAlert } from './high-ammonia.js';
export { highNitriteAlert } from './high-nitrite.js';
export { highNitrateAlert } from './high-nitrate.js';
export { lowOxygenAlert } from './low-oxygen.js';
export { highCo2Alert } from './high-co2.js';
export { deadBodyAlert, BODY_LINE } from './dead-body.js';

export const alerts: Alert[] = [
  waterLevelAlert,
  ...bloomAlerts,
  highAmmoniaAlert,
  highNitriteAlert,
  highNitrateAlert,
  lowOxygenAlert,
  highCo2Alert,
  deadBodyAlert,
];

export interface CheckAlertsResult {
  logs: LogEntry[];
  alertState: AlertState;
}

export function checkAlerts(state: SimulationState): CheckAlertsResult {
  const results = alerts.map((alert) => alert.check(state));

  const logs = results.map((r) => r.log).filter((log): log is LogEntry => log !== null);

  const alertState: AlertState = {
    ...state.alertState,
    ...results.reduce((acc, r) => ({ ...acc, ...r.alertState }), {}),
  };

  return { logs, alertState };
}
