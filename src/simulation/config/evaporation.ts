/**
 * Evaporation system tunable configuration.
 */

export interface EvaporationConfig {
  /**
   * Water an open surface loses per kPa of vapour-pressure deficit, mm/day
   * (= L per m² per day). Carrier's pool equation as ASHRAE carries it,
   * `w = A × (0.089 + 0.0782 v) × Δp / Y` kg/s with Δp in kPa and Y the latent
   * heat, 2440 kJ/kg at 25 °C: in indoor air at v ≈ 0.1 m/s that is
   * 3.4 mm/day/kPa, and ASHRAE's activity factor for an undisturbed private
   * pool halves it. A 25.5 °C tank in a 22 °C room at half humidity runs a
   * ~1.9 kPa deficit, so ~3 mm a day: 1.5 % of a 5 gal, 0.6 % of a 75 gal.
   */
  transferRate: number;
  /** Relative humidity of the room's air, 0..1 */
  roomHumidity: number;
}

export const evaporationDefaults: EvaporationConfig = {
  transferRate: 1.7,
  roomHumidity: 0.5,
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
  { key: 'transferRate', label: 'Transfer Rate', unit: 'mm/day/kPa', min: 0.5, max: 4, step: 0.1 },
  { key: 'roomHumidity', label: 'Room Humidity', unit: 'fraction', min: 0.1, max: 0.9, step: 0.05 },
];
