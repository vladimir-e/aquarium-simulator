import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React, { useState } from 'react';
import { renderHook, act, type RenderHookResult } from '@testing-library/react';
import { useSimulation } from './useSimulation';
import { logText } from '../../simulation/core/logging.js';
import { presetOf, type PresetId } from '../../presets/authoring.js';
import { presetTank } from '../test/presetTank';
import { seedSession } from '../test/session';
import { resume } from './useOpening';
import { ConfigProvider, useConfig } from './useConfig';
import { PersistenceProvider, usePersistence } from '../persistence/index.js';
import { createSimulation } from '../../simulation/state.js';
import {
  applyAction,
  calculateParAtDepth,
  calculateTankHeight,
  dailyLightIntegral,
  getDgh,
  getDkh,
  freshSubstrate,
  calculateFloorArea,
  liftHardscape,
  placeHardscape,
  scheduledLightHistory,
  settlePassiveResources,
  tick,
  waterExtinction,
  type SimulationState,
} from '../../simulation/index.js';
import { DEFAULT_CONFIG } from '../../simulation/config/index.js';
import { historyOf, joinHistory, runForward } from '../../keeper/index.js';

function seedSessionWithClutch(presetId: PresetId): void {
  seedSession(presetTank(presetId), presetId, {
    tick: 300,
    clutches: [{ id: 'c1', species: 'neon_tetra', eggs: 25, development: 0.4 }],
  });
}

function seedSessionWithHighAmmonia(): void {
  const base = presetTank('bare');
  seedSession(base, 'bare', { resources: { ...base.resources, ammonia: base.resources.water * 10 } });
}

const wrapper = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <PersistenceProvider>
    <ConfigProvider>{children}</ConfigProvider>
  </PersistenceProvider>
);

const strictWrapper = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <React.StrictMode>
    <PersistenceProvider>
      <ConfigProvider>{children}</ConfigProvider>
    </PersistenceProvider>
  </React.StrictMode>
);

/** The hook on the session left in storage, or on a preset where there is none. */
function useTank(preset: PresetId = 'community'): ReturnType<typeof useSimulation> {
  const { initialSimulation } = usePersistence();
  const [opening] = useState(() =>
    initialSimulation ? resume(initialSimulation) : { preset, state: presetTank(preset), resumed: false }
  );
  return useSimulation(opening);
}

/** A preset's tank with its passive readings settled where the test runs, as the hook settles the one it opens. */
const openedTank = (id: PresetId): SimulationState => settlePassiveResources(presetTank(id), DEFAULT_CONFIG.optics);

const HOURS_OF_A_DAY = Array.from({ length: 24 }, (_, i) => i + 1);

