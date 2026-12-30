import { useState, useCallback, useRef, useEffect } from 'react';
import { produce } from 'immer';
import {
  createSimulation,
  applyAction,
  settlePassiveResources,
  calculateHardscapeSlots,
  liftHardscape,
  placeHardscape,
  rescape,
  swapFilter,
  getHardscapeName,
  formatSchedule,
  type SimulationState,
  type Action,
  type LidType,
  type FilterType,
  type PowerheadFlowRate,
  type SubstrateType,
  type HardscapeType,
  type DailySchedule,
  createHardscapeItem,
  type SimulationConfig,
} from '../../simulation/index.js';
import { runForward, type Run } from '../../keeper/index.js';
import { presetOf, type PresetId } from '../../presets/authoring.js';
import { celsius, createLog, measured } from '../../simulation/core/logging.js';
import type { OpticsConfig } from '../../simulation/config/index.js';
import { TICKS_PER_DAY } from '../utils/clock.js';
import { useConfig } from './useConfig.js';
import { openTank, type Opening } from './useOpening.js';
import { usePersistence, type PersistedSimulation } from '../persistence/index.js';
import { type SpeedPreset, SPEED_TICKS_PER_SECOND, STEP_TICKS } from '../run/speed.js';
import {
  type RunSnapshot,
  type RunAggregates,
  snapshotFromState,
  appendRunSnapshot,
  emptyAggregates,
  accrueLogs,
  accrueTicks,
} from '../run/index.js';

export type { SpeedPreset };

let hardscapeSeq = 0;

/**
 * Hardscape is chosen in the UI, so its ids are minted here rather than off
 * the tank's draw stream. Deliberately not `crypto.randomUUID` — that is
 * secure-context only, so it is undefined over plain HTTP on a LAN hostname
 * and throws on the preview build.
 */
function generateHardscapeId(): string {
  return `hardscape_${Date.now().toString(36)}_${(hardscapeSeq++).toString(36)}`;
}

/** The recipe's writes, then the passive readings settled off them. */
function produceSettled(
  state: SimulationState,
  optics: OpticsConfig,
  recipe: (draft: SimulationState) => void
): SimulationState {
  const next = produce(state, recipe);
  return next === state ? state : settlePassiveResources(next, optics);
}

interface UseSimulationReturn {
  state: SimulationState;
  /** Bumped whenever the tank itself is replaced, never on a tick. */
  tankId: number;
  /** The tank stands exactly as its preset opened it. */
  untouched: boolean;
  /** The clock is running: autoplay, or a run forward under the keeper. */
  isPlaying: boolean;
  speed: SpeedPreset;
  currentPreset: PresetId;
  /** Per-tick vitals snapshots for this run (ring buffer, session-scoped). */
  history: RunSnapshot[];
  /** Rolling run tallies (deaths, births, alerts, water changed…). */
  aggregates: RunAggregates;
  /** Advance one simulated day, whatever the autoplay speed. */
  step: () => void;
  /** Carry the tank so many days forward under its preset's keeper, a day at a time. Pausing stops it on the day it has reached. */
  forward: (days: number) => void;
  togglePlayPause: () => void;
  changeSpeed: (speed: SpeedPreset) => void;
  loadPreset: (presetId: PresetId) => Promise<void>;
  updateHeaterEnabled: (enabled: boolean) => void;
  updateHeaterTargetTemperature: (temp: number) => void;
  updateHeaterWattage: (wattage: number) => void;
  updateRoomTemperature: (temp: number) => void;
  updateTapWaterTemperature: (temp: number) => void;
  updateTapKh: (dkh: number) => void;
  updateTapGh: (dgh: number) => void;
  updateLidType: (type: LidType) => void;
  updateAtoEnabled: (enabled: boolean) => void;
  updateFilterEnabled: (enabled: boolean) => void;
  updateFilterType: (type: FilterType) => void;
  updateAirPumpEnabled: (enabled: boolean) => void;
  updatePowerheadEnabled: (enabled: boolean) => void;
  updatePowerheadFlowRate: (flowRateGPH: PowerheadFlowRate) => void;
  updateSubstrateType: (type: SubstrateType) => void;
  addHardscapeItem: (type: HardscapeType) => void;
  removeHardscapeItem: (id: string) => void;
  updateLightEnabled: (enabled: boolean) => void;
  updateLightPar: (par: number) => void;
  updateLightSchedule: (schedule: DailySchedule) => void;
  updateCo2GeneratorEnabled: (enabled: boolean) => void;
  updateCo2GeneratorBubbleRate: (bubbleRate: number) => void;
  updateCo2GeneratorSchedule: (schedule: DailySchedule) => void;
  updateAutoDoserEnabled: (enabled: boolean) => void;
  updateAutoDoserAmount: (amountMl: number) => void;
  updateAutoDoserHour: (startHour: number) => void;
  updateAutoFeederEnabled: (enabled: boolean) => void;
  updateAutoFeederAmount: (grams: number) => void;
  updateAutoFeederHour: (startHour: number) => void;
  changeTankCapacity: (capacity: number) => void;
  executeAction: (action: Action) => void;
}

