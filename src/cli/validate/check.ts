/** One thing that must be so of a tank, whether it is, and what was seen. */
export interface Check {
  says: string;
  holds: boolean;
  seen: string;
  /** Left out of one expected to hold. */
  open?: Open;
}

/** The question a check that does not hold yet leaves, and how far short of holding it is excused. */
export interface Open {
  asks: string;
  excuses: string;
  within: boolean;
}

/** Why a check fails the run: false with no question open on it, false past what its marker excuses, or true with the marker still on. */
export function wrongWithCheck({ says, holds, seen, open }: Check): string | undefined {
  if (open === undefined) return holds ? undefined : `"${says}" is false (${seen})`;
  if (holds) return `"${says}" is answered, it holds now (${seen}): remove its open marker`;
  return open.within ? undefined : `"${says}" is past what its open marker excuses, ${open.excuses} (${seen})`;
}
