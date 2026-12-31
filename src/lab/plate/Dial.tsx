import type { ReactElement } from 'react';
import type { Light } from '../../index.js';

const SIZE = 30;
const MIDDLE = SIZE / 2;
const RADIUS = MIDDLE - 3;

/** Midnight at the foot, noon at the top. */
const at = (hour: number): readonly [number, number] => {
  const angle = (hour / 24) * 2 * Math.PI + Math.PI / 2;
  return [MIDDLE + Math.cos(angle) * RADIUS, MIDDLE + Math.sin(angle) * RADIUS];
};

/** The day as a ring: the hours the lamp burns, and the hour it is. */
export function Dial({ hour, light }: { hour: number; light: Light }): ReactElement {
  const { startHour, duration } = light.schedule;
  const [from, to, now] = [at(startHour), at(startHour + duration), at(hour)];
  return (
    <svg width={SIZE} height={SIZE} aria-hidden="true">
      <circle cx={MIDDLE} cy={MIDDLE} r={RADIUS} fill="none" stroke="#c3ced4" strokeWidth="2.5" />
      {light.enabled && (
        <path
          d={`M${from.join(' ')}A${RADIUS} ${RADIUS} 0 ${duration > 12 ? 1 : 0} 1 ${to.join(' ')}`}
          fill="none"
          stroke="var(--lamp)"
          strokeWidth="2.5"
        />
      )}
      <circle cx={now[0]} cy={now[1]} r="3.6" fill="var(--ink)" stroke="#fff" strokeWidth="1.3" />
    </svg>
  );
}
