import { describe, expect, it } from 'vitest';
import { applyAction, getGhMass, getMassFromPpm, type SimulationState } from '../../index.js';
import type { Keeper } from '../../keeper/index.js';
import { edgesOf } from '../bands/bands.js';
import { reached } from '../hands/index.js';
import { stop } from '../sweep.js';
import { handled } from '../tank/tank.js';
import type { LabTank } from '../terms.js';
import { fishOf, labTankOf, setTo, tableFor, tankOf } from '../testing.js';
import { endangers, type Row } from './advice.js';
import { calmLead, leadAtOnce, leadOf as leadFrom, type Lead } from './lead.js';
import { wrongsOf } from './judging.js';
import { standingOf } from './standing.js';

const WEEKLY: Keeper = { schedule: [{ every: 7, action: { type: 'waterChange', amount: 0.3 } }] };

const leadOf = (tank: LabTank): Lead => leadAtOnce(tank) ?? (standingOf(tank).isEmpty ? calmLead(tank) : leadFrom(tank, tableFor(tank)));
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

  const wholeOf = (tank: LabTank): Row => tableFor(tank).rows.find(({ reach: { hand, settings } }) => hand === 'waterChange' && (settings as { share: number }).share === 0.3)!;

  it('is never an act that brings another figure into danger for one that is in none', () => {
    const cold = kept(nitriteAt(heated(1), 0.8));
    expect(wrongsOf(cold)).toMatchObject([{ gauge: 'nitrite', severity: 'watch' }]);
    expect(endangers(wholeOf(cold))).toBe(true);
    const { reach } = leadOf(cold);
    expect(reach === null || !endangers(tableFor(cold).rows.find((row) => row.reach === reach)!)).toBe(true);
  });

  it('counts the cost of a change in every figure with a band, the water’s hardness among them', () => {
    const soft = nitriteAt(heated(WARM), 0.8);
    const hard = edgesOf(soft).gh!.high!;
    const tank = kept({ ...holding(soft, { gh: getGhMass(hard.watch * 0.99, soft.resources.water) }), environment: { ...soft.environment, tapGh: hard.alert * 2 } });
    expect(wrongsOf(tank).map(({ gauge }) => gauge)).toEqual(['nitrite']);
    expect(wholeOf(tank).cost).toMatchObject({ says: expect.stringMatching(/^GH climbs to /) });
  });

  it('mends an alert the gentler way where the whole of it would bring something else into danger', () => {
    const cold = kept(nitriteAt(heated(1), 4));
    expect(endangers(wholeOf(cold))).toBe(true);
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

  it('tells what a device set another way brings, not where the figure stands', () => {
    const cooling = kept(tankOf({ initialTemperature: WARM, roomTemperature: 8, filter: { enabled: true }, heater: { enabled: true, targetTemperature: 12, wattage: 300 } }, ...fishOf(6, 'neon_tetra')));
    expect(wrongsOf(cooling)).toEqual([]);
    const lead = leadOf(cooling);
    expect(lead).toMatchObject({ reach: { hand: 'heater' }, title: expect.stringMatching(/^Set the heater to /) });
    expect(lead.result).toMatch(/^(temperature over \d+, not \d+ °F|neon tetras at \d+ condition, not \d+)$/);
    const [is, not] = lead.result.match(/\d+/g)!.map(Number) as [number, number];
    expect(is).toBeGreaterThan(not);
  });

  it('is a device the tank never had where danger wants one, and that device once it has been stopped, or its power back once it is out', () => {
    const crowd = Array.from({ length: 6 }, () => ({ type: 'addFish', species: 'angelfish', size: 60 }) as const);
    const dense = tankOf({ initialTemperature: 28, roomTemperature: 28, filter: { enabled: false } }, ...crowd);
    const stuffed = kept(holding(dense, { food: { ...dense.resources.food, grams: 12, carbon: 5 } }));
    const lead = leadOf(stuffed);
    expect(tableFor(stuffed).rows.find(({ reach }) => reach === lead.reach)).toMatchObject({ starts: 'new', title: expect.stringMatching(/^Fit an? /) });
    const stopped = stop(setTo(stuffed, 'filter', { enabled: true }), 'filter');
    expect(leadOf(stopped)).toMatchObject({ reach: { hand: 'filter' }, title: expect.stringMatching(/^Start the filter/) });
    const running = setTo(stuffed, 'filter', { enabled: true });
    const out = { ...running, state: applyAction(running.state, { type: 'cutPower', device: 'filter', hours: 48 }).state };
    expect(leadOf(out)).toMatchObject({ reach: { hand: 'filter' }, title: 'Restore power to the filter' });
  });

  it('is nothing for a figure that comes right by itself, and that is said', () => {
    const still = kept(holding(heated(WARM), { oxygen: 3 }));
    expect(wrongsOf(still)[0]).toMatchObject({ gauge: 'oxygen', severity: 'alert' });
    expect(leadOf(still)).toMatchObject({ reach: null, title: 'It comes right by itself' });
  });

  it('is the dead while there are any', () => {
    const { food: body } = tankOf({}, { type: 'feed', amount: 1 }).resources;
    const tank = kept(holding(nitriteAt(heated(WARM), 0.8), { carrion: body }));
    expect(wrongsOf(tank).map(({ gauge }) => gauge)).toEqual(expect.arrayContaining(['bodies', 'nitrite']));
    expect(leadOf(tank).reach?.hand).toBe('removeBodies');
    expect(leadOf({ ...tank, state: { ...tank.state, fish: [] } }).reach?.hand).toBe('removeBodies');
  });
});

describe('what comes first where nothing is wrong', () => {
  it('is nothing, and when the keeper next has something to do', () => {
    const calm = kept(heated(WARM));
    expect(wrongsOf(calm)).toEqual([]);
    expect(leadOf(calm)).toEqual({ reach: null, gauge: null, title: 'Nothing to do', result: expect.stringMatching(/^Keeper in \d+ (h|days): 30% water change$/) });
    expect(leadOf(kept(heated(WARM), { schedule: [] })).result).toBe('Nobody else looks after this tank');
  });

  it('is fitting a filter to a tank that never had one, the filter it has where that was stopped, and then bottled ammonia until there is some in it', () => {
    expect(leadOf(labTankOf(tankOf({ filter: { enabled: false } })))).toMatchObject({ reach: { hand: 'filter' }, gauge: 'flow', title: 'Fit a filter' });
    const stopped = stop(labTankOf(tankOf({ filter: { enabled: true } })), 'filter');
    for (const tank of [stopped, handled(stopped, { hand: 'size', settings: { gallons: 75 } })]) expect(leadOf(tank)).toMatchObject({ reach: { hand: 'filter' }, title: 'Start the filter' });
    const cycling = tankOf({ filter: { enabled: true, type: 'sponge' } });
    expect(leadOf(labTankOf(cycling)).reach?.hand).toBe('doseAmmonia');
    expect(leadOf(labTankOf(reached(cycling, { hand: 'doseAmmonia', settings: { ppm: 1 } }))).reach).toBeNull();
  });
});
