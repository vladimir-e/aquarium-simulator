/**
 * Air pump equipment for aeration.
 *
 * An air pump pushes room air through a stone on the floor of the tank. The
 * air it moves is what the tank is aerated by: gas exchange reads the bubbles'
 * own transfer and the surface they stir off the litres an hour, and the
 * plume lifts a little water with it.
 */

export interface AirPump {
  /** Whether air pump is running */
  enabled: boolean;
}

export const DEFAULT_AIR_PUMP: AirPump = {
  enabled: false,
};

/**
 * Air pump specifications.
 * Based on typical aquarium air pumps (Tetra Whisper, Marina, etc.)
 */
export interface AirPumpSpec {
  /** Litres of air an hour per litre of tank the pump is sized to deliver */
  targetAirTurnover: number;
  /** The most air one pump and stone deliver (L/h) */
  maxOutputLph: number;
  /** Flow contribution from bubble uplift (L/h per L/h of air) */
  flowPerAirLph: number;
}

/**
 * The pump is sized to its tank, like a filter: a litre of air an hour for
 * each litre of water — 40 L/h on a nano, 150 on a 40 gal — up to what one
 * pump and stone deliver.
 */
export const AIR_PUMP_SPEC: AirPumpSpec = {
  targetAirTurnover: 1,
  maxOutputLph: 400,
  flowPerAirLph: 0.1, // 10% of air output converts to water flow
};

/**
 * Gets the air output for a tank of given capacity (L/h):
 * capacity × target air turnover, capped at the pump's ceiling.
 */
export function getAirPumpOutput(tankCapacityLiters: number): number {
  return Math.min(tankCapacityLiters * AIR_PUMP_SPEC.targetAirTurnover, AIR_PUMP_SPEC.maxOutputLph);
}

/**
 * Gets the water flow contribution from air pump bubble uplift (L/h).
 * This is a small fraction of the air output.
 */
export function getAirPumpFlow(tankCapacityLiters: number): number {
  return getAirPumpOutput(tankCapacityLiters) * AIR_PUMP_SPEC.flowPerAirLph;
}

/**
 * Checks if an air pump is undersized for the given tank capacity: the tank
 * asks for more air than one pump delivers.
 */
export function isAirPumpUndersized(tankCapacityLiters: number): boolean {
  return tankCapacityLiters * AIR_PUMP_SPEC.targetAirTurnover > AIR_PUMP_SPEC.maxOutputLph;
}
