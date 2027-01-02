/** Units a keeper counts in, off the engine's litres and degrees Celsius. */

/** US liquid. */
export const LITERS_PER_GALLON = 3.785411784;

export const toFahrenheit = (celsius: number): number => (celsius * 9) / 5 + 32;
export const toCelsius = (fahrenheit: number): number => ((fahrenheit - 32) * 5) / 9;
