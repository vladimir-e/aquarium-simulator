/**
 * Tick processing - advances simulation by one time unit.
 */

import { produce } from 'immer';
import { conditionsUnder, lampLight } from './conditions.js';
import type { Conditions } from '../tank/conditions.js';
import type { SimulationState } from '../tank/state.js';
import type { Booked, Opened, System } from '../tank/system.js';
import { andThen, applyEffects, landNext, unmoved, type Acted, type Effect, type Fault } from '../tank/effects.js';
import { consistentHour } from '../base/kinetics.js';
import type { LogEntry } from '../tank/logging.js';
import { closeLog } from '../tank/tank-log.js';
import { getHourOfDay } from '../base/clock.js';
import { temperatureDrift } from '../water/temperature-drift.js';
import { evaporation } from '../water/evaporation.js';
import * as microbes from '../microbes/index.js';
import type { MicrobeLevels, MicrobesProcessingResult, MicrobesResponse, OpenMicrobes } from '../microbes/index.js';
import { awaitsAir, gasHours, hourEnd, netSource, surfaceExchange } from '../water/gas-exchange.js';
import type { Gas } from '../base/gases.js';
import { atoUpdate } from '../equipment/ato.js';
import { endOutages } from '../equipment/power.js';
import { processEquipment } from '../equipment/hour.js';
import * as flora from '../flora/index.js';
import type { FloraProcessingResult, FloraResponse, OpenFlora } from '../flora/index.js';
import * as livestock from '../livestock/index.js';
import type { LivestockProcessingResult, LivestockResponse, OpenLivestock } from '../livestock/index.js';
import { processBodies, type BodiesProcessingResult } from '../livestock/bodies.js';
import { checkAlerts } from '../alerts/index.js';

/** `effects` applied to the tank and what landed of them written in its books: the one place the hour does either. */
const book = (tank: Booked, effects: readonly Effect[]): Booked => ({ ...tank, ...landNext(tank, (state) => applyEffects(state, effects)) });

/** `effects` booked, but for what the air is to answer, which is held. */
function land(tank: Booked, effects: readonly Effect[]): Booked {
  const landed = book(tank, effects.filter((effect) => !awaitsAir(effect)));
  return { ...landed, held: [...tank.held, ...effects.filter(awaitsAir)] };
}

/** The tank once a step has moved its own `state` on and told its `logs`. */
const tell = (tank: Booked, { state, logs }: Pick<Acted, 'state' | 'logs'>): Booked => ({ ...tank, state, logs: [...tank.logs, ...logs] });

/** The same, with the `effects` it left landed. */
const moveOn = (tank: Booked, closed: Pick<Acted, 'state' | 'logs'> & { effects: readonly Effect[] }): Booked =>
  land(tell(tank, closed), closed.effects);

/** What the hour held booked, with the air's answer to it. */
const release = (tank: Booked, answer: readonly Effect[]): Booked => book({ ...tank, held: [] }, [...tank.held, ...answer]);

/** The groups that share the hour. */
const groups = { flora, livestock, microbes } satisfies {
  flora: System<OpenFlora, FloraResponse, FloraProcessingResult>;
  livestock: System<OpenLivestock, LivestockResponse, LivestockProcessingResult>;
  microbes: System<OpenMicrobes, MicrobesResponse, MicrobesProcessingResult, MicrobeLevels>;
};

/**
 * The hour as the living meet it: the clock advanced and its light put on the
 * tank's record, the room's drift and evaporation applied, the water topped
 * off, the equipment's response to what they left, and the conditions all that
 * makes and the air over it, read here once. Evaporation and the top-off change
 * how much water there is, so the gases they concentrate and dilute land with
 * them, and only what the equipment does to a gas is held.
 *
 * The flora open on this rather than on the state the tick was handed, and the
 * livestock and the microbes on it once the flora have fed, so this is also the
 * state anything measuring what a tick did to them has to start from. It is a
 * pure function of `state`, so a measurement can rebuild it from the same input
 * and get the hour the tick actually ran.
 */
