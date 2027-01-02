import { describe, it, expect } from 'vitest';
import {
  alertLines,
  FREE_AMMONIA_EDGE,
  NITRATE_EDGE,
  NITRITE_EDGE,
  toxinEdges,
  toxinEFolds,
} from './tolerance.js';
import { toleranceFactor } from '../organism/vitality.js';
import { stockColony } from './colonies/body.js';
import { COLONY_SPECIES_DATA } from './colonies/species.js';
import { fishRecord } from '../tests/fish.js';
import { mapToxins, TOXINS, ZERO_TOXINS } from '../tank/toxins.js';

describe('alertLines', () => {
  const table = alertLines({ fish: [], colonies: [] });

  it('stays at the table’s edges over fish, whose own sit past them', () => {
    expect(table).toMatchObject({ ammonia: FREE_AMMONIA_EDGE, nitrite: NITRITE_EDGE, nitrate: NITRATE_EDGE });
    expect(alertLines({ fish: [fishRecord()], colonies: [stockColony('pest_snail', 5)] })).toEqual(table);
  });

  it('comes down to the first edge of any animal in the tank', () => {
    const lines = alertLines({ fish: [fishRecord()], colonies: [stockColony('amano_shrimp', 5), stockColony('cherry_shrimp', 5)] });
    const { hardiness, toxinEdges: own } = COLONY_SPECIES_DATA.cherry_shrimp;
    const cherry = toxinEdges(hardiness, own);
    for (const t of ['ammonia', 'nitrite', 'nitrate'] as const) {
      expect(lines[t]).toBe(cherry[t]);
      expect(lines[t]).toBeLessThan(table[t]);
    }
    expect(lines.co2).toBe(table.co2);
  });
});

describe('toxinEFolds', () => {
  const edges = toxinEdges(0.6);

  it('carries each toxin’s edge out by the tolerance its hardiness gives', () => {
    const tolerance = toleranceFactor(0.6);
    expect(edges.ammonia).toBeCloseTo(FREE_AMMONIA_EDGE * tolerance, 15);
    expect(edges.nitrite).toBeCloseTo(NITRITE_EDGE * tolerance, 15);
    expect(edges.nitrate).toBeCloseTo(NITRATE_EDGE * tolerance, 15);
  });

  it('counts each level’s e-folds past its own edge, none at or under it', () => {
    const folds = toxinEFolds(mapToxins((t) => edges[t] * Math.E ** 2), 0.6);
    for (const t of TOXINS) expect(folds[t]).toBeCloseTo(2, 12);
    expect(toxinEFolds(edges, 0.6)).toEqual(ZERO_TOXINS);
    expect(toxinEFolds(mapToxins((t) => edges[t] / 2), 0.6)).toEqual(ZERO_TOXINS);
  });

  it('gives a hardier organism fewer e-folds of the same water', () => {
    const levels = mapToxins((t) => edges[t] * 10);
    const soft = toxinEFolds(levels, 0.3);
    const hardy = toxinEFolds(levels, 0.9);
    for (const t of TOXINS) expect(hardy[t]).toBeLessThan(soft[t]);
  });
});
