/**
 * Evaporation system tunable configuration.
 */

export interface EvaporationConfig {
  /** Transfer velocity on the air side: metres of room air an hour the open surface trades its vapour with */
  airTransfer: number;
}

export const evaporationDefaults: EvaporationConfig = {
  // Still indoor air over warm water moves by its own convection, some 2–3 mm/s;
  // the pool trade's figure for a surface nobody disturbs comes to about 10 m/h.
  airTransfer: 10,
};

export interface EvaporationConfigMeta {
  key: keyof EvaporationConfig;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
}

export const evaporationConfigMeta: EvaporationConfigMeta[] = [
  { key: 'airTransfer', label: 'Air-Side Transfer', unit: 'm/h', min: 1, max: 50, step: 1 },
];
