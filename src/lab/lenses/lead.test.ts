import { describe, expect, it } from 'vitest';
import { getGhMass, getMassFromPpm, type SimulationState } from '../../index.js';
import type { Keeper } from '../../keeper/index.js';
import { edgesOf } from '../bands/bands.js';
import { reached } from '../hands/index.js';
import { lifeOf } from '../hands/keeping.js';
import type { LabTank } from '../terms.js';
import { BUSY, fishOf, labTankOf, tankOf } from '../testing.js';
import { calmLead, leadAtOnce, mendFor, toMend, type Lead } from './lead.js';
import { wrongsOf } from './judging.js';

const WEEKLY: Keeper = { schedule: [{ every: 7, action: { type: 'waterChange', amount: 0.3 } }] };

const leadOf = (tank: LabTank): Lead => leadAtOnce(tank) ?? mendFor(lifeOf(tank), toMend(tank)!) ?? calmLead(tank);
const holding = (state: SimulationState, resources: Partial<SimulationState['resources']>): SimulationState => ({ ...state, resources: { ...state.resources, ...resources } });
const kept = (state: SimulationState, keeper: Keeper = WEEKLY): LabTank => labTankOf(state, { keeper });

const WARM = 25;
const heated = (tapWaterTemperature: number, filter = true): SimulationState =>
  tankOf({ initialTemperature: WARM, roomTemperature: WARM, tapWaterTemperature, filter: { enabled: filter } }, ...fishOf(6, 'neon_tetra'));
/** What a tank reads worst once its lead is done. */
const after = (tank: LabTank, { reach }: Lead): ReturnType<typeof wrongsOf> => wrongsOf(kept(reached(tank.state, reach!)));
const nitriteAt = (state: SimulationState, times: number): SimulationState => holding(state, { nitrite: getMassFromPpm(edgesOf(state).nitrite!.high!.alert * times, state.resources.water) });

describe('what comes first where something is wrong', () => {
  it('is what mends it, opened on its figure', () => {
    const lead = leadOf(kept(nitriteAt(heated(WARM), 3)));
    expect(lead).toMatchObject({ reach: { hand: 'waterChange', settings: { share: 0.3 } }, gauge: 'nitrite', title: 'Change 30% of the water', result: expect.stringMatching(/^nitrite .* to /) });
  });

  const whole = { hand: 'waterChange' as const, settings: { share: 0.3, vacuum: 0 } };

  it('is never an act that mends a watch by taking another figure out of its band', () => {
    const cold = kept(nitriteAt(heated(1), 0.8));
    expect(wrongsOf(cold)).toMatchObject([{ gauge: 'nitrite', severity: 'watch' }]);
    expect(after(cold, { ...calmLead(cold), reach: whole }).map(({ gauge }) => gauge)).toContain('temperature');
    const lead = leadOf(cold);
    if (lead.reach) expect(after(cold, lead).map(({ gauge }) => gauge)).not.toContain('temperature');
    else expect(lead.title).toBe('No quick fix for this');
    const icy = { ...cold, state: { ...cold.state, resources: { ...cold.state.resources, temperature: 5 / 9 * (edgesOf(cold.state).temperature!.low!.watch - 32) + 0.05 } } };
    expect(wrongsOf({ ...icy })).toMatchObject([{ gauge: 'nitrite', severity: 'watch' }]);
    expect(leadOf({ ...icy })).toMatchObject({ reach: null, title: 'No quick fix for this' });
  });

  it('minds every figure with a band, the water’s hardness among them', () => {
    const soft = nitriteAt(heated(WARM), 0.8);
    const hard = edgesOf(soft).gh!.high!;
    const tank = kept({ ...holding(soft, { gh: getGhMass(hard.watch * 0.99, soft.resources.water) }), environment: { ...soft.environment, tapGh: hard.alert * 2 } });
    expect(wrongsOf(tank).map(({ gauge }) => gauge)).toEqual(['nitrite']);
    expect(leadOf(tank)).toMatchObject({ reach: null, title: 'No quick fix for this' });
  });

  it('mends an alert the gentler way where the whole of it would do grave harm', () => {
    const cold = kept(nitriteAt(heated(1), 4));
    expect(after(cold, { ...calmLead(cold), reach: whole }).find(({ gauge }) => gauge === 'temperature')!.far).toBeGreaterThan(0.5);
    const lead = leadOf(cold);
    expect(lead.reach).toMatchObject({ hand: 'waterChange', settings: { share: 0.15 } });
    expect(after(cold, lead).find(({ gauge }) => gauge === 'temperature')?.severity).not.toBe('alert');
  });

  it('is no chore for a figure the chore does not move', () => {
    const cooled = { ...heated(5), environment: { ...heated(5).environment, roomTemperature: 5 } };
    const chilled = kept(holding(cooled, { temperature: 15 }));
    expect(wrongsOf(chilled)[0]).toMatchObject({ gauge: 'temperature', side: 'low' });
    expect(leadOf({ ...chilled, state: { ...chilled.state, equipment: { ...chilled.state.equipment, heater: { ...chilled.state.equipment.heater, enabled: true, targetTemperature: 15 } } } })).toMatchObject({ reach: null, title: 'No quick fix for this' });
  });

  it('is no act that hardly moves it', () => {
    const tap = heated(WARM);
    const barely = kept(nitriteAt(tap, 3), { schedule: [{ every: 7, action: { type: 'waterChange', amount: 0.05 } }] });
    expect(leadOf(barely).reach).toBeNull();
  });

  it('tells what a device brings, not where the figure stands', () => {
    const still = kept(holding(heated(WARM, false), { oxygen: 3 }));
    const { reach, gauge, result } = leadOf(still);
    expect([reach?.hand, gauge]).toEqual(['filter', 'oxygen']);
    expect(result).toMatch(/^oxygen over \d+\.\d, not \d+\.\d mg\/L$/);
    const [is, not] = result.match(/\d+\.\d/g)!.map(Number) as [number, number];
    expect(is).toBeGreaterThan(not);
  });

  it('is the dead while there are any', () => {
    const { state } = BUSY;
    expect(leadOf(kept(holding(heated(WARM), { carrion: state.resources.carrion }))).reach?.hand).toBe('removeBodies');
    expect(leadOf({ ...BUSY, state: { ...state, fish: [], colonies: [], plants: [] } }).reach?.hand).toBe('removeBodies');
  });
});

describe('what comes first where nothing is wrong', () => {
  it('is nothing, and when the keeper next has something to do', () => {
    const calm = kept(heated(WARM));
    expect(wrongsOf(calm)).toEqual([]);
    expect(leadOf(calm)).toEqual({ reach: null, gauge: null, title: 'Nothing to do', result: expect.stringMatching(/^Keeper in \d+ (h|days): 30% water change$/) });
    expect(leadOf(kept(heated(WARM), { schedule: [] })).result).toBe('Nobody else looks after this tank');
  });

  it('is a filter for a tank with nothing in it, and then bottled ammonia until there is some in it', () => {
    expect(leadOf(labTankOf(tankOf({ filter: { enabled: false } }))).reach?.hand).toBe('filter');
    const cycling = tankOf({ filter: { enabled: true, type: 'sponge' } });
    expect(leadOf(labTankOf(cycling)).reach?.hand).toBe('doseAmmonia');
    expect(leadOf(labTankOf(reached(cycling, { hand: 'doseAmmonia', settings: { ppm: 1 } }))).reach).toBeNull();
  });
});
