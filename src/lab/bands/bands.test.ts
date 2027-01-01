import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, FISH_SPECIES_DATA, HEALTHY_CONDITION, alertLines } from '../../index.js';
import { edgesFor } from '../../readings/index.js';
import { fahrenheit } from '../figures.js';
import { fishOf, tankOf } from '../testing.js';
import { edgesOf, isOut, kin, limitOf, severityOf, type Severity } from './bands.js';
import { CONDITIONS, readAll, shown } from './gauges.js';

const NEONS = tankOf({}, ...fishOf(6, 'neon_tetra'));

describe('the bands of a tank', () => {
  it('are the readings’, in the unit a figure is shown in', () => {
    const [edges, held] = [edgesOf(NEONS), edgesFor(NEONS, DEFAULT_CONFIG)];
    expect([edges.oxygen, edges.waste, edges.level]).toEqual([held.o2, held.waste, held.level]);
    expect(edges.temperature!.low).toEqual({ watch: fahrenheit(held.temp!.low!.watch), alert: fahrenheit(held.temp!.low!.alert), who: ['neon_tetra'] });
    expect(edges.weakestFish).toEqual(held.fish_health);
  });

  it('alert where the engine does, with the most sensitive animal', () => {
    const shrimp = tankOf({}, { type: 'addColony', species: 'cherry_shrimp', count: 10 });
    for (const state of [NEONS, shrimp]) {
      const [edges, lines] = [edgesOf(state), alertLines(state)];
      expect([edges.freeAmmonia, edges.nitrite, edges.nitrate, edges.co2].map((edge) => edge!.high!.alert)).toEqual([lines.ammonia, lines.nitrite, lines.nitrate, lines.co2]);
    }
    expect(edgesOf(shrimp).nitrite!.high!.alert).toBeLessThan(edgesOf(NEONS).nitrite!.high!.alert);
  });

  it('flag every condition from the engine’s own line', () => {
    const edges = edgesOf(NEONS);
    for (const id of CONDITIONS) expect([HEALTHY_CONDITION, HEALTHY_CONDITION - 1].map((value) => severityOf(id, value, edges))).toEqual(['safe', 'watch']);
  });

  it('have a body in the water wherever the engine alerts to one', () => {
    const line = edgesOf(NEONS).bodies!.high!.alert;
    expect([0, line, line * 1.01, line * 1.4].map((grams) => severityOf('bodies', grams, edgesOf(NEONS)))).toEqual(['safe', 'safe', 'alert', 'alert']);
    expect(shown('bodies', 1e-6)).toBe(0);
  });

  it('hold warmth and pH to the range the species here share', () => {
    const mixed = tankOf({}, ...fishOf(2, 'neon_tetra'), ...fishOf(1, 'angelfish'));
    const [low, high] = [0, 1].map((end) => [FISH_SPECIES_DATA.neon_tetra, FISH_SPECIES_DATA.angelfish].map(({ temperatureRange }) => fahrenheit(temperatureRange[end as 0 | 1])));
    const { temperature } = edgesOf(mixed);
    expect([temperature!.low!.watch, temperature!.high!.watch]).toEqual([Math.max(...low!), Math.min(...high!)]);
    expect(limitOf(temperature!.low!)).toBe(temperature!.low!.watch);
    expect(severityOf('temperature', temperature!.high!.watch + 0.5, edgesOf(mixed))).toBe('watch');
  });

  it('name every species that shares the tightest end', () => {
    const { phRange } = FISH_SPECIES_DATA.neon_tetra;
    const alike = (Object.keys(FISH_SPECIES_DATA) as (keyof typeof FISH_SPECIES_DATA)[]).filter((species) => FISH_SPECIES_DATA[species].phRange[1] >= phRange[1]);
    const held = edgesOf(tankOf({ tankCapacity: 1000 }, ...alike.flatMap((species) => fishOf(1, species)))).ph!.high!;
    expect([...held.who!].sort()).toEqual(alike.filter((species) => FISH_SPECIES_DATA[species].phRange[1] === held.watch).sort());
    expect(kin(['neon_tetra'])).toBe('neon tetras');
    expect(kin(['neon_tetra', 'corydoras'])).toBe('neon tetras and corydoras');
    expect(kin(['neon_tetra', 'corydoras', 'guppy'])).toBe('three of the species here');
  });

  it('let a cycle run without animals be: what only harms them is no alarm', () => {
    const plant = { type: 'addPlant' as const, species: 'java_fern' as const, initialSize: 50 };
    const planted = tankOf({}, plant);
    const poisoned = { ...planted, resources: { ...planted.resources, ammonia: planted.resources.water * 60, nitrite: planted.resources.water * 4, oxygen: 1, co2: 60 } };
    const severities = (state: typeof planted): (Severity | null)[] => (['ammonia', 'freeAmmonia', 'nitrite', 'co2', 'oxygen'] as const).map((id) => severityOf(id, readAll(state)[id], edgesOf(state)));
    expect(severities(poisoned).filter(isOut)).toEqual([]);
    const stocked = tankOf({}, plant, ...fishOf(1, 'neon_tetra'));
    expect(severities({ ...stocked, resources: poisoned.resources })).toEqual(['alert', 'alert', 'alert', 'alert', 'alert']);
  });

  it('bind nothing but the waterline where nobody lives', () => {
    expect(Object.keys(edgesOf(tankOf({})))).toEqual(['level']);
  });
});
