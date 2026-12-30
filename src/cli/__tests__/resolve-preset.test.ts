import { describe, it, expect } from 'vitest';
import { cycledColony } from '../../simulation/seed.js';
import { guildPopulation } from '../../simulation/resources/index.js';

import { resolvePreset } from '../sim.js';
import { createPresetSimulation, getPresetById } from '../../simulation/presets.js';

describe('resolvePreset', () => {
  it('opens a preset on the biofilter it ships, and --no-seed opens it uncycled', () => {
    const cycled = createPresetSimulation(resolvePreset('planted', { seeded: true }));
    const fresh = createPresetSimulation(resolvePreset('planted', { seeded: false }));

    const { substrate: freshBed, ...freshHardware } = fresh.equipment;
    const { substrate: cycledBed, ...cycledHardware } = cycled.equipment;

    expect(getPresetById('planted')?.seed).toBeDefined();
    expect(cycled.resources.surfaceAob).toBeGreaterThan(0);
    expect(fresh.resources.surfaceAob).toBe(0);
    expect(freshHardware).toEqual(cycledHardware);
    expect(freshBed.type).toBe(cycledBed.type);
    expect(freshBed.organicReserve.grams).toBeGreaterThan(cycledBed.organicReserve.grams);
    expect(freshBed.khReserve).toBeGreaterThan(cycledBed.khReserve);
  });

  it('resizes the tank the seed then sizes itself against', () => {
    const preset = resolvePreset('planted', { capacity: 200, seeded: true });
    const built = createPresetSimulation(preset);
    const shipped = createPresetSimulation(resolvePreset('planted', { seeded: true }));

    expect(built.tank.capacity).toBe(200);
    expect(built.resources).toMatchObject(cycledColony(built));
    expect(guildPopulation(built.resources, 'aob')).toBeGreaterThan(guildPopulation(shipped.resources, 'aob'));
  });

  it('leaves the shipped preset untouched', () => {
    resolvePreset('planted', { capacity: 200, seeded: false });
    const planted = getPresetById('planted');

    expect(planted?.seed).toBeDefined();
    expect(planted?.config.tankCapacity).toBe(40);
  });

  it('names the presets it knows when asked for one it does not', () => {
    expect(() => resolvePreset('reef' as never, { seeded: true })).toThrow(/Known: bare, betta/);
  });
});