export function openHour(state: SimulationState): Opened {
  const advanced = { ...state, tick: state.tick + 1 };
  const lamp = lampLight(advanced);
  const clocked = produce(advanced, (draft) => void (draft.lightByHour[getHourOfDay(draft)] = lamp.par));
  const afterRoom = book({ ...unmoved(clocked), held: [] }, [...temperatureDrift(clocked), ...evaporation(clocked)]);
  const afterTopOff = book(afterRoom, atoUpdate(afterRoom.state));
  const tank = land(afterTopOff, processEquipment(afterTopOff.state));
  const conditions = conditionsUnder(lamp, tank.state);
  return { tank, conditions, air: gasHours(tank.state, conditions) };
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
  ready: { flora: OpenFlora; livestock: OpenLivestock; microbes: OpenMicrobes };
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
function balanceHour(opened: Opened): Balance {
  const ofFlora = groups.flora.open(opened);
  const afterUptake = land(opened.tank, ofFlora.uptake);
  const fedFrom = { ...opened, tank: afterUptake };
  const ready = {
    flora: ofFlora,
    livestock: groups.livestock.open(fedFrom),
    microbes: groups.microbes.open(fedFrom),
  };

  const respond = (oxygen: number): Response => {
    const grown = groups.flora.respond(ready.flora, { oxygen });
    const lived = groups.livestock.respond(ready.livestock, { oxygen });
    const afterBreath = land(afterUptake, [...grown.effects, ...lived.effects]);
    return {
      oxygen,
      flora: grown,
      livestock: lived,
      afterBreath,
      microbes: groups.microbes.respond(ready.microbes, { oxygen, afterBreath: afterBreath.state }),
    };
  };
  const oxygenLeft = ({ afterBreath, microbes: { effects } }: Response): number =>
    hourEnd(opened.air.oxygen, netSource([...afterBreath.held, ...effects]).oxygen);

  return { ...consistentHour(opened.tank.state.resources.oxygen, respond, oxygenLeft), ready, afterUptake };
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
  /** Every move of a stock that landed, in the order it did, each with its cause. */
  transfers: readonly Effect[];
  /** What the hour asked of a stock past its bound, which did not land. The tank runs on. */
  faults: readonly Fault[];
  /** Every line the hour added to the log, oldest first, however little of it `end` keeps. A fault that came the hour before too adds none. */
  logs: readonly LogEntry[];
  /** The tank the hour leaves: each device its outage ends for running again in the next, its alerts checked, and its log cut to its limit. */
  end: SimulationState;
}

/** The tank an hour left with its alerts checked: each crossing latched and told. */
function raiseAlerts(state: SimulationState): Acted {
  const { alertState, logs } = checkAlerts(state);
  return { ...unmoved(produce(state, (draft) => void (draft.alertState = alertState))), logs };
}

/**
 * The balanced hour landed: the microbes' work, then each group closed in turn,
 * the living leaving their waste and their dead for the next hour's rot, then
 * the gases with the air's exchange over them, then the eggs and broods; and
 * once all of it stands, the outages that are up, the alerts, and the log.
 */
function closeHour(
  { conditions, air }: Opened,
  { ready, afterBreath, ...response }: Balance
): Pick<Hour, 'flora' | 'livestock' | 'source' | 'bodies' | 'transfers' | 'faults' | 'logs' | 'end'> {
  const afterWork = land(afterBreath, response.microbes.effects);
  const afterMicrobes = moveOn(afterWork, groups.microbes.close(afterWork.state, ready.microbes, response.microbes));
  const grown = groups.flora.close(afterMicrobes.state, ready.flora, response.flora);
  const afterFlora = moveOn(afterMicrobes, grown);
  const lived = groups.livestock.close(afterFlora.state, ready.livestock, response.livestock);
  const afterLivestock = moveOn(afterFlora, lived);
  const source = netSource(afterLivestock.held);
  const afterAir = release(afterLivestock, surfaceExchange(afterLivestock.state.resources, air, source));
  const bodies = processBodies(afterAir.state, conditions);
  const afterBodies = book(tell(afterAir, bodies), bodies.effects);
  const { state: end, transfers, faults, logs } = closeLog(andThen(andThen(afterBodies, endOutages), raiseAlerts));
  return { flora: grown, livestock: lived, source, bodies, transfers, faults, logs, end };
}

/** One hour: opened, balanced and closed. */
export function runHour(state: SimulationState): Hour {
  const opened = openHour(state);
  const balance = balanceHour(opened);
  return {
    opened: opened.tank.state,
    conditions: opened.conditions,
    afterUptake: balance.afterUptake.state,
    oxygen: balance.oxygen,
    afterBreath: balance.afterBreath.state,
    ...closeHour(opened, balance),
  };
}

/**
 * Advances the simulation by one tick (1 hour). Returns a new state object
 * (immutable).
 *
 * @param state - Current simulation state
 */
export function tick(state: SimulationState): SimulationState {
  return runHour(state).end;
}
