export const LITERS_PER_GALLON = 3.785411784;

export const toCelsius = (f: number): number => ((f - 32) * 5) / 9;
export const toFahrenheit = (c: number): number => (c * 9) / 5 + 32;

export const round = (value: number, digits: number): number => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

/** One unit of the engine's bacteria, in cells. */
const CELLS_PER_UNIT = 1e6;

const SI_PREFIXES = ['', 'k', 'M', 'G', 'T'];

/** A colony in cells, on an SI prefix: colonies span six orders of magnitude. */
export function cellCount(units: number): string {
  let cells = units * CELLS_PER_UNIT;
  let step = 0;
  while (step < SI_PREFIXES.length - 1 && Number(cells.toFixed(1)) >= 1000) {
    cells /= 1000;
    step++;
  }
  return step === 0 ? Math.round(cells).toString() : `${cells.toFixed(1)} ${SI_PREFIXES[step]}`;
}