/**
 * Convert SimulationState to persisted simulation (excludes logs).
 */
function stateToPersistedSimulation(
  state: SimulationState,
  currentPreset: PresetId
): PersistedSimulation {
  return {
    tick: state.tick,
    tank: state.tank,
    resources: state.resources,
    environment: state.environment,
    equipment: state.equipment,
    plants: state.plants,
    fish: state.fish,
    colonies: state.colonies,
    clutches: state.clutches,
    algae: state.algae,
    rng: state.rng,
    alertState: state.alertState,
    currentPreset,
  };
}

const TAP_HARDNESS = {
  tapKh: { label: 'KH', unit: 'dKH' },
  tapGh: { label: 'GH', unit: 'dGH' },
} as const;

function retuneTap(
  key: keyof typeof TAP_HARDNESS,
  value: number
): (current: SimulationState) => SimulationState {
  const { label, unit } = TAP_HARDNESS[key];
  return (current) =>
    produce(current, (draft) => {
      draft.logs.push(
        createLog(
          draft.tick,
          'user',
          'info',
          `Tap water ${label}: ${draft.environment[key].toFixed(1)} → ${value.toFixed(1)} ${unit}`
        )
      );
      draft.environment[key] = value;
    });
}

/** What builds this tank again as a new one, at `capacity` litres, with its fittings carried across. */
function rebuildConfig(state: SimulationState, capacity: number): SimulationConfig {
  const { environment, equipment } = state;
  return {
    tankCapacity: capacity,
    roomTemperature: environment.roomTemperature,
    roomCo2: environment.roomCo2,
    roomHumidity: environment.roomHumidity,
    tapWaterTemperature: environment.tapWaterTemperature,
    tapKh: environment.tapKh,
    tapGh: environment.tapGh,
    heater: {
      enabled: equipment.heater.enabled,
      targetTemperature: equipment.heater.targetTemperature,
      wattage: equipment.heater.wattage,
    },
    lid: { type: equipment.lid.type },
    ato: { enabled: equipment.ato.enabled },
    filter: { enabled: equipment.filter.enabled, type: equipment.filter.type },
    powerhead: {
      enabled: equipment.powerhead.enabled,
      flowRateGPH: equipment.powerhead.flowRateGPH,
    },
    substrate: { type: equipment.substrate.type },
    hardscape: { items: equipment.hardscape.items.slice(0, calculateHardscapeSlots(capacity)) },
    light: {
      enabled: equipment.light.enabled,
      par: equipment.light.par,
      schedule: equipment.light.schedule,
    },
    co2Generator: {
      enabled: equipment.co2Generator.enabled,
      bubbleRate: equipment.co2Generator.bubbleRate,
      schedule: equipment.co2Generator.schedule,
    },
    airPump: { enabled: equipment.airPump.enabled },
    autoDoser: {
      enabled: equipment.autoDoser.enabled,
      doseAmountMl: equipment.autoDoser.doseAmountMl,
      startHour: equipment.autoDoser.startHour,
    },
    autoFeeder: {
      enabled: equipment.autoFeeder.enabled,
      amount: equipment.autoFeeder.amount,
      startHour: equipment.autoFeeder.startHour,
    },
  };
}