describe('useSimulation', () => {
  beforeEach(() => {
    globalThis.localStorage.clear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('opens on the tank it is handed, untouched until something happens to it', () => {
    const { result } = renderHook(() => useTank('community'), { wrapper });

    expect(result.current.state).toEqual(openedTank('community'));
    expect(result.current.currentPreset).toBe('community');
    expect(result.current.untouched).toBe(true);

    act(() => result.current.updateRoomTemperature(25));
    expect(result.current.untouched).toBe(false);
  });

  it('tick advances simulation state', () => {
    const { result } = renderHook(() => useTank(), { wrapper });

    const initialTick = result.current.state.tick;

    act(() => {
      result.current.step();
    });

    expect(result.current.state.tick).toBe(initialTick + 24);
  });

  it('changing tank size reinitializes simulation', () => {
    const { result } = renderHook(() => useTank(), { wrapper });

    act(() => {
      result.current.step();
      result.current.step();
    });

    act(() => {
      result.current.changeTankCapacity(150);
    });

    expect(result.current.state.tank.capacity).toBe(150);
    expect(result.current.state.resources.water).toBe(150);
    expect(result.current.state.tick).toBe(0);
  });

  it('carries the tap water through a resize', () => {
    const { result } = renderHook(() => useTank(), { wrapper });

    act(() => {
      result.current.updateTapKh(9);
      result.current.updateTapGh(11);
      result.current.updateTapWaterTemperature(14);
    });
    act(() => {
      result.current.changeTankCapacity(150);
    });

    expect(result.current.state.environment.tapKh).toBe(9);
    expect(result.current.state.environment.tapGh).toBe(11);
    expect(result.current.state.environment.tapWaterTemperature).toBe(14);
    expect(getDkh(result.current.state.resources.kh, result.current.state.resources.water)).toBeCloseTo(9, 10);
  });

  it('retunes the tap and leaves the water that is in the tank', () => {
    for (const preset of ['bare', 'community'] as const) {
      const { result, unmount } = renderHook(() => useTank(preset), { wrapper });
      const { resources } = result.current.state;

      act(() => {
        result.current.updateTapKh(9);
        result.current.updateTapGh(12);
      });
      expect(result.current.state.environment).toMatchObject({ tapKh: 9, tapGh: 12 });
      expect(result.current.state.resources).toEqual(resources);

      act(() => result.current.executeAction({ type: 'waterChange', amount: 1 }));
      const { kh, gh, water } = result.current.state.resources;
      expect(getDkh(kh, water)).toBeCloseTo(9, 10);
      expect(getDgh(gh, water)).toBeCloseTo(12, 10);
      unmount();
      globalThis.localStorage.clear();
    }
  });

  it('swapping the substrate lays a fresh bed with a full organic reserve', () => {
    const { result } = renderHook(() => useTank('low-tech-planted'), { wrapper });
    const settled = result.current.state.equipment.substrate.organicReserve;

    act(() => result.current.updateSubstrateType('aqua_soil'));
    expect(result.current.state.equipment.substrate.organicReserve).toBe(settled);

    act(() => {
      result.current.updateSubstrateType('gravel');
      result.current.updateSubstrateType('aqua_soil');
    });
    const { equipment, tank } = result.current.state;
    expect(equipment.substrate).toEqual(freshSubstrate('aqua_soil', tank.capacity));
  });

  it('heater controls update simulation state', () => {
    const { result } = renderHook(() => useTank('community'), { wrapper });

    expect(result.current.state.equipment.heater.enabled).toBe(true);

    act(() => {
      result.current.updateHeaterEnabled(false);
    });
    expect(result.current.state.equipment.heater.enabled).toBe(false);

    act(() => {
      result.current.updateHeaterTargetTemperature(28);
    });
    expect(result.current.state.equipment.heater.targetTemperature).toBe(28);

    act(() => {
      result.current.updateHeaterWattage(200);
    });
    expect(result.current.state.equipment.heater.wattage).toBe(200);
  });

  it('room temperature changes update simulation state', () => {
    const { result } = renderHook(() => useTank(), { wrapper });

    act(() => {
      result.current.updateRoomTemperature(25);
    });

    expect(result.current.state.environment.roomTemperature).toBe(25);
  });

  it('play/pause toggles auto-advance', () => {
    const { result } = renderHook(() => useTank(), { wrapper });

    expect(result.current.isPlaying).toBe(false);

    act(() => {
      result.current.togglePlayPause();
    });

    expect(result.current.isPlaying).toBe(true);

    act(() => {
      result.current.togglePlayPause();
    });

    expect(result.current.isPlaying).toBe(false);
  });

  it('stepping takes the clock, so the day you stepped to is the day you land on', () => {
    const { result } = renderHook(() => useTank(), { wrapper });

    act(() => {
      result.current.togglePlayPause();
    });
    expect(result.current.isPlaying).toBe(true);
    const { tick: from } = result.current.state;

    act(() => {
      result.current.step();
    });

    expect(result.current.isPlaying).toBe(false);
    expect(result.current.state.tick).toBe(from + 24);

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(result.current.state.tick).toBe(from + 24);
  });

  it('saves and reloads mid-stream, so a session break costs the tank nothing', () => {
    const start = createSimulation({ tankCapacity: 40 }, 2026);
    seedSession(start, 'bare');

    const first = renderHook(() => useTank('bare'), { wrapper });
    act(() => {
      first.result.current.executeAction({ type: 'addFish', species: 'guppy' });
      first.result.current.step();
    });
    first.unmount();

    const second = renderHook(() => useTank('bare'), { wrapper });
    act(() => {
      second.result.current.executeAction({ type: 'addFish', species: 'guppy' });
      second.result.current.step();
    });

    let straight = start;
    for (let day = 0; day < 2; day++) {
      straight = applyAction(straight, { type: 'addFish', species: 'guppy' }).state;
      for (let hour = 0; hour < 24; hour++) straight = tick(straight, DEFAULT_CONFIG);
    }

    expect(second.result.current.state.rng).toEqual(straight.rng);
    expect(second.result.current.state.rng.counter).toBeGreaterThan(start.rng.counter);
    expect(second.result.current.state.fish).toEqual(straight.fish);
    expect(second.result.current.state.resources).toEqual(straight.resources);
  });

  it('speed changes update speed state', () => {
    const { result } = renderHook(() => useTank(), { wrapper });

    expect(result.current.speed).toBe('1h');

    act(() => {
      result.current.changeSpeed('1d');
    });

    expect(result.current.speed).toBe('1d');
  });

  it('carries on at the speed a reload found it at', () => {
    const first = renderHook(() => useTank(), { wrapper });
    act(() => {
      first.result.current.changeSpeed('6h');
    });
    first.unmount();

    const second = renderHook(() => useTank(), { wrapper });
    expect(second.result.current.speed).toBe('6h');
  });

  describe('presets', () => {
    it('says so in the log when a preset cannot be fetched, and keeps the tank it has', async () => {
    vi.doMock('../../presets/index.js', () => {
      throw new Error('no such chunk');
    });
    const { result } = renderHook(() => useTank('bare'), { wrapper });
    const before = result.current.state;

    await act(() => result.current.loadPreset('overcrowded'));
    vi.doUnmock('../../presets/index.js');

    const { logs, ...tank } = result.current.state;
    expect({ ...tank, logs: before.logs }).toEqual(before);
    expect(result.current.currentPreset).toBe('bare');
    expect(logs[logs.length - 1]).toMatchObject({ severity: 'warning', message: expect.stringContaining('Could not open Overcrowded') });
  });

  it('opens another preset whole, on a new run, and leaves nothing of the last tank', async () => {
      seedSessionWithClutch('low-tech-planted');
      const { result } = renderHook(() => useTank(), { wrapper });
      expect(result.current.untouched).toBe(false);

      act(() => result.current.executeAction({ type: 'addFish', species: 'neon_tetra' }));
      act(() => result.current.togglePlayPause());
      const { tankId } = result.current;

      await act(() => result.current.loadPreset('overcrowded'));

      const { state } = result.current;
      expect({ ...state, logs: [] }).toEqual(openedTank('overcrowded'));
      expect(state.logs.map(({ message }) => message)).toEqual([`Opened preset: ${presetOf('overcrowded').name}`]);
      expect(result.current).toMatchObject({ currentPreset: 'overcrowded', untouched: true, isPlaying: false });
      expect(result.current.tankId).not.toBe(tankId);
      expect(result.current.history.ticks).toHaveLength(1);
      expect(result.current.history.tallies).toMatchObject({ hours: 0, alerts: 0 });

      act(() => {
        vi.advanceTimersByTime(5000);
      });
      expect(result.current.state.tick).toBe(state.tick);
    });

    it('opens the preset already open again, as it was opened', async () => {
      const { result } = renderHook(() => useTank('community'), { wrapper });
      act(() => {
        result.current.updateHeaterTargetTemperature(30);
        result.current.step();
      });

      await act(() => result.current.loadPreset('community'));
      expect({ ...result.current.state, logs: [] }).toEqual(openedTank('community'));
    });

    it('takes a new tank identity on a resize', () => {
      const { result } = renderHook(() => useTank('bare'), { wrapper });
      const { tankId } = result.current;
      act(() => result.current.changeTankCapacity(120));
      expect(result.current.tankId).not.toBe(tankId);
    });

    it('swapping the bed under a running tank still takes that bed’s biofilm', () => {
      const { result } = renderHook(() => useTank('low-tech-planted'), { wrapper });

      act(() => {
        result.current.step();
      });

      const { resources: before, tick: ran } = result.current.state;
      expect(before.surfaceComammox).toBeGreaterThan(0);
      expect(before.surfaceNob).toBeGreaterThan(0);

      act(() => {
        result.current.updateSubstrateType('gravel');
      });

      const kept = 1 - calculateFloorArea(result.current.state.tank.capacity) / before.surface;
      expect(kept).toBeGreaterThan(0);
      expect(kept).toBeLessThan(1);
      expect(result.current.state.resources).toMatchObject({ bedNitrosomonas: 0, bedComammox: 0, bedNob: 0 });
      expect(result.current.state.resources.surfaceComammox / before.surfaceComammox).toBeCloseTo(kept, 10);
      expect(result.current.state.resources.surfaceNob / before.surfaceNob).toBeCloseTo(kept, 10);
      expect(result.current.state.tick).toBe(ran);
    });

    it('swapping the filter of a settled tank takes the colony on its media with it', () => {
      const { result } = renderHook(() => useTank('community'), { wrapper });
      const { mediaComammox, surfaceComammox } = result.current.state.resources;
      expect(mediaComammox).toBeGreaterThan(0);

      act(() => result.current.updateFilterType('sump'));
      expect(result.current.state.resources).toMatchObject({ mediaNitrosomonas: 0, mediaComammox: 0, mediaNob: 0, surfaceComammox });
    });

    it('switching the filter off stops its flow at once and leaves its colony on the media', () => {
      const { result } = renderHook(() => useTank('community'), { wrapper });
      const { mediaComammox, flow } = result.current.state.resources;

      act(() => result.current.updateFilterEnabled(false));
      expect(result.current.state.resources.flow).toBeLessThan(flow);
      expect(result.current.state.resources.mediaComammox).toBe(mediaComammox);
    });

    it('places and lifts hardscape through the engine', () => {
      const { result } = renderHook(() => useTank('low-tech-planted'), { wrapper });

      act(() => {
        for (let day = 0; day < 12; day++) result.current.step();
      });
      const bare = result.current.state;

      act(() => {
        result.current.addHardscapeItem('driftwood');
      });
      const placed = result.current.state;
      const added = placed.equipment.hardscape.items.find(
        (item) => !bare.equipment.hardscape.items.some((i) => i.id === item.id)
      )!;
      expect(placed.resources).toEqual(placeHardscape(bare, added).resources);
      expect(placed.logs[placed.logs.length - 1]?.message).toContain('Added');

      act(() => {
        result.current.removeHardscapeItem(added.id);
      });
      const lifted = result.current.state;
      expect(lifted.resources).toEqual(liftHardscape(placed, added.id).resources);
      expect(lifted.equipment.substrate).toEqual(liftHardscape(placed, added.id).equipment.substrate);
      expect(lifted.resources.surfaceComammox).toBeLessThan(placed.resources.surfaceComammox);
      expect(lifted.logs[lifted.logs.length - 1]?.message).toContain('Removed');
    });

    it('bare preset has no equipment enabled', () => {
      const { result } = renderHook(() => useTank('bare'), { wrapper });

      expect(result.current.state.equipment.heater.enabled).toBe(false);
      expect(result.current.state.equipment.filter.enabled).toBe(false);
      expect(result.current.state.equipment.light.enabled).toBe(false);
      expect(result.current.state.equipment.ato.enabled).toBe(false);
      expect(result.current.state.equipment.co2Generator.enabled).toBe(false);
    });
  });

  describe('equipment updates', () => {
    it('relights the substrate when the fixture is swapped', () => {
      let lit = presetTank('low-tech-planted');
      for (let i = 0; i < 12; i++) lit = tick(lit, DEFAULT_CONFIG);
      seedSession(lit, 'low-tech-planted');

      const { result } = renderHook(() => useTank('low-tech-planted'), { wrapper });
      const before = result.current.state.resources.light;
      expect(before).toBeGreaterThan(0);

      act(() => {
        result.current.updateLightPar(150);
      });

      expect(result.current.state.resources.light / before).toBeCloseTo(150 / presetOf('low-tech-planted').tank.light!.par!, 6);
    });

    it('lights an hour-zero tank as though it had run the new schedule all along', () => {
      const { result } = renderHook(() => useTank('bare'), { wrapper });
      expect(dailyLightIntegral(result.current.state.resources.lightByHour)).toBe(0);

      act(() => {
        result.current.updateLightEnabled(true);
      });

      const { state } = result.current;
      expect(state.resources.lightByHour).toEqual(scheduledLightHistory(state, DEFAULT_CONFIG.optics));
    });

    it('leaves the day a running tank has lived to the tick', () => {
      let lit = presetTank('low-tech-planted');
      for (let i = 0; i < 12; i++) lit = tick(lit, DEFAULT_CONFIG);
      seedSession(lit, 'low-tech-planted');

      const { result } = renderHook(() => useTank('low-tech-planted'), { wrapper });
      const lived = result.current.state.resources.lightByHour;

      act(() => {
        result.current.updateLightPar(150);
      });

      expect(result.current.state.resources.lightByHour).toEqual(lived);
    });
  });

  describe('optics', () => {
    type Harness = {
      sim: ReturnType<typeof useSimulation>;
      config: ReturnType<typeof useConfig>;
    };

    function litTank(): RenderHookResult<Harness, unknown> {
      let lit = presetTank('low-tech-planted');
      for (let i = 0; i < 12; i++) lit = tick(lit, DEFAULT_CONFIG);
      seedSession(lit, 'low-tech-planted');
      return renderHook(() => ({ sim: useTank('low-tech-planted'), config: useConfig() }), {
        wrapper,
      });
    }

    it('relights the substrate when the water is retuned, without a tick', () => {
      const { result } = litTank();
      const { par } = result.current.sim.state.equipment.light;
      const before = result.current.sim.state.resources.light;
      const tickBefore = result.current.sim.state.tick;
      expect(before).toBeGreaterThan(0);

      const optics = { ...DEFAULT_CONFIG.optics, waterAttenuationPerCm: DEFAULT_CONFIG.optics.waterAttenuationPerCm * 2 };
      act(() => {
        result.current.config.setTunable('optics.waterAttenuationPerCm', optics.waterAttenuationPerCm);
      });

      const { state } = result.current.sim;
      const depth = calculateTankHeight(state.tank.capacity);
      expect(state.resources.light).toBeCloseTo(calculateParAtDepth(par, depth, waterExtinction(state, optics)), 10);
      expect(state.resources.light).toBeLessThan(before);
      expect(state.tick).toBe(tickBefore);
    });

    it('opens a resized tank in the water the config describes', () => {
      const lit = presetTank('low-tech-planted');
      lit.equipment.light.schedule = { startHour: 0, duration: 24 };
      seedSession(lit, 'low-tech-planted');

      const { result } = renderHook(
        () => ({ sim: useTank('low-tech-planted'), config: useConfig() }),
        { wrapper }
      );

      const tuned = DEFAULT_CONFIG.optics.waterAttenuationPerCm * 4;
      act(() => {
        result.current.config.setTunable('optics.waterAttenuationPerCm', tuned);
      });
      act(() => {
        result.current.sim.changeTankCapacity(200);
      });

      const { par } = result.current.sim.state.equipment.light;
      const surviving = Math.exp(-tuned * calculateTankHeight(200));
      expect(result.current.sim.state.resources.light).toBeCloseTo(par * surviving, 8);
    });

    it('puts the light back when the section is reset', () => {
      const { result } = litTank();
      const before = result.current.sim.state.resources.light;

      act(() => {
        result.current.config.setTunable('optics.waterAttenuationPerCm', 0.04);
      });
      expect(result.current.sim.state.resources.light).toBeLessThan(before);

      act(() => {
        result.current.config.resetSection('optics');
      });
      expect(result.current.sim.state.resources.light).toBeCloseTo(before, 10);
    });
  });

  describe('logging', () => {
    it('emits log when heater disabled', () => {
      const { result } = renderHook(() => useTank('community'), { wrapper });

      act(() => {
        result.current.updateHeaterEnabled(false);
      });

      const logs = result.current.state.logs;
      const disabledLog = logs.find(
        (log) => log.source === 'user' && log.message === 'Heater disabled'
      );
      expect(disabledLog).toBeDefined();
    });

    it('emits log when heater target changed', () => {
      const { result } = renderHook(() => useTank('community'), { wrapper });

      act(() => {
        result.current.updateHeaterTargetTemperature(28);
      });

      const logs = result.current.state.logs;
      const targetLog = logs.find(
        (log) =>
          log.source === 'user' &&
          logText(log).includes('Heater target') &&
          logText(log).includes('28.0°C')
      );
      expect(targetLog).toBeDefined();
    });

    it('emits log when heater wattage changed', () => {
      const { result } = renderHook(() => useTank('community'), { wrapper });

      act(() => {
        result.current.updateHeaterWattage(200);
      });

      const logs = result.current.state.logs;
      const wattageLog = logs.find(
        (log) =>
          log.source === 'user' &&
          log.message.includes('Heater wattage') &&
          log.message.includes('200W')
      );
      expect(wattageLog).toBeDefined();
    });

    it('emits log when room temperature changed', () => {
      const { result } = renderHook(() => useTank(), { wrapper });

      act(() => {
        result.current.updateRoomTemperature(25);
      });

      const logs = result.current.state.logs;
      const roomTempLog = logs.find(
        (log) =>
          log.source === 'user' &&
          logText(log).includes('Room temperature') &&
          logText(log).includes('25.0°C')
      );
      expect(roomTempLog).toBeDefined();
    });

    it('heater enabled log includes target and wattage', () => {
      const { result } = renderHook(() => useTank('community'), { wrapper });

      act(() => {
        result.current.updateHeaterEnabled(false);
      });
      act(() => {
        result.current.updateHeaterEnabled(true);
      });

      const logs = result.current.state.logs;
      const enabledLog = logs.find(
        (log) => log.source === 'user' && log.message.includes('Heater enabled')
      );
      expect(enabledLog).toBeDefined();
      expect(enabledLog!.message).toContain('target:');
      expect(logText(enabledLog!)).toContain('°C');
      expect(enabledLog!.message).toContain('W');
    });
  });

  describe('executeAction', () => {
    it('applies an action to a paused tank and logs it', () => {
      const { result } = renderHook(() => useTank('bare'), { wrapper });
      const capacity = result.current.state.tank.capacity;

      act(() => {
        result.current.step();
      });
      expect(result.current.isPlaying).toBe(false);
      expect(result.current.state.resources.water).toBeLessThan(capacity);

      act(() => {
        result.current.executeAction({ type: 'topOff' });
      });

      expect(result.current.state.resources.water).toBe(capacity);
      const last = result.current.state.logs[result.current.state.logs.length - 1];
      expect(last.source).toBe('user');
      expect(last.message).toContain('Topped off water');
    });
  });

  describe('a run forward', () => {
    /** Lets a run forward live every day it was asked for. */
    const runOut = (): void => {
      for (let day = 0; day < 100; day++) act(() => void vi.advanceTimersByTime(1));
    };

    it('lives the days under the preset’s keeper, hour for hour as the runner does, and stops there', () => {
      const { result } = renderHook(() => useTank('starter-kit'), { wrapper: strictWrapper });
      const start = result.current.state;

      act(() => result.current.forward(7));
      expect(result.current.isPlaying).toBe(true);
      runOut();

      const straight = runForward(start, { keeper: presetOf('starter-kit').keeper, config: DEFAULT_CONFIG, days: 7, sampleEvery: 1 });
      expect(straight.history.refusals).toEqual([]);
      expect(result.current.state).toEqual(straight.state);
      expect(result.current.isPlaying).toBe(false);
      expect(result.current.history).toEqual(joinHistory(historyOf(start, DEFAULT_CONFIG), straight.history));
      expect(result.current.history.tallies.waterChangedL).toBeGreaterThan(0);
    });

    it('leaves a resized tank to itself: it is new and empty, and the old one’s keeper stays behind', () => {
      const { result } = renderHook(() => useTank('community'), { wrapper });
      act(() => result.current.changeTankCapacity(19));
      expect(result.current.currentPreset).toBe('bare');
      expect(result.current.untouched).toBe(false);

      const start = result.current.state;
      act(() => result.current.forward(7));
      runOut();
      const alone = runForward(start, { keeper: { schedule: [] }, config: DEFAULT_CONFIG, days: 7 });
      expect(result.current.state).toEqual(alone.state);
    });

    it('stops on the day it has reached when paused', () => {
      const { result } = renderHook(() => useTank('bare'), { wrapper });
      act(() => result.current.forward(30));
      act(() => void vi.advanceTimersByTime(1));
      act(() => result.current.togglePlayPause());
      const reached = result.current.state.tick;
      runOut();

      expect(reached).toBeGreaterThan(0);
      expect(reached).toBeLessThan(30 * 24);
      expect(result.current.state.tick).toBe(reached);
      expect(result.current.isPlaying).toBe(false);
    });

    it('logs what the tank would not take, on the hour it was refused', () => {
      const { result } = renderHook(() => useTank('community'), { wrapper });
      act(() => result.current.updateSubstrateType('none'));
      act(() => result.current.forward(30));
      runOut();

      const refused = result.current.state.logs.filter(({ message }) => message.startsWith('Keeper could not'));
      expect(refused.length).toBeGreaterThan(0);
      const ticks = result.current.state.logs.map(({ tick: at }) => at);
      expect(ticks).toEqual([...ticks].sort((a, b) => a - b));
    });
  });

  describe('the run’s history', () => {
    it('seeds history with the tank as it opened', () => {
      const { result } = renderHook(() => useTank('bare'), { wrapper });

      expect(result.current.history.ticks).toHaveLength(1);
      expect(result.current.history.ticks[0]).toBe(0);
      expect(result.current.history.tallies.hours).toBe(0);
    });

    it('appends samples and advances run length per step', () => {
      const { result } = renderHook(() => useTank('bare'), { wrapper });

      act(() => {
        result.current.step();
      });

      const { history } = result.current;
      expect(history.ticks.length).toBeGreaterThanOrEqual(2);
      expect(history.ticks[history.ticks.length - 1]).toBe(24);
      expect(history.tallies.hours).toBe(24);
    });

    it('counts the water changed off the log', () => {
      const { result } = renderHook(() => useTank('bare'), { wrapper });

      act(() => {
        result.current.executeAction({ type: 'waterChange', amount: 0.25 });
      });

      expect(result.current.history.tallies.waterChangedL).toBeCloseTo(10, 5);
    });

    it('reads the current tick again after a paused water change', () => {
      seedSessionWithHighAmmonia();
      const { result } = renderHook(() => useTank(), { wrapper: strictWrapper });
      const lenBefore = result.current.history.ticks.length;
      const tickBefore = result.current.state.tick;
      const stale = result.current.history.readings.tan[lenBefore - 1];
      expect(stale).toBeGreaterThan(0);

      act(() => {
        result.current.executeAction({ type: 'waterChange', amount: 0.5 });
      });

      const { ticks, readings } = result.current.history;
      expect(ticks).toHaveLength(lenBefore);
      expect(ticks[lenBefore - 1]).toBe(tickBefore);
      expect(readings).toEqual(historyOf(result.current.state, DEFAULT_CONFIG).readings);
      expect(readings.tan[lenBefore - 1]).toBeLessThan(stale!);
    });

    it('records every intra-step tick of a day step', () => {
      const { result } = renderHook(() => useTank('bare'), { wrapper });
      const baseline = result.current.history.ticks.length;

      act(() => {
        result.current.step();
      });

      const { history } = result.current;
      const recorded = history.ticks.slice(baseline);
      expect(recorded).toEqual(HOURS_OF_A_DAY);
      expect(history.tallies.hours).toBe(24);
    });

    it('steps the same day whatever the autoplay speed is set to', () => {
      const { result } = renderHook(() => useTank('bare'), { wrapper });

      act(() => {
        result.current.changeSpeed('6h');
      });
      act(() => {
        result.current.step();
      });
      expect(result.current.state.tick).toBe(24);

      act(() => {
        result.current.changeSpeed('1d');
      });
      act(() => {
        result.current.step();
      });
      expect(result.current.state.tick).toBe(48);
    });

    it('records each intra-step tick exactly once under StrictMode', () => {
      const { result } = renderHook(() => useTank('bare'), { wrapper: strictWrapper });
      const baseline = result.current.history.ticks.length;

      act(() => {
        result.current.step();
      });

      const recorded = result.current.history.ticks.slice(baseline);
      expect(recorded).toEqual(HOURS_OF_A_DAY);
      expect(result.current.history.tallies.hours).toBe(24);
    });

    it('counts a chemistry alert once per episode', () => {
      seedSessionWithHighAmmonia();
      const { result } = renderHook(() => useTank(), { wrapper });

      act(() => {
        result.current.step();
      });
      expect(result.current.history.tallies.alerts).toBe(1);

      act(() => {
        result.current.step();
        result.current.step();
      });
      expect(result.current.history.tallies.alerts).toBe(1);
    });
  });
});
