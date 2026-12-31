/* eslint-disable no-undef */
import { emptyBlooms, STATE_VERSION } from '../../simulation/index.js';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  loadPersistedState,
  savePersistedState,
  flushPendingSave,
  clearPersistedState,
  cancelPendingSave,
  hasResetQueryParam,
  getDefaultUI,
  createPersistedState,
} from './storage.js';
import {
  PERSISTENCE_VERSION,
  STORAGE_KEY,
  type PersistedSimulation,
  type PersistedUI,
} from './types.js';
import { DEFAULT_SETTINGS } from '../actions/verbs.js';
import { DEFAULT_CONFIG } from '../../simulation/config/index.js';

const mockLocation = {
  search: '',
  pathname: '/',
  href: 'http://localhost/',
};

describe('loadPersistedState', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('returns empty result when no stored data', () => {
    const result = loadPersistedState();
    expect(result.simulation).toBeNull();
    expect(result.tunableConfig).toBeNull();
    expect(result.ui).toBeNull();
    expect(result.versionValid).toBe(false);
    expect(result.errors).toHaveLength(0);
  });

  it('returns error for invalid JSON', () => {
    localStorage.setItem(STORAGE_KEY, 'not valid json{');
    const result = loadPersistedState();
    expect(result.simulation).toBeNull();
    expect(result.errors).toContain('Failed to parse stored JSON');
  });

  it('returns error for non-object data', () => {
    localStorage.setItem(STORAGE_KEY, '"string value"');
    const result = loadPersistedState();
    expect(result.simulation).toBeNull();
    expect(result.errors).toContain('Stored data is not an object');
  });

  it('returns error for version mismatch', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 999 }));
    const result = loadPersistedState();
    expect(result.simulation).toBeNull();
    expect(result.versionValid).toBe(false);
    expect(result.errors.some((e) => e.includes('Version mismatch'))).toBe(true);
  });

  it('discards prior payloads after a version bump (no silent upgrade)', () => {
    const olderState = {
      version: PERSISTENCE_VERSION - 1,
      stateVersion: STATE_VERSION,
      simulation: createValidSimulation(),
      tunableConfig: DEFAULT_CONFIG,
      ui: { units: 'metric', tunablesOpen: false, spineOpen: false, acts: { settings: DEFAULT_SETTINGS, promoted: null }, speed: '1h' },
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(olderState));
    const result = loadPersistedState();
    expect(result.simulation).toBeNull();
    expect(result.versionValid).toBe(false);
    expect(result.errors.some((e) => e.includes('Version mismatch'))).toBe(true);
  });

  it('drops a tank and tunables saved at another version of the engine’s state, and keeps the preferences', () => {
    const { ui, ...saved } = createValidPersistedState();
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...saved, stateVersion: STATE_VERSION - 1, ui: { ...ui, units: 'imperial' } }));
    const result = loadPersistedState();
    expect([result.simulation, result.tunableConfig]).toEqual([null, null]);
    expect(result.ui?.units).toBe('imperial');
    expect(result.errors).toEqual([expect.stringContaining('State version mismatch')]);
  });

  it('loads valid complete state', () => {
    const validSimulation = createValidSimulation();
    const validState = {
      version: PERSISTENCE_VERSION,
      stateVersion: STATE_VERSION,
      simulation: validSimulation,
      tunableConfig: DEFAULT_CONFIG,
      ui: { units: 'metric', tunablesOpen: false, spineOpen: false, acts: { settings: DEFAULT_SETTINGS, promoted: null }, speed: '1h' },
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(validState));

    const result = loadPersistedState();
    expect(result.versionValid).toBe(true);
    expect(result.simulation).not.toBeNull();
    expect(result.tunableConfig).not.toBeNull();
    expect(result.ui).not.toBeNull();
    expect(result.errors).toHaveLength(0);
  });

  it('gracefully handles invalid simulation', () => {
    const state = {
      version: PERSISTENCE_VERSION,
      stateVersion: STATE_VERSION,
      simulation: { invalid: 'data' },
      tunableConfig: DEFAULT_CONFIG,
      ui: { units: 'imperial', tunablesOpen: true, spineOpen: true, acts: { settings: DEFAULT_SETTINGS, promoted: null }, speed: '1h' },
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));

    const result = loadPersistedState();
    expect(result.versionValid).toBe(true);
    expect(result.simulation).toBeNull();
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('gracefully handles invalid UI', () => {
    const validSimulation = createValidSimulation();
    const state = {
      version: PERSISTENCE_VERSION,
      stateVersion: STATE_VERSION,
      simulation: validSimulation,
      tunableConfig: DEFAULT_CONFIG,
      ui: { invalid: 'data' },
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));

    const result = loadPersistedState();
    expect(result.versionValid).toBe(true);
    expect(result.ui).toBeNull();
    expect(result.errors.length).toBeGreaterThan(0);
  });
});

