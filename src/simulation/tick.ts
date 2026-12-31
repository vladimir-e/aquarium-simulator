/**
 * Tick processing - advances simulation by one time unit.
 */

import { produce } from 'immer';
import type { SimulationState } from './state.js';
import { applyEffects, isOrganicEffect, type Effect, type EffectTier } from './core/effects.js';
import { consistentHour } from './core/kinetics.js';
import { coreSystems } from './systems/index.js';
import { gasHours, hourEnd, isGasEffect, netSource, surfaceExchange, type Gas } from './systems/gas-exchange.js';
import { processEquipment, writePassiveResources } from './equipment/index.js';
import { openFlora, type FloraBreath, type FloraProcessingResult } from './flora/index.js';
import { openLivestock, type LivestockBreath, type LivestockProcessingResult } from './livestock/index.js';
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

/** The tank partway through its hour, and the effects still to land at its end. */
export interface Settled {
  state: SimulationState;
  held: Effect[];
  /** Every effect of the hour so far, landed or held. */
  transfers: Effect[];
}

/**
 * Whether an effect waits for the end of the hour: what moves the gases, but
 * for the immediate tier's, which blend in with the water they came in, and
 * what the living leave as waste and bodies, which starts to rot the hour after. What
 * they eat of it is gone before the hour's rot meets it.
 */
const landsLast = (effect: Effect): boolean =>
  isGasEffect(effect)
    ? effect.tier !== 'immediate'
    : isOrganicEffect(effect) && effect.resource !== 'food' && effect.tier === 'active' && effect.delta.grams > 0;

/** `effects` applied to the tank, but for those that land last, which it holds. */
function applyHeld(tank: Settled, effects: Effect[], config: TunableConfig): Settled {
  return {
    state: applyEffects(tank.state, effects.filter((effect) => !landsLast(effect)), config),
    held: [...tank.held, ...effects.filter(landsLast)],
    transfers: [...tank.transfers, ...effects],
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
  const drift = collectSystemEffects(opened, 'immediate', config);
  const equipment = processEquipment(applyEffects(opened, drift, config), config);
  return applyHeld(
    { state: equipment.state, held: [], transfers: [...drift, ...equipment.toppedOff] },
    equipment.effects,
    config
  );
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
  /** The tank rot and the nitrifiers meet. */
  living: SimulationState;
  /** mg/L the hour put in each gas, net of what it took out, but for the air's exchange. */
  source: Record<Gas, number>;
  bodies: BodiesProcessingResult;
  /** Every effect the hour applied, in the order it ran, each with its cause. */
  transfers: Effect[];
  /** The tank the hour leaves. */
  end: SimulationState;
}

/** An hour run on one level of oxygen, as far as the oxygen it leaves. */
interface Breath extends Pick<Hour, 'oxygen' | 'source'> {
  grown: FloraBreath;
  lived: LivestockBreath;
  /** What rot and the nitrifiers do. */
  passive: Effect[];
}

/**
 * One hour, run without its alerts, in three tiers: the environment and the
 * equipment; plants and the blooms in one pass, then livestock, which read the
 * planting as the flora leave it; then rot and the nitrifiers.
 *
 * What they do to the gases lands at the hour's end, with the air's exchange
 * over it. Everything that breathes does it on the one level of oxygen they all
 * leave the hour at together, each on its own response to it, so they take no
 * more than the water and the air offer. Every draw runs smooth in that level,
 * so there is always one: whatever the hour does by whole bodies burns nothing
 * and waits for its end, the dead for the next hour's rot, and the clutches and
 * broods for the tank it leaves.
 */
export function runHour(state: SimulationState, config: TunableConfig = DEFAULT_CONFIG): Hour {
  const settled = settleEnvironment(state, config);
  const air = gasHours(settled.state, config.gasExchange);
  const co2 = { ...air.co2, source: netSource(settled.held).co2 };

  const flora = openFlora(settled.state, config, co2);
  const fed = applyHeld(settled, flora.uptake, config);
  const livestock = openLivestock(fed.state, config);

  const breathing = (oxygen: number): Breath => {
    const grown = flora.breathe(oxygen);
    const lived = livestock(oxygen);
    const { state: water, held } = applyHeld(fed, [...grown.gases, ...lived.effects], config);
    const passive = collectSystemEffects(water, 'passive', config, oxygen);
    return { oxygen, grown, lived, passive, source: netSource([...held, ...passive]) };
  };
  const { oxygen, grown, lived, passive, source } = consistentHour(settled.state.resources.oxygen, breathing, (breath) =>
    hourEnd(air.oxygen, breath.source.oxygen)
  );

  const flourished = grown.settle();
  const planted = applyHeld({ ...settled, state: flourished.state }, flourished.effects, config);
  const kept = lived.settle(planted.state);
  const living = applyHeld({ ...planted, state: kept.state }, kept.effects, config);
  const rested = applyHeld(living, passive, config);
  const exchange = surfaceExchange(rested.state.resources, air, source);
  const breathed = applyEffects(rested.state, [...rested.held, ...exchange], config);
  const bodies = processBodies(breathed, config);
  return {
    settled: settled.state,
    oxygen,
    flora: flourished,
    planted: planted.state,
    livestock: kept,
    living: living.state,
    source,
    bodies,
    transfers: [...rested.transfers, ...exchange, ...bodies.effects],
    end: applyEffects(bodies.state, bodies.effects, config),
  };
}

/** The tank an hour left with its alerts checked: each crossing latched and logged. */
export function raiseAlerts(state: SimulationState, config: TunableConfig = DEFAULT_CONFIG): SimulationState {
  const { alertState, logs } = checkAlerts(state, config);
  return produce(state, (draft) => {
    draft.alertState = alertState;
    if (logs.length > 0) draft.logs.push(...logs);
  });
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
  return raiseAlerts(runHour(state, config).end, config);
}
