import type { Co2Generator, HardscapeItemSpec, HardscapeType, Heater, Light } from '../simulation/index.js';

const LIGHTS_ON = 10;

/** A fixture of so much PAR, on from 10:00 for so many hours. */
export const lit = (par: number, hours: number): Partial<Light> => ({
  enabled: true,
  par,
  schedule: { startHour: LIGHTS_ON, duration: hours },
});

/** CO₂ on an hour ahead of the lights, for as many hours as they burn. */
export const injected = (bubbleRate: number, hours: number): Partial<Co2Generator> => ({
  enabled: true,
  bubbleRate,
  schedule: { startHour: LIGHTS_ON - 1, duration: hours },
});

export const heated = (targetTemperature: number, wattage: number): Partial<Heater> => ({
  enabled: true,
  targetTemperature,
  wattage,
});

export const scape = (...types: HardscapeType[]): { items: HardscapeItemSpec[] } => ({
  items: types.map((type, i) => ({ id: `${type}-${i}`, type })),
});