describe('savePersistedState', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    localStorage.clear();
    cancelPendingSave();
    vi.useRealTimers();
  });

  it('saves state after debounce delay', () => {
    const state = createValidPersistedState();
    savePersistedState(state, 100);

    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();

    vi.advanceTimersByTime(100);

    const saved = localStorage.getItem(STORAGE_KEY);
    expect(saved).not.toBeNull();
    expect(JSON.parse(saved!)).toEqual(state);
  });

  it('debounces multiple rapid saves', () => {
    const state1 = createValidPersistedState();
    const state2 = { ...state1, ui: { ...state1.ui, tunablesOpen: true } };

    savePersistedState(state1, 100);
    vi.advanceTimersByTime(50);
    savePersistedState(state2, 100);
    vi.advanceTimersByTime(100);

    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!);
    expect(saved.ui.tunablesOpen).toBe(true);
  });
});

describe('flushPendingSave', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('flushes pending save immediately', () => {
    vi.useFakeTimers();
    const state = createValidPersistedState();
    savePersistedState(state, 2000);

    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();

    flushPendingSave();

    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!);
    expect(saved).toEqual(state);

    vi.useRealTimers();
  });

  it('does nothing if no pending save', () => {
    flushPendingSave();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('cancels pending debounced save after flush', () => {
    vi.useFakeTimers();
    const state1 = createValidPersistedState();
    const state2 = { ...state1, ui: { ...state1.ui, tunablesOpen: true } };

    savePersistedState(state1, 2000);
    flushPendingSave();
    savePersistedState(state2, 2000);

    vi.advanceTimersByTime(2100);

    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!);
    expect(saved.ui.tunablesOpen).toBe(true);

    vi.useRealTimers();
  });
});