/** The run's tank, with what the keeper was refused set into its log where it happened. */
function withRefusals(start: SimulationState, { state, refusals }: Run): SimulationState {
  if (refusals.length === 0) return state;
  const refused = refusals.map(({ tick, message }) => createLog(tick, 'user', 'info', `Keeper could not: ${message}`));
  const added = [...state.logs.slice(start.logs.length), ...refused].sort((a, b) => a.tick - b.tick);
  return { ...state, logs: [...start.logs, ...added] };
}

export function useSimulation(opening: Opening): UseSimulationReturn {
  const { config } = useConfig();
  const { initialUI, onSimulationChange, onUIChange } = usePersistence();

  const [currentPreset, setCurrentPreset] = useState<PresetId>(opening.preset);
  const [state, setState] = useState<SimulationState>(() => settlePassiveResources(opening.state, config.optics));
  const [opened, setOpened] = useState<SimulationState | null>(opening.resumed ? null : state);

  const [tankId, setTankId] = useState(0);
  const replaceTank = useCallback(() => setTankId((id) => id + 1), []);

  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<SpeedPreset>(initialUI.speed);
  const intervalRef = useRef<number | null>(null);
  // Store config/speed refs so the single interval always reads the latest.
  const configRef = useRef(config);
  configRef.current = config;
  const speedRef = useRef(speed);
  speedRef.current = speed;

  // Run history + aggregates (session-scoped, reset with the run).
  const [history, setHistory] = useState<RunSnapshot[]>([]);
  const [aggregates, setAggregates] = useState<RunAggregates>(emptyAggregates);
  const stateRef = useRef(state);
  // Baseline for deriving per-commit deltas; null re-seeds the recorder.
  const recorderRef = useRef<{ tick: number; logCount: number } | null>(null);
  // Snapshots captured per tick during an advance, drained on the next commit.
  const pendingSnapshotsRef = useRef<RunSnapshot[]>([]);
  // Highest tick already snapshotted — makes queueing idempotent under the
  // StrictMode double-invocation of setState updaters.
  const recordedThroughRef = useRef(-1);

  const queueSnapshot = useCallback((next: SimulationState) => {
    if (next.tick <= recordedThroughRef.current) return;
    recordedThroughRef.current = next.tick;
    pendingSnapshotsRef.current.push(snapshotFromState(next));
  }, []);

  // Advance the sim by `count` ticks, queuing a snapshot for each one.
  const advanceTicks = useCallback(
    (current: SimulationState, count: number): SimulationState =>
      runForward(current, {
        keeper: { schedule: [] },
        config: configRef.current,
        untilTick: current.tick + count,
        observe: queueSnapshot,
      }).state,
    [queueSnapshot]
  );

  /** Start a new run: history and tallies rebaseline on the next commit. */
  const resetRun = useCallback(() => {
    recorderRef.current = null;
    recordedThroughRef.current = -1;
    pendingSnapshotsRef.current = [];
    setHistory([]);
    setAggregates(emptyAggregates());
  }, []);

  // Retuned optics move the light a paused tank shows and persists; the settle
  // is inert when nothing moved. A new tank is not an optics change, so each one
  // minted here is settled as it opens.
  useEffect(() => {
    setState((current) => settlePassiveResources(current, config.optics));
  }, [config.optics]);

  useEffect(() => {
    onUIChange({ speed });
  }, [speed, onUIChange]);

  // Notify persistence when state or preset changes
  useEffect(() => {
    onSimulationChange(stateToPersistedSimulation(state, currentPreset));
  }, [state, currentPreset, onSimulationChange]);

  // Record run history + aggregates from each committed state transition.
  // History drains the per-tick queue (so a multi-tick Step keeps every hour);
  // aggregates fold all new logs, catching action-emitted events too.
  useEffect(() => {
    stateRef.current = state;
    const prev = recorderRef.current;
    if (prev === null) {
      recorderRef.current = { tick: state.tick, logCount: state.logs.length };
      recordedThroughRef.current = state.tick;
      pendingSnapshotsRef.current = [];
      setHistory([snapshotFromState(state)]);
      return;
    }
    const queued = pendingSnapshotsRef.current;
    if (queued.length > 0) {
      pendingSnapshotsRef.current = [];
      setHistory((h) => queued.reduce(appendRunSnapshot, h));
    } else if (state.tick === recordedThroughRef.current) {
      // A paused action mutated state without advancing the tick, so nothing was
      // queued. Refresh this tick's snapshot in place so Review reflects the
      // post-action world. Idempotent — re-running replaces with an equal value.
      setHistory((h) => (h.length > 0 ? [...h.slice(0, -1), snapshotFromState(state)] : h));
    }

    if (state.tick === prev.tick && state.logs.length === prev.logCount) return;

    const newLogs = state.logs.slice(prev.logCount);
    setAggregates((a) => accrueLogs(accrueTicks(a, state.tick - prev.tick), newLogs));
    recorderRef.current = { tick: state.tick, logCount: state.logs.length };
  }, [state]);

  const startAutoPlay = useCallback(() => {
    if (intervalRef.current) return;

    const intervalMs = 1000 / SPEED_TICKS_PER_SECOND[speedRef.current];
    intervalRef.current = window.setInterval(() => {
      setState((current) => advanceTicks(current, 1));
    }, intervalMs);
  }, [advanceTicks]);

  const stopAutoPlay = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  /** The tick a run forward is under way to, a day a commit, so the charts follow it and any press stops it. */
  const [forwardUntil, setForwardUntil] = useState<number | null>(null);

  /** Stops whichever is moving the clock. */
  const stopClock = useCallback(() => {
    stopAutoPlay();
    setIsPlaying(false);
    setForwardUntil(null);
  }, [stopAutoPlay]);

  const togglePlayPause = useCallback(() => {
    if (isPlaying || forwardUntil !== null) {
      stopClock();
    } else {
      startAutoPlay();
      setIsPlaying(true);
    }
  }, [isPlaying, forwardUntil, startAutoPlay, stopClock]);

  // Stepping is manual advance, so it takes the clock: autoplay left running
  // would carry you straight past the day you asked to look at.
  const step = useCallback(() => {
    stopClock();
    setState((current) => advanceTicks(current, STEP_TICKS));
  }, [stopClock, advanceTicks]);

  const forward = useCallback(
    (days: number) => {
      stopClock();
      setForwardUntil(stateRef.current.tick + days * TICKS_PER_DAY);
    },
    [stopClock]
  );

  useEffect(() => {
    if (forwardUntil === null) return;
    if (state.tick >= forwardUntil) {
      setForwardUntil(null);
      return;
    }
    const day = window.setTimeout(() => {
      const run = runForward(state, {
        keeper: presetOf(currentPreset).keeper,
        config: configRef.current,
        untilTick: Math.min(state.tick + TICKS_PER_DAY, forwardUntil),
        observe: queueSnapshot,
      });
      setState(withRefusals(state, run));
    });
    return (): void => window.clearTimeout(day);
  }, [forwardUntil, state, currentPreset, queueSnapshot]);

  const changeSpeed = useCallback(
    (newSpeed: SpeedPreset) => {
      setSpeed(newSpeed);
      speedRef.current = newSpeed;
      if (isPlaying) {
        stopAutoPlay();
        startAutoPlay();
      }
    },
    [isPlaying, stopAutoPlay, startAutoPlay]
  );

  const loadPreset = useCallback(
    async (presetId: PresetId) => {
      stopClock();
      const { name } = presetOf(presetId);
      const grown = await openTank(presetId).catch(() => null);
      if (grown === null) {
        setState((current) => ({
          ...current,
          logs: [
            ...current.logs,
            createLog(current.tick, 'simulation', 'warning', `Could not open ${name}. Reload the page and try again.`),
          ],
        }));
        return;
      }
      const tank = produceSettled(grown, configRef.current.optics, (draft) => {
        draft.logs.push(createLog(draft.tick, 'user', 'info', `Opened preset: ${name}`));
      });

      stopClock();
      setCurrentPreset(presetId);
      resetRun();
      replaceTank();
      setOpened(tank);
      setState(tank);
    },
    [stopClock, resetRun, replaceTank]
  );

  const updateHeaterEnabled = useCallback((enabled: boolean) => {
    setState((current) =>
      produce(current, (draft) => {
        const message = enabled
          ? measured`Heater enabled (target: ${celsius(draft.equipment.heater.targetTemperature)}, ${draft.equipment.heater.wattage}W)`
          : 'Heater disabled';
        const log = createLog(draft.tick, 'user', 'info', message);
        draft.equipment.heater.enabled = enabled;
        draft.logs.push(log);
      })
    );
  }, []);

  const updateHeaterTargetTemperature = useCallback((temp: number) => {
    setState((current) =>
      produce(current, (draft) => {
        const oldTemp = draft.equipment.heater.targetTemperature;
        const log = createLog(
          draft.tick,
          'user',
          'info',
          measured`Heater target: ${celsius(oldTemp)} → ${celsius(temp)}`
        );
        draft.equipment.heater.targetTemperature = temp;
        draft.logs.push(log);
      })
    );
  }, []);

  const updateHeaterWattage = useCallback((wattage: number) => {
    setState((current) =>
      produce(current, (draft) => {
        const oldWattage = draft.equipment.heater.wattage;
        const log = createLog(
          draft.tick,
          'user',
          'info',
          `Heater wattage: ${oldWattage}W → ${wattage}W`
        );
        draft.equipment.heater.wattage = wattage;
        draft.logs.push(log);
      })
    );
  }, []);

  const updateRoomTemperature = useCallback((temp: number) => {
    setState((current) =>
      produce(current, (draft) => {
        const oldTemp = draft.environment.roomTemperature;
        const log = createLog(
          draft.tick,
          'user',
          'info',
          measured`Room temperature: ${celsius(oldTemp)} → ${celsius(temp)}`
        );
        draft.environment.roomTemperature = temp;
        draft.logs.push(log);
      })
    );
  }, []);

  const updateTapWaterTemperature = useCallback((temp: number) => {
    setState((current) =>
      produce(current, (draft) => {
        const oldTemp = draft.environment.tapWaterTemperature;
        const log = createLog(
          draft.tick,
          'user',
          'info',
          measured`Tap water temperature: ${celsius(oldTemp)} → ${celsius(temp)}`
        );
        draft.environment.tapWaterTemperature = temp;
        draft.logs.push(log);
      })
    );
  }, []);

  const updateTapKh = useCallback((dkh: number) => setState(retuneTap('tapKh', dkh)), []);

  const updateTapGh = useCallback((dgh: number) => setState(retuneTap('tapGh', dgh)), []);

  const updateLidType = useCallback((type: LidType) => {
    setState((current) =>
      produce(current, (draft) => {
        const oldType = draft.equipment.lid.type;
        const log = createLog(
          draft.tick,
          'equipment',
          'info',
          `Lid changed to ${type}`
        );
        draft.equipment.lid.type = type;
        // Only log if type actually changed
        if (oldType !== type) {
          draft.logs.push(log);
        }
      })
    );
  }, []);

  const updateAtoEnabled = useCallback((enabled: boolean) => {
    setState((current) =>
      produce(current, (draft) => {
        const message = enabled
          ? 'Auto Top-Off enabled'
          : 'Auto Top-Off disabled';
        const log = createLog(draft.tick, 'user', 'info', message);
        draft.equipment.ato.enabled = enabled;
        draft.logs.push(log);
      })
    );
  }, []);

  const updateFilterEnabled = useCallback((enabled: boolean) => {
    setState((current) =>
      produceSettled(current, configRef.current.optics, (draft) => {
        const message = enabled ? 'Filter enabled' : 'Filter disabled';
        const log = createLog(draft.tick, 'equipment', 'info', message);
        draft.equipment.filter.enabled = enabled;
        draft.logs.push(log);
      })
    );
  }, []);

  const updateFilterType = useCallback((type: FilterType) => {
    setState((current) => {
      const swapped = swapFilter(current, type);
      if (swapped === current) return current;
      return produce(swapped, (draft) => {
        draft.logs.push(createLog(draft.tick, 'equipment', 'info', `Filter changed to ${type}`));
      });
    });
  }, []);

  const updateAirPumpEnabled = useCallback((enabled: boolean) => {
    setState((current) =>
      produceSettled(current, configRef.current.optics, (draft) => {
        const message = enabled ? 'Air pump enabled' : 'Air pump disabled';
        const log = createLog(draft.tick, 'equipment', 'info', message);
        draft.equipment.airPump.enabled = enabled;
        draft.logs.push(log);
      })
    );
  }, []);

  const updatePowerheadEnabled = useCallback((enabled: boolean) => {
    setState((current) =>
      produceSettled(current, configRef.current.optics, (draft) => {
        const message = enabled ? 'Powerhead enabled' : 'Powerhead disabled';
        const log = createLog(draft.tick, 'equipment', 'info', message);
        draft.equipment.powerhead.enabled = enabled;
        draft.logs.push(log);
      })
    );
  }, []);

  const updatePowerheadFlowRate = useCallback((flowRateGPH: PowerheadFlowRate) => {
    setState((current) =>
      produceSettled(current, configRef.current.optics, (draft) => {
        const oldRate = draft.equipment.powerhead.flowRateGPH;
        if (oldRate !== flowRateGPH) {
          const log = createLog(
            draft.tick,
            'equipment',
            'info',
            `Powerhead flow rate set to ${flowRateGPH} GPH`
          );
          draft.equipment.powerhead.flowRateGPH = flowRateGPH;
          draft.logs.push(log);
        }
      })
    );
  }, []);

  const updateSubstrateType = useCallback((type: SubstrateType) => {
    setState((current) => {
      const scaped = rescape(current, type);
      if (scaped === current) return current;
      return produce(scaped, (draft) => {
        draft.logs.push(createLog(draft.tick, 'equipment', 'info', `Substrate changed to ${type}`));
      });
    });
  }, []);

  const addHardscapeItem = useCallback((type: HardscapeType) => {
    setState((current) => {
      const placed = placeHardscape(current, createHardscapeItem(generateHardscapeId(), type));
      if (placed === current) return current;
      return produce(placed, (draft) => {
        draft.logs.push(createLog(draft.tick, 'user', 'info', `Added ${getHardscapeName(type)} hardscape`));
      });
    });
  }, []);

  const removeHardscapeItem = useCallback((id: string) => {
    setState((current) => {
      const item = current.equipment.hardscape.items.find((i) => i.id === id);
      if (!item) return current;
      return produce(liftHardscape(current, id), (draft) => {
        draft.logs.push(
          createLog(draft.tick, 'user', 'info', `Removed ${getHardscapeName(item.type)} hardscape`)
        );
      });
    });
  }, []);

  const updateLightEnabled = useCallback((enabled: boolean) => {
    setState((current) =>
      produceSettled(current, configRef.current.optics, (draft) => {
        const message = enabled
          ? `Light enabled (${draft.equipment.light.par} PAR)`
          : 'Light disabled';
        const log = createLog(draft.tick, 'user', 'info', message);
        draft.equipment.light.enabled = enabled;
        draft.logs.push(log);
      })
    );
  }, []);

  const updateLightPar = useCallback((par: number) => {
    setState((current) =>
      produceSettled(current, configRef.current.optics, (draft) => {
        const oldPar = draft.equipment.light.par;
        if (oldPar !== par) {
          const log = createLog(
            draft.tick,
            'user',
            'info',
            `Light output: ${oldPar} PAR → ${par} PAR`
          );
          draft.equipment.light.par = par;
          draft.logs.push(log);
        }
      })
    );
  }, []);

  const updateLightSchedule = useCallback((schedule: DailySchedule) => {
    setState((current) =>
      produceSettled(current, configRef.current.optics, (draft) => {
        const oldSchedule = draft.equipment.light.schedule;
        if (oldSchedule.startHour !== schedule.startHour || oldSchedule.duration !== schedule.duration) {
          const log = createLog(
            draft.tick,
            'user',
            'info',
            `Light schedule: ${formatSchedule(schedule)}`
          );
          draft.equipment.light.schedule = schedule;
          draft.logs.push(log);
        }
      })
    );
  }, []);

  const updateCo2GeneratorEnabled = useCallback((enabled: boolean) => {
    setState((current) =>
      produce(current, (draft) => {
        const message = enabled
          ? `CO2 generator enabled (${draft.equipment.co2Generator.bubbleRate} bps)`
          : 'CO2 generator disabled';
        const log = createLog(draft.tick, 'user', 'info', message);
        draft.equipment.co2Generator.enabled = enabled;
        draft.logs.push(log);
      })
    );
  }, []);

  const updateCo2GeneratorBubbleRate = useCallback((bubbleRate: number) => {
    setState((current) =>
      produce(current, (draft) => {
        const oldRate = draft.equipment.co2Generator.bubbleRate;
        if (oldRate !== bubbleRate) {
          const log = createLog(
            draft.tick,
            'user',
            'info',
            `CO2 bubble rate: ${oldRate} bps → ${bubbleRate} bps`
          );
          draft.equipment.co2Generator.bubbleRate = bubbleRate;
          draft.logs.push(log);
        }
      })
    );
  }, []);

  const updateCo2GeneratorSchedule = useCallback((schedule: DailySchedule) => {
    setState((current) =>
      produce(current, (draft) => {
        const oldSchedule = draft.equipment.co2Generator.schedule;
        if (oldSchedule.startHour !== schedule.startHour || oldSchedule.duration !== schedule.duration) {
          const log = createLog(
            draft.tick,
            'user',
            'info',
            `CO2 schedule: ${formatSchedule(schedule)}`
          );
          draft.equipment.co2Generator.schedule = schedule;
          draft.logs.push(log);
        }
      })
    );
  }, []);

  const updateAutoDoserEnabled = useCallback((enabled: boolean) => {
    setState((current) =>
      produce(current, (draft) => {
        const message = enabled
          ? `Auto doser enabled (${draft.equipment.autoDoser.doseAmountMl}ml at ${draft.equipment.autoDoser.startHour}:00)`
          : 'Auto doser disabled';
        const log = createLog(draft.tick, 'user', 'info', message);
        draft.equipment.autoDoser.enabled = enabled;
        draft.logs.push(log);
      })
    );
  }, []);

  const updateAutoDoserAmount = useCallback((amountMl: number) => {
    setState((current) =>
      produce(current, (draft) => {
        const oldAmount = draft.equipment.autoDoser.doseAmountMl;
        if (oldAmount !== amountMl) {
          const log = createLog(
            draft.tick,
            'user',
            'info',
            `Auto doser amount: ${oldAmount}ml → ${amountMl}ml`
          );
          draft.equipment.autoDoser.doseAmountMl = amountMl;
          draft.logs.push(log);
        }
      })
    );
  }, []);

  const updateAutoDoserHour = useCallback((startHour: number) => {
    setState((current) =>
      produce(current, (draft) => {
        const doser = draft.equipment.autoDoser;
        if (doser.startHour === startHour) return;
        draft.logs.push(
          createLog(draft.tick, 'user', 'info', `Auto doser time: ${doser.startHour}:00 → ${startHour}:00`)
        );
        doser.startHour = startHour;
      })
    );
  }, []);

  const updateAutoFeederEnabled = useCallback((enabled: boolean) => {
    setState((current) =>
      produce(current, (draft) => {
        const feeder = draft.equipment.autoFeeder;
        const message = enabled
          ? `Auto feeder enabled (${feeder.amount}g at ${feeder.startHour}:00)`
          : 'Auto feeder disabled';
        feeder.enabled = enabled;
        draft.logs.push(createLog(draft.tick, 'user', 'info', message));
      })
    );
  }, []);

  const updateAutoFeederAmount = useCallback((grams: number) => {
    setState((current) =>
      produce(current, (draft) => {
        const feeder = draft.equipment.autoFeeder;
        if (feeder.amount === grams) return;
        draft.logs.push(createLog(draft.tick, 'user', 'info', `Auto feeder ration: ${feeder.amount}g → ${grams}g`));
        feeder.amount = grams;
      })
    );
  }, []);

  const updateAutoFeederHour = useCallback((startHour: number) => {
    setState((current) =>
      produce(current, (draft) => {
        const feeder = draft.equipment.autoFeeder;
        if (feeder.startHour === startHour) return;
        draft.logs.push(
          createLog(draft.tick, 'user', 'info', `Auto feeder time: ${feeder.startHour}:00 → ${startHour}:00`)
        );
        feeder.startHour = startHour;
      })
    );
  }, []);

  const changeTankCapacity = useCallback(
    (capacity: number) => {
      stopClock();
      resetRun();
      replaceTank();
      setCurrentPreset('bare');

      setState((current) =>
        settlePassiveResources(
          createSimulation(rebuildConfig(current, capacity)),
          configRef.current.optics
        )
      );
    },
    [stopClock, resetRun, replaceTank]
  );

  /**
   * Execute a user action immediately (works even when paused).
   */
  const executeAction = useCallback((action: Action) => {
    setState((currentState) => {
      const result = applyAction(currentState, action, configRef.current);
      return result.state;
    });
  }, []);

  return {
    state,
    tankId,
    untouched: state === opened,
    isPlaying: isPlaying || forwardUntil !== null,
    speed,
    currentPreset,
    history,
    aggregates,
    step,
    forward,
    togglePlayPause,
    changeSpeed,
    loadPreset,
    updateHeaterEnabled,
    updateHeaterTargetTemperature,
    updateHeaterWattage,
    updateRoomTemperature,
    updateTapWaterTemperature,
    updateTapKh,
    updateTapGh,
    updateLidType,
    updateAtoEnabled,
    updateFilterEnabled,
    updateFilterType,
    updateAirPumpEnabled,
    updatePowerheadEnabled,
    updatePowerheadFlowRate,
    updateSubstrateType,
    addHardscapeItem,
    removeHardscapeItem,
    updateLightEnabled,
    updateLightPar,
    updateLightSchedule,
    updateCo2GeneratorEnabled,
    updateCo2GeneratorBubbleRate,
    updateCo2GeneratorSchedule,
    updateAutoDoserEnabled,
    updateAutoDoserAmount,
    updateAutoDoserHour,
    updateAutoFeederEnabled,
    updateAutoFeederAmount,
    updateAutoFeederHour,
    changeTankCapacity,
    executeAction,
  };
}
