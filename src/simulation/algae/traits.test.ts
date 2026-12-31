import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { ALGAE_KINDS, bloomCoverage } from './index.js';
import { bloomParams } from '../flora/params.js';
import { applyAction } from '../actions/index.js';
import { BLOOM_VISIBLE_LINE } from '../alerts/bloom.js';
import { DEFAULT_CONFIG } from '../config/index.js';
import { HOURS_PER_DAY } from '../core/clock.js';
import { sum } from '../core/sum.js';
import { stocked } from '../systems/flora-budget.js';
import type { Plant, SimulationState } from '../state.js';
import { DARK, floraTank, grow, litDay, runFlora } from '../tests/flora.js';
import { plantRecord } from '../tests/plant.js';

const config = DEFAULT_CONFIG;

const planting = (): Plant[] =>
  [0, 1].map((i) => plantRecord({ id: `sword${i}`, species: 'amazon_sword', size: 50 }));

describe.each(ALGAE_KINDS)('%s on its energy budget', (kind) => {
  it('puts everything its reserve releases past maintenance into structure, keeping no buffer', () => {
    const p = bloomParams(kind, config.plants);
    const { states, fluxes } = grow(p, stocked(1, p), HOURS_PER_DAY);
    expect(states.every(({ offshootBuffer }) => offshootBuffer === 0)).toBe(true);
    for (const f of fluxes) expect(f.mobilised).toBeCloseTo(f.burned.maintenance + f.burned.growth + f.toStructure, 12);
    expect(sum(fluxes.map((f) => f.toStructure))).toBeGreaterThan(0);
  });

  const dieBacks = ({ hours }: ReturnType<typeof runFlora>): number =>
    hours.filter((hour) => hour.algae[kind].vitality.newCondition <= 0).length;
  const logged = ({ state }: ReturnType<typeof runFlora>): number =>
    state.logs.filter((log) => log.event === 'algae-died').length;

  it('logs a die-back that still shows', () => {
    const shown = floraTank({ algae: { [kind]: 60 } });
    const dying = produce(shown, (draft) => {
      draft.algae[kind].condition = 0.01;
      draft.algae[kind].budget.reserve = 0;
    });
    const dark = runFlora(dying, HOURS_PER_DAY, DARK);
    expect(dieBacks(dark)).toBe(1);
    expect(logged(dark)).toBe(1);
  });

  it('dies back over and over in the dark, too thin to log, on the spores that land', () => {
    const dark = runFlora(floraTank({ algae: { [kind]: BLOOM_VISIBLE_LINE / 10 } }), 60 * HOURS_PER_DAY, DARK);
    expect(dieBacks(dark)).toBeGreaterThan(1);
    expect(logged(dark)).toBe(0);
  });

  it('regrows once relit', () => {
    const dark = runFlora(floraTank({ algae: { [kind]: 10 } }), 60 * HOURS_PER_DAY, DARK);
    expect(bloomCoverage(dark.state, kind)).toBeLessThan(BLOOM_VISIBLE_LINE);
    const relit = runFlora(dark.state, 30 * HOURS_PER_DAY, litDay(150)).state;
    expect(bloomCoverage(relit, kind)).toBeGreaterThan(10 * bloomCoverage(dark.state, kind));
  });
});

describe('film on the glass of a planted tank', () => {
  const WEEK = 7 * HOURS_PER_DAY;
  const scrubbedWeekly = (state: SimulationState, hour: number): SimulationState =>
    (hour + 1) % WEEK === 0 ? applyAction(state, { type: 'scrubAlgae' }, config).state : state;
  const coverage = (weeks: number, keep?: typeof scrubbedWeekly): number[] =>
    runFlora(floraTank({ plants: planting() }), weeks * WEEK, litDay(60), { keep }).hours.map(({ state }) =>
      bloomCoverage(state, 'film')
    );

  it('is held by weekly scrubbing under where it stands unscrubbed at two weeks, its weekly peaks cresting and falling back', () => {
    const scrubbed = coverage(10, scrubbedWeekly);
    const peaks = Array.from({ length: 10 }, (_, week) => Math.max(...scrubbed.slice(week * WEEK, (week + 1) * WEEK)));
    const crest = Math.max(...peaks);
    expect(Math.max(...scrubbed)).toBeLessThan(coverage(2).at(-1)!);
    expect(peaks.at(-1)!).toBeLessThan(crest);
  });
});
