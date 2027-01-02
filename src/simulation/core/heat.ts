/** How fast a tank's size lets its temperature move, into the room or off a heater alike. */

/** Litres the rates of cooling and heating are quoted at. */
export const REFERENCE_VOLUME = 100;

/** Power they scale with volume at, off the surface-area-to-volume ratio. */
export const VOLUME_EXPONENT = 1 / 3;

/** How many times faster this much water changes temperature than the reference volume does. */
export const volumeScale = (water: number): number => Math.pow(REFERENCE_VOLUME / water, VOLUME_EXPONENT);
