import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { ALGAE_KINDS, bloomCoverage } from './index.js';
import { bloomParams } from '../params.js';
import { applyAction } from '../../actions/index.js';
import { BLOOM_VISIBLE_LINE } from './habitat.js';
import { HOURS_PER_DAY } from '../../base/clock.js';
import { stocked } from '../flora-budget.js';
import type { Plant, SimulationState } from '../../tank/state.js';
import { DARK, floraTank, grow, litDay, runFlora } from '../../tests/flora.js';
import { plantRecord } from '../../tests/plant.js';

const planting = (): Plant[] =>
  [0, 1].map((i) => plantRecord({ id: `sword${i}`, species: 'amazon_sword', size: 50 }));

describe.each(ALGAE_KINDS)('%s on its energy budget', (kind) => {
  it('puts everything its reserve releases past maintenance into structure, keeping no buffer', () => {
    const p = bloomParams(kind);
    const start = stocked(1, p);
    const { states, fluxes } = grow(p, start, HOURS_PER_DAY);
    expect(states.every(({ offshootBuffer }) => offshootBuffer === 0)).toBe(true);
    fluxes.forEach(({ assimilated, burned }, i) => {
      const before = states[i - 1] ?? start;
      const released = before.reserve + assimilated - states[i].reserve;
      expect(released).toBeCloseTo(burned.maintenance + burned.growth + states[i].structure - before.structure, 12);
    });
    expect(states.at(-1)!.structure).toBeGreaterThan(start.structure);
  });

  /** A bloom that dies back starts afresh at 100 on its spores, which one in the dark never climbs to. */
  const dieBacks = ({ hours }: ReturnType<typeof runFlora>): number =>
    hours.filter(({ state, response: { blooms } }) => state.algae[kind].condition === 100 && blooms.find((bloom) => bloom.kind === kind)!.found.condition < 100).length;
  const logged = ({ hours }: ReturnType<typeof runFlora>): number =>
    hours.flatMap(({ logs }) => logs).filter((log) => log.event === 'algae-died').length;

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
    (hour + 1) % WEEK === 0 ? applyAction(state, { type: 'scrubAlgae' }).state : state;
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