describe('clearPersistedState', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('removes stored state', () => {
    const state = createValidPersistedState();
    savePersistedState(state, 2000);
    flushPendingSave();
    expect(localStorage.getItem(STORAGE_KEY)).not.toBeNull();

    clearPersistedState();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('cancels pending saves', () => {
    vi.useFakeTimers();
    const state = createValidPersistedState();
    savePersistedState(state, 500);
    clearPersistedState();
    vi.advanceTimersByTime(600);

    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    vi.useRealTimers();
  });
});

describe('hasResetQueryParam', () => {
  const originalLocation = globalThis.location;

  afterEach(() => {
    Object.defineProperty(globalThis, 'location', {
      value: originalLocation,
      writable: true,
    });
  });

  it('returns true when ?reset is present', () => {
    Object.defineProperty(globalThis, 'location', {
      value: { ...mockLocation, search: '?reset' },
      writable: true,
    });
    expect(hasResetQueryParam()).toBe(true);
  });

  it('returns true when reset is part of query', () => {
    Object.defineProperty(globalThis, 'location', {
      value: { ...mockLocation, search: '?foo=bar&reset=true' },
      writable: true,
    });
    expect(hasResetQueryParam()).toBe(true);
  });

  it('returns false when ?reset is not present', () => {
    Object.defineProperty(globalThis, 'location', {
      value: { ...mockLocation, search: '?foo=bar' },
      writable: true,
    });
    expect(hasResetQueryParam()).toBe(false);
  });

  it('returns false for empty query string', () => {
    Object.defineProperty(globalThis, 'location', {
      value: { ...mockLocation, search: '' },
      writable: true,
    });
    expect(hasResetQueryParam()).toBe(false);
  });
});

describe('getDefaultUI', () => {
  const originalNavigator = globalThis.navigator;

  afterEach(() => {
    Object.defineProperty(globalThis, 'navigator', {
      value: originalNavigator,
      writable: true,
    });
  });

  it('returns metric units for non-US locale', () => {
    Object.defineProperty(globalThis, 'navigator', {
      value: { language: 'en-GB' },
      writable: true,
    });
    const ui = getDefaultUI();
    expect(ui.units).toBe('metric');
    expect(ui.tunablesOpen).toBe(false);
    expect(ui.spineOpen).toBe(false);
  });

  it('returns imperial units for US locale', () => {
    Object.defineProperty(globalThis, 'navigator', {
      value: { language: 'en-US' },
      writable: true,
    });
    const ui = getDefaultUI();
    expect(ui.units).toBe('imperial');
  });
});

describe('createPersistedState', () => {
  it('creates valid persisted state', () => {
    const simulation = createValidSimulation();
    const ui = { units: 'metric' as const, tunablesOpen: false, spineOpen: false, acts: { settings: DEFAULT_SETTINGS, promoted: null }, speed: '1h' as const };

    const state = createPersistedState(simulation, DEFAULT_CONFIG, ui);

    expect(state.version).toBe(PERSISTENCE_VERSION);
    expect(state.simulation).toBe(simulation);
    expect(state.tunableConfig).toBe(DEFAULT_CONFIG);
    expect(state.ui).toBe(ui);
  });
});

function createValidSimulation(): PersistedSimulation {
  return {
    tick: 0,
    tank: { capacity: 40, hardscapeSlots: 4 },
    resources: {
      water: 40,
      temperature: 25,
      surface: 1000,
      flow: 100,
      light: 0,
      lightByHour: new Array(24).fill(0),
      airFlow: 0,
      food: { grams: 0, carbon: 0, nutrients: { nitrate: 0, phosphate: 0, potassium: 0, iron: 0 } },
      waste: { grams: 0, carbon: 0, nutrients: { nitrate: 0, phosphate: 0, potassium: 0, iron: 0 } },
      carrion: { grams: 0, carbon: 0, nutrients: { nitrate: 0, phosphate: 0, potassium: 0, iron: 0 } },
      oxygenOwed: 0,
      ammonia: 0,
      nitrite: 0,
      nitrate: 0,
      phosphate: 0,
      potassium: 0,
      iron: 0,
      oxygen: 8,
      co2: 5,
      kh: 3000,
      gh: 4000,
      surfaceNitrosomonas: 0,
      surfaceComammox: 0,
      surfaceNob: 0,
      bedNitrosomonas: 0,
      bedComammox: 0,
      bedNob: 0,
      mediaNitrosomonas: 0,
      mediaComammox: 0,
      mediaNob: 0,
    },
    environment: {
      roomTemperature: 22,
      roomCo2: 800,
      roomHumidity: 50,
      tapWaterTemperature: 18,
      tapKh: 4,
      tapGh: 6,
    },
    equipment: {
      heater: { enabled: true, isOn: false, targetTemperature: 25, wattage: 50 },
      lid: { type: 'none' },
      ato: { enabled: false },
      filter: { enabled: true, type: 'hob', debris: { grams: 0, carbon: 0, nutrients: { nitrate: 0, phosphate: 0, potassium: 0, iron: 0 } }, septic: { grams: 0, carbon: 0, nutrients: { nitrate: 0, phosphate: 0, potassium: 0, iron: 0 } } },
      powerhead: { enabled: false, flowRateGPH: 240 },
      substrate: {
        type: 'gravel',
        organicReserve: { grams: 0.5, carbon: 0.225, nutrients: { nitrate: 110, phosphate: 10, potassium: 4, iron: 0.1 } },
        khReserve: 0,
        nutrients: { nitrate: 400, phosphate: 60, potassium: 200, iron: 10 },
      },
      hardscape: { items: [] },
      light: { enabled: true, par: 50, schedule: { startHour: 8, duration: 8 } },
      co2Generator: { enabled: false, bubbleRate: 1, isOn: false, schedule: { startHour: 8, duration: 8 } },
      airPump: { enabled: false },
      autoDoser: { enabled: false, doseAmountMl: 2, startHour: 8, dosedToday: false },
      autoFeeder: { enabled: false, amount: 0.1, startHour: 9 },
    },
    plants: [],
    fish: [],
    colonies: [],
    clutches: [],
    algae: emptyBlooms(),
    rng: { seed: 1, counter: 0 },
    alertState: {
      waterLevelCritical: false,
      greenWater: false,
      film: false,
      highAmmonia: false,
      highNitrite: false,
      highNitrate: false,
      lowOxygen: false,
      highCo2: false,
      deadBody: false,
    },
    currentPreset: 'low-tech-planted',
  };
}

function createValidPersistedState(): {
  version: number;
  stateVersion: number;
  simulation: PersistedSimulation;
  tunableConfig: typeof DEFAULT_CONFIG;
  ui: PersistedUI;
} {
  return {
    version: PERSISTENCE_VERSION,
    stateVersion: STATE_VERSION,
    simulation: createValidSimulation(),
    tunableConfig: DEFAULT_CONFIG,
    ui: { units: 'metric' as const, tunablesOpen: false, spineOpen: false, acts: { settings: DEFAULT_SETTINGS, promoted: null }, speed: '1h' },
  };
}
