/**
 * Tick processing - advances simulation by one time unit.
 */

import { produce } from 'immer';
import type { SimulationState } from './state.js';
import { applyEffects, type Effect, type EffectTier } from './core/effects.js';
import { consistentHour } from './core/kinetics.js';
import { coreSystems } from './systems/index.js';
import { gasHours, hourEnd, isGasEffect, netSource, surfaceExchange, type Gas } from './systems/gas-exchange.js';
import { processEquipment, writePassiveResources } from './equipment/index.js';
import { processFlora, type FloraProcessingResult } from './flora/index.js';
import { processLivestock, type LivestockProcessingResult } from './livestock/index.js';
import { processBodies, type BodiesProcessingResult } from './livestock/bodies.js';
import { checkAlerts } from './alerts/index.js';
import { type TunableConfig, DEFAULT_CONFIG } from './config/index.js';

/**
 * Collects effects from core systems for a given tier.
 */
function collectSystemEffects(
  state: SimulationState,
  tier: EffectTier,
  config: TunableConfig,
  oxygen = state.resources.oxygen
): Effect[] {
  return coreSystems.filter((system) => system.tier === tier).flatMap((system) => system.update(state, config, oxygen));
}

/** The hour as the living tier meets it, and what the equipment puts in the gases, still to land. */
export interface Settled {
  state: SimulationState;
  gases: Effect[];
}

/**
 * `effects` applied to the tank, but for what moves its gases over the hour,
 * which joins `gases` until the hour ends. The immediate tier's gases are no
 * such source: they blend in with the water they came in.
 */
function applyHeld(tank: Settled, effects: Effect[], config: TunableConfig): Settled {
  const held = (effect: Effect): boolean => isGasEffect(effect) && effect.tier !== 'immediate';
  return {
    state: applyEffects(tank.state, effects.filter((effect) => !held(effect)), config),
    gases: [...tank.gases, ...effects.filter(held)],
  };
}

/**
 * The hour as the living tier meets it: the clock advanced, the passive
 * resources recalculated off the new hour — light among them — the
 * environment's own drift and evaporation applied, and the equipment's response
 * to what they left.
 *
 * The flora and the livestock both run against this rather than against the state
 * the tick was handed, so this is also the state anything measuring what a tick
 * did to them has to read. It is a pure function of `state`, so a measurement
 * can rebuild it from the same input and get the hour the tick actually ran.
 */
export function settleEnvironment(state: SimulationState, config: TunableConfig = DEFAULT_CONFIG): Settled {
  const opened = produce(state, (draft) => {
    draft.tick += 1;
    writePassiveResources(draft, config.optics);
    draft.resources.lightByHour[draft.tick % 24] = draft.resources.light;
  });
  const drifted = applyEffects(opened, collectSystemEffects(opened, 'immediate', config), config);
  const equipment = processEquipment(drifted, config);
  return applyHeld({ state: equipment.state, gases: [] }, equipment.effects, config);
}

/** Every step of an hour, in the order it ran, for whatever reads what it did. */
export interface Hour {
  settled: SimulationState;
  /** Dissolved O₂, mg/L, everything in it breathed on. */
  oxygen: number;
  flora: FloraProcessingResult;
  /** The tank the flora left. */
  planted: SimulationState;
  livestock: LivestockProcessingResult;
  bodies: BodiesProcessingResult;
  /** The tank rot and the nitrifiers meet. */
  living: SimulationState;
  /** mg/L the hour put in each gas, net of what it took out, but for the air's exchange. */
  source: Record<Gas, number>;
  /** The tank the hour leaves. */
  end: SimulationState;
}

/**
 * One hour, run without its alerts, in three tiers: the environment and the
 * equipment; plants and the blooms in one pass, then livestock, which read the
 * planting as the flora leave it, then the clutches and broods on the buffers
 * the hour's budgets just filled; then rot and the nitrifiers.
 *
 * What they do to the gases lands at the hour's end, with the air's exchange
 * over it. Everything that breathes does it on the one level of oxygen they all
 * leave the hour at together, each on its own response to it, so they take no
 * more than the water and the air offer.
 */
export function runHour(state: SimulationState, config: TunableConfig = DEFAULT_CONFIG): Hour {
  const settled = settleEnvironment(state, config);
  const air = gasHours(settled.state, config.gasExchange);
  const co2 = { ...air.co2, source: netSource(settled.gases).co2 };

  const breathing = (oxygen: number): { hour: Hour; left: number } => {
    const flora = processFlora(settled.state, config, { oxygen, co2 });
    const planted = applyHeld({ ...settled, state: flora.state }, flora.effects, config);

    const livestock = processLivestock(planted.state, config, oxygen);
    const kept = applyHeld({ ...planted, state: livestock.state }, livestock.effects, config);

    const bodies = processBodies(kept.state, config, oxygen);
    const living = applyHeld({ ...kept, state: bodies.state }, bodies.effects, config);

    const rested = applyHeld(living, collectSystemEffects(living.state, 'passive', config, oxygen), config);
    const source = netSource(rested.gases);
    const exchange = surfaceExchange(rested.state, source, config.gasExchange, settled.state.resources.kh);

    return {
      left: hourEnd(air.oxygen, source.oxygen),
      hour: {
        settled: settled.state,
        oxygen,
        flora,
        planted: planted.state,
        livestock,
        bodies,
        living: living.state,
        source,
        end: applyEffects(rested.state, [...rested.gases, ...exchange], config),
      },
    };
  };
  return consistentHour(settled.state.resources.oxygen, breathing, ({ left }) => left).hour;
}

/**
 * Advances the simulation by one tick (1 hour): runs it, then checks alerts and
 * adds any triggered logs. Returns a new state object (immutable).
 *
 * @param state - Current simulation state
 * @param config - Tunable configuration (defaults to DEFAULT_CONFIG)
 */
export function tick(
  state: SimulationState,
  config: TunableConfig = DEFAULT_CONFIG
): SimulationState {
  let newState = runHour(state, config).end;

  // Check alerts after all effects applied
  const alertResult = checkAlerts(newState, config);
  newState = produce(newState, (draft) => {
    // Update alert state (always, to track threshold crossings)
    draft.alertState = alertResult.alertState;
    // Add any triggered log entries
    if (alertResult.logs.length > 0) {
      draft.logs.push(...alertResult.logs);
    }
  });

  return newState;
}
