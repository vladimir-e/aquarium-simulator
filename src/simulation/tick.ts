/**
 * Tick processing - advances simulation by one time unit.
 */

import { produce } from 'immer';
import { tankConditions, floorPar, type Conditions } from './conditions.js';
import type { SimulationState } from './state.js';
import type { Booked } from './system.js';
import { applyEffects, type Effect } from './core/effects.js';
import { consistentHour } from './core/kinetics.js';
import { getHourOfDay } from './core/clock.js';
import { temperatureDrift } from './systems/temperature-drift.js';
import { evaporation } from './systems/evaporation.js';
import * as microbes from './systems/microbes.js';
import type { MicrobesResponse, OpenMicrobes } from './systems/microbes.js';
import { gasHours, hourEnd, isGasEffect, netSource, surfaceExchange, type Gas, type GasHours } from './systems/gas-exchange.js';
import { atoUpdate } from './equipment/ato.js';
import { endOutages } from './equipment/power.js';
import { processEquipment } from './equipment/hour.js';
import * as flora from './flora/index.js';
import type { FloraProcessingResult, FloraResponse, OpenFlora } from './flora/index.js';
import * as livestock from './livestock/index.js';
import type { LivestockProcessingResult, LivestockResponse, OpenLivestock } from './livestock/index.js';
import { processBodies, type BodiesProcessingResult } from './livestock/bodies.js';
import { checkAlerts } from './alerts/index.js';

/** `effects` applied to the tank and written in its books: the one place the hour does either. */
const book = (tank: Booked, effects: readonly Effect[]): Booked => ({
  ...tank,
  state: applyEffects(tank.state, effects),
  transfers: [...tank.transfers, ...effects],
});

/** `effects` booked, but for what moves a gas, which is held. */
function land(tank: Booked, effects: readonly Effect[]): Booked {
  const landed = book(tank, effects.filter((effect) => !isGasEffect(effect)));
  return { ...landed, held: [...tank.held, ...effects.filter(isGasEffect)] };
}

/** The tank once a system has moved its own `state` on and left `effects`. */
const moveOn = (tank: Booked, { state, effects }: { state: SimulationState; effects: readonly Effect[] }): Booked =>
  land({ ...tank, state }, effects);

/** What the hour held booked, with the air's answer to it. */
const release = (tank: Booked, answer: readonly Effect[]): Booked => book({ ...tank, held: [] }, [...tank.held, ...answer]);

/** An hour opened: the tank it runs in, and the conditions that stand for the whole of it. */
export interface Opened {
  tank: Booked;
  conditions: Conditions;
}

/**
 * The hour as the living meet it: the clock advanced and its light put on the
 * tank's record, the room's drift and evaporation applied, the water topped
 * off, the equipment's response to what they left, and the conditions all that
 * makes, read here once. Evaporation and the top-off change how much water
 * there is, so the gases they concentrate and dilute land with them, and only
 * what the equipment does to a gas is held.
 *
 * The flora and the livestock both run against this rather than against the state
 * the tick was handed, so this is also the state anything measuring what a tick
 * did to them has to read. It is a pure function of `state`, so a measurement
 * can rebuild it from the same input and get the hour the tick actually ran.
 */
export function openHour(state: SimulationState): Opened {
  const clocked = produce(state, (draft) => {
    draft.tick += 1;
    draft.lightByHour[getHourOfDay(draft)] = floorPar(draft);
  });
  const afterRoom = book({ state: clocked, held: [], transfers: [] }, [...temperatureDrift(clocked), ...evaporation(clocked)]);
  const afterTopOff = book(afterRoom, atoUpdate(afterRoom.state));
  const tank = moveOn(afterTopOff, processEquipment(afterTopOff.state));
  return { tank, conditions: tankConditions(tank.state) };
}

/** What every group does on one level of oxygen. */
interface Response {
  /** Dissolved O₂, mg/L, everything in the tank breathes on. */
  oxygen: number;
  flora: FloraResponse;
  livestock: LivestockResponse;
  /** The tank once the living have eaten, excreted and breathed in it. */
  afterBreath: Booked;
  microbes: MicrobesResponse;
}

interface Balance extends Response {
  /** The groups as they opened. */
  opened: { flora: OpenFlora; livestock: OpenLivestock; microbes: OpenMicrobes };
  /** The tank the flora have taken their nutrients from, which the livestock and the microbes open on. */
  afterUptake: Booked;
}

