/** Maths libraries differ in a float's last bits from one build of Node to the next, and nothing a mechanic does is this small. */
const FLOAT_NOISE = 1e-9;

const sameNumber = (a: number, b: number): boolean =>
  Math.abs(a - b) <= FLOAT_NOISE * Math.max(1e-6, Math.abs(a), Math.abs(b));

/** Every path at which two JSON values part, past the noise of floating point. */
export function drift(a: unknown, b: unknown, path = ''): string[] {
  if (typeof a === 'number' && typeof b === 'number') return sameNumber(a, b) ? [] : [`${path}: ${a} → ${b}`];
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return a === b ? [] : [`${path}: ${JSON.stringify(a)} → ${JSON.stringify(b)}`];
  }
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((key) =>
    drift((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], path === '' ? key : `${path}.${key}`)
  );
}
