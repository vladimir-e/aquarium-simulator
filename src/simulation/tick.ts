/**
 * Tick processing - advances simulation by one time unit.
 */

import { produce } from 'immer';
import type { SimulationState } from './state.js';
import { applyEffects, isOrganicEffect, type Effect } from './core/effects.js';
import { consistentHour } from './core/kinetics.js';
import { getHourOfDay } from './core/clock.js';
import { temperatureDrift } from './systems/temperature-drift.js';
import { evaporation } from './systems/evaporation.js';
import { microbes } from './systems/microbes.js';
import { gasHours, hourEnd, isGasEffect, netSource, surfaceExchange, type Gas } from './systems/gas-exchange.js';
import { endOutages } from './equipment/power.js';
import { processEquipment } from './equipment/hour.js';
import { writePassiveResources } from './equipment/passive.js';
import { openFlora, type FloraBreath, type FloraProcessingResult } from './flora/index.js';
import { openLivestock, type LivestockBreath, type LivestockProcessingResult } from './livestock/index.js';
import { processBodies, type BodiesProcessingResult } from './livestock/bodies.js';
import { checkAlerts } from './alerts/index.js';

/** The tank partway through its hour, and the effects still to land at its end. */
export interface Settled {
  state: SimulationState;
  held: Effect[];
  /** Every effect of the hour so far, landed or held. */
  transfers: Effect[];
}

/** `effects` applied to the tank, but for those that wait for the hour's end: whatever moves a gas, for the air to answer all of it together. */
function land(tank: Settled, effects: Effect[], waits: (effect: Effect) => boolean = isGasEffect): Settled {
  return {
    state: applyEffects(tank.state, effects.filter((effect) => !waits(effect))),
    held: [...tank.held, ...effects.filter(waits)],
    transfers: [...tank.transfers, ...effects],
  };
}

/** What the living leave as waste and bodies waits too, and starts to rot the hour after. What they eat of it is gone before the hour's rot meets it. */
const landLiving = (tank: Settled, effects: Effect[]): Settled =>
  land(tank, effects, (effect) => isGasEffect(effect) || (isOrganicEffect(effect) && effect.resource !== 'food' && effect.delta.grams > 0));

/**
 * The hour as the living meet it: the clock advanced, the passive resources
 * recalculated off the new hour — light among them — the room's drift and
 * evaporation applied, the gases evaporation concentrates with them, and the
 * equipment's response to what they left.
 *
 * The flora and the livestock both run against this rather than against the state
 * the tick was handed, so this is also the state anything measuring what a tick
 * did to them has to read. It is a pure function of `state`, so a measurement
 * can rebuild it from the same input and get the hour the tick actually ran.
 */
export function settleEnvironment(state: SimulationState): Settled {
  const opened = produce(state, (draft) => {
    draft.tick += 1;
    writePassiveResources(draft);
    draft.resources.lightByHour[getHourOfDay(draft)] = draft.resources.light;
  });
  const weather = [...temperatureDrift(opened), ...evaporation(opened)];
  const equipment = processEquipment(applyEffects(opened, weather));
  return land(
    { state: equipment.state, held: [], transfers: [...weather, ...equipment.toppedOff] },
    equipment.effects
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
  /** The tank the hour leaves, each device its outage ends for running again in the next. */
  end: SimulationState;
}

/** An hour run on one level of oxygen, as far as the oxygen it leaves. */
interface Breath extends Pick<Hour, 'oxygen' | 'source'> {
  grown: FloraBreath;
  lived: LivestockBreath;
  /** What rot and the nitrifiers do. */
  microbial: Effect[];
}

/**
 * One hour, run without its alerts, in the order it is written: the room, the
 * equipment, plants and the blooms in one pass, livestock, which read the
 * planting as the flora leave it, rot and the nitrifiers, the air, and the eggs
 * and broods.
 *
 * What they do to the gases lands at the hour's end, with the air's exchange
 * over it. Everything that breathes does it on the one level of oxygen they all
 * leave the hour at together, each on its own response to it, so they take no
 * more than the water and the air offer. Every draw runs smooth in that level,
 * so there is always one: whatever the hour does by whole bodies burns nothing
 * and waits for its end, the dead for the next hour's rot, and the clutches and
 * broods for the tank it leaves.
 */
export function runHour(state: SimulationState): Hour {
  const settled = settleEnvironment(state);
  const air = gasHours(settled.state);
  const co2 = { ...air.co2, source: netSource(settled.held).co2 };

  const flora = openFlora(settled.state, co2);
  const fed = landLiving(settled, flora.uptake);
  const livestock = openLivestock(fed.state);

  const breathing = (oxygen: number): Breath => {
    const grown = flora.breathe(oxygen);
    const lived = livestock(oxygen);
    const { state: water, held } = landLiving(fed, [...grown.gases, ...lived.effects]);
    const microbial = microbes(water, oxygen);
    return { oxygen, grown, lived, microbial, source: netSource([...held, ...microbial]) };
  };
  const { oxygen, grown, lived, microbial, source } = consistentHour(settled.state.resources.oxygen, breathing, (breath) =>
    hourEnd(air.oxygen, breath.source.oxygen)
  );

  const flourished = grown.settle();
  const planted = landLiving({ ...settled, state: flourished.state }, flourished.effects);
  const kept = lived.settle(planted.state);
  const living = landLiving({ ...planted, state: kept.state }, kept.effects);
  const rested = land(living, microbial);
  const exchange = surfaceExchange(rested.state.resources, air, source);
  const breathed = applyEffects(rested.state, [...rested.held, ...exchange]);
  const bodies = processBodies(breathed);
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
    end: endOutages(applyEffects(bodies.state, bodies.effects)),
  };
}

/** The tank an hour left with its alerts checked: each crossing latched and logged. */
export function raiseAlerts(state: SimulationState): SimulationState {
  const { alertState, logs } = checkAlerts(state);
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
 */
export function tick(state: SimulationState): SimulationState {
  return raiseAlerts(runHour(state).end);
}