/**
 * The hour on the one level of oxygen everything in it leaves together: plants
 * and the blooms in one pass, livestock, which feed in the water the flora took
 * up from, and rot and the nitrifiers in what the living leave at that level,
 * each on its own response to it, so they take no more than the water and the
 * air offer.
 *
 * Every draw runs smooth in the level, so there is always one: whatever the
 * hour does by whole bodies burns nothing and waits for its close.
 *
 * CO₂ is not shared so. The flora fix theirs out of what the hour opened on,
 * with the equipment's and the air's; what is breathed out over the hour is
 * there for them in the next.
 */
function balanceHour({ tank, conditions }: Opened, air: GasHours): Balance {
  const ofFlora = flora.open(tank, conditions);
  const afterUptake = land(tank, ofFlora.uptake);
  const opened = {
    flora: ofFlora,
    livestock: livestock.open(afterUptake, conditions),
    microbes: microbes.open(afterUptake, conditions),
  };

  const respond = (oxygen: number): Response => {
    const grown = flora.respond(opened.flora, { oxygen });
    const lived = livestock.respond(opened.livestock, { oxygen });
    const afterBreath = land(afterUptake, [...grown.effects, ...lived.effects]);
    return {
      oxygen,
      flora: grown,
      livestock: lived,
      afterBreath,
      microbes: microbes.respond(opened.microbes, { oxygen, pools: afterBreath.state }),
    };
  };
  const oxygenLeft = ({ afterBreath, microbes: { effects } }: Response): number =>
    hourEnd(air.oxygen, netSource([...afterBreath.held, ...effects]).oxygen);

  return { ...consistentHour(tank.state.resources.oxygen, respond, oxygenLeft), opened, afterUptake };
}

/** Every step of an hour, in the order it ran, for whatever reads what it did. */
export interface Hour {
  /** The tank the room and the equipment left, which the hour runs in. */
  opened: SimulationState;
  /** What its slow stocks and its equipment make of that tank, for the whole hour. */
  conditions: Conditions;
  /** The tank the flora have taken their nutrients from. */
  afterUptake: SimulationState;
  /** Dissolved O₂, mg/L, everything in it breathed on. */
  oxygen: number;
  /** The tank the living have eaten, excreted and breathed in, as rot and the nitrifiers meet it. */
  afterBreath: SimulationState;
  flora: FloraProcessingResult;
  livestock: LivestockProcessingResult;
  /** mg/L the equipment, the living and the microbes put in each gas, net of what they took out: all the air answers. */
  source: Record<Gas, number>;
  bodies: BodiesProcessingResult;
  /** Every effect the hour applied, in the order it did, each with its cause. */
  transfers: Effect[];
  /** The tank the hour leaves, each device its outage ends for running again in the next. */
  end: SimulationState;
}

/**
 * The balanced hour landed: what the microbes did, then each group lived out —
 * the microbes, the flora and the livestock, their waste and their dead for the
 * next hour's rot — then the gases with the air's exchange over them, then the
 * eggs and broods.
 */
function closeHour(
  { opened, afterBreath, ...response }: Balance,
  conditions: Conditions,
  air: GasHours
): Pick<Hour, 'flora' | 'livestock' | 'source' | 'bodies' | 'transfers' | 'end'> {
  const afterWork = land(afterBreath, response.microbes.effects);
  const afterMicrobes = moveOn(afterWork, microbes.close(afterWork.state, opened.microbes, response.microbes));
  const grown = flora.close(afterMicrobes.state, opened.flora, response.flora);
  const afterFlora = moveOn(afterMicrobes, grown);
  const lived = livestock.close(afterFlora.state, opened.livestock, response.livestock);
  const afterLivestock = moveOn(afterFlora, lived);
  const source = netSource(afterLivestock.held);
  const afterAir = release(afterLivestock, surfaceExchange(afterLivestock.state.resources, air, source));
  const bodies = processBodies(afterAir.state, conditions);
  const { state, transfers } = book({ ...afterAir, state: bodies.state }, bodies.effects);
  return { flora: grown, livestock: lived, source, bodies, transfers, end: endOutages(state) };
}

/** One hour, run without its alerts: opened, balanced and closed. */
export function runHour(state: SimulationState): Hour {
  const opened = openHour(state);
  const air = gasHours(opened.tank.state, opened.conditions);
  const balance = balanceHour(opened, air);
  return {
    opened: opened.tank.state,
    conditions: opened.conditions,
    afterUptake: balance.afterUptake.state,
    oxygen: balance.oxygen,
    afterBreath: balance.afterBreath.state,
    ...closeHour(balance, opened.conditions, air),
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
