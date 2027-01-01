import type { ReactElement } from 'react';

export function Mark(): ReactElement {
  return (
    <span className="mark">
      <svg viewBox="0 0 26 26" width="26" height="26" aria-hidden="true">
        <rect x="1.5" y="3.5" width="23" height="19" rx="3" fill="#fff" stroke="#13212B" strokeWidth="1.6" />
        <path d="M2.3 10c3-1.7 5.3 1.7 8 0s5.3 1.7 8 0 3.6.9 5.4 0v9.6a2.1 2.1 0 0 1-2.1 2.1H4.4a2.1 2.1 0 0 1-2.1-2.1z" fill="#5FB3D1" />
        <circle cx="17" cy="16" r="2.7" fill="#C01E5C" />
      </svg>
      <span className="mark-name">aquarium-simulator</span>
    </span>
  );
}
