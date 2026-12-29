/**
 * Gas exchange system tunable configuration.
 */

export interface GasExchangeConfig {
  /** CO2 in the room's air, ppm by volume: what the water's CO2 equilibrates against */
  roomCo2: number;
  /** Base O2 saturation at reference temperature (mg/L at 15°C) */
  o2SaturationBase: number;
  /** Change in saturation per °C (negative = less O2 as temp increases) */
  o2SaturationSlope: number;
  /** Reference temperature for saturation calculation (°C) */
  o2ReferenceTemp: number;
  /** Transfer velocity across an unstirred surface, quoted at a Schmidt number of 600 (cm/h) */
  stillPistonVelocity: number;
  /** Speed a filter's or powerhead's return enters the tank at: the kinetic energy each litre of flow carries (m/s) */
  returnVelocity: number;
  /** Share of the mechanical power put into the water that is dissipated at the surface, where the gas film is (0–1) */
  surfaceEnergyShare: number;
  /** Share of a bubble's oxygen deficit closed per metre it rises: a diffuser's standard oxygen transfer efficiency (1/m) */
  bubbleTransferPerMetre: number;
  /** Transfer velocity on the air side of an open surface in still room air (cm/h) */
  airSideVelocity: number;
}

export const gasExchangeDefaults: GasExchangeConfig = {
  // Outdoor air is ~420 ppm; an occupied, ordinarily ventilated room sits at
  // 600–1000 (ASHRAE 62.1's ventilation target is ~700 above outdoors at most).
  roomCo2: 800,
  // Henry's Law calibration: 10.08 at 15°C, slope -0.17 per °C
  // Produces: 20°C→9.23, 25°C→8.38, 30°C→7.53 (within 5% of real values)
  o2SaturationBase: 10.08,
  o2SaturationSlope: -0.17,
  o2ReferenceTemp: 15,
  // k600 of a lake under no wind, where only convection renews the surface:
  // 2.07 cm/h (Cole & Caraco 1998, Limnol. Oceanogr. 43); 1–2 in other
  // low-wind fits (Crusius & Wanninkhof 2003).
  stillPistonVelocity: 2,
  // A canister's rated flow leaves 12–16 mm tubing at 1–3 m/s; a spray bar, a
  // lily pipe or a real, part-clogged filter returns it at a few tenths.
  returnVelocity: 0.5,
  // Most of a submerged jet's or a plume's energy is spent in the bulk. With
  // this share the surface under an air stone transfers about as much as its
  // bubbles do, the order measured for diffused aeration (surface 59–85 % of
  // bubble transfer in a deep tank, DeMoyer et al. 2003, Water Res. 37), and
  // a canister's surface runs at k600 ≈ 10 cm/h, inside the 5–20 an agitated
  // tank surface is measured at. An order of magnitude, not a measurement.
  surfaceEnergyShare: 0.05,
  // Clean-water oxygen transfer efficiency per metre of submergence: ~6.5 %
  // for fine-pore diffusers, ~2.5 % for coarse bubbles (US EPA 1989, Design
  // Manual: Fine Pore Aeration Systems). An air stone's 2–4 mm bubbles in
  // tank water sit between.
  bubbleTransferPerMetre: 0.04,
  // Air-side transfer velocity of water vapour over still water, ~0.3 cm/s
  // (Schwarzenbach, Gschwend & Imboden, Environmental Organic Chemistry).
  airSideVelocity: 1000,
};

export interface GasExchangeConfigMeta {
  key: keyof GasExchangeConfig;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
}

export const gasExchangeConfigMeta: GasExchangeConfigMeta[] = [
  { key: 'roomCo2', label: 'Room CO2', unit: 'ppm', min: 300, max: 3000, step: 50 },
  { key: 'o2SaturationBase', label: 'O2 Saturation Base', unit: 'mg/L', min: 6, max: 12, step: 0.5 },
  { key: 'o2SaturationSlope', label: 'O2 Saturation Slope', unit: 'mg/L/°C', min: -0.25, max: 0, step: 0.01 },
  { key: 'o2ReferenceTemp', label: 'O2 Reference Temp', unit: '°C', min: 10, max: 25, step: 1 },
  { key: 'stillPistonVelocity', label: 'Still-Surface Transfer Velocity (k600)', unit: 'cm/h', min: 0.5, max: 4, step: 0.1 },
  { key: 'returnVelocity', label: 'Return Velocity', unit: 'm/s', min: 0.1, max: 3, step: 0.1 },
  { key: 'surfaceEnergyShare', label: 'Surface Energy Share', unit: '', min: 0.005, max: 1, step: 0.005 },
  { key: 'bubbleTransferPerMetre', label: 'Bubble O2 Transfer per Metre', unit: '/m', min: 0.01, max: 0.1, step: 0.005 },
  { key: 'airSideVelocity', label: 'Air-Side Transfer Velocity', unit: 'cm/h', min: 300, max: 3000, step: 50 },
];
