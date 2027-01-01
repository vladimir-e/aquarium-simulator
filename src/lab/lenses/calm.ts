import { HEALTHY_CONDITION, headCount, isColonySpecies, isPowered, toFahrenheit, type SimulationState } from '../../index.js';
import { READINGS } from '../../readings/index.js';
import { GAUGES, say, sayEdge, sayEdgeWithUnit, sayWithUnit, type GaugeId, type Reads } from '../bands/gauges.js';
import { surroundingsOf } from '../bands/surroundings.js';
import { drawingOf, type Species } from '../draw/catalogue.js';
import { DAY, hourName, listed } from '../figures.js';
import { lacksPower } from '../hands/devices.js';
import { lampLit } from '../scene/scene.js';
import type { LabTank } from '../terms.js';
import { bothWays, moversOf } from './movers.js';
import { conditionsOf, judgeOf, tollsOf } from './condition.js';
import type { Finding } from './finding.js';
import type { LensId } from './lenses.js';
import { recordOf, standingOf } from './standing.js';
import { notableCost, sayToll, sufferers } from './tolls.js';

type Told = Pick<Finding, 'chip' | 'sentence' | 'lines'>;

const said = (sentence: string, ...lines: (string | null)[]): Told => ({ chip: 'In band', sentence, lines: lines.filter((line) => line !== null) });

/** The least and the most a figure stood at in the day behind a tank. */
function dayOfIt({ state, history }: LabTank, id: GaugeId): { least: { value: number; tick: number }; most: { value: number; tick: number } } {
  const read = recordOf(id, history);
  const values = [
    { value: GAUGES[id].read(state)!, tick: state.tick },
    ...history.ticks.flatMap((tick, sample) => {
      const value = tick > state.tick - DAY ? read(sample) : null;
      return value === null ? [] : [{ value, tick }];
    }),
  ];
  return { least: values.reduce((a, b) => (b.value < a.value ? b : a)), most: values.reduce((a, b) => (b.value > a.value ? b : a)) };
}

const BEDS = { none: 'floor', sand: 'sand', gravel: 'gravel', aqua_soil: 'soil' } as const;

/** Nitrate a planted tank has next to none of, ppm. */
const STARVED = 1;

const KEEPS_UP: Record<string, string> = {
  'ammonia-filter': 'The filter is keeping up',
  'ammonia-glass': 'Bacteria on the glass are keeping up',
  'ammonia-bed': 'Bacteria in the bed are keeping up',
  'ammonia-plants': 'The plants take the ammonia first',
};

function cycle(tank: LabTank): Told {
  const { state, hour } = tank;
  const { reads, edges } = standingOf(tank);
  const [taker] = hour ? moversOf('ammonia', 'drains', hour, state) : [];
  const at = (id: 'ammonia' | 'nitrite'): string => sayWithUnit(id, reads[id]);
  const upTo = (id: GaugeId): string | null => {
    const edge = edges[id]?.high;
    return edge ? sayEdgeWithUnit(id, edge.watch) : null;
  };
  const [ammonia, nitrite, nitrate] = [upTo('ammonia'), upTo('nitrite'), upTo('nitrate')];
  const stand = !ammonia || !nitrite ? `Ammonia is at ${at('ammonia')} and nitrite at ${at('nitrite')}.` : ammonia === nitrite ? `Ammonia is at ${at('ammonia')} and nitrite at ${at('nitrite')}. Both are safe up to ${ammonia}.` : `Ammonia is at ${at('ammonia')}, safe up to ${ammonia}. Nitrite is at ${at('nitrite')}, safe up to ${nitrite}.`;
  const isStarved = reads.nitrate !== null && reads.nitrate < STARVED;
  return said(
    KEEPS_UP[taker?.id ?? ''] ?? 'Nothing is standing in the water',
    stand,
    isStarved ? (state.plants.length > 0 ? `Nitrate is down to ${sayWithUnit('nitrate', reads.nitrate)}, next to nothing for the plants to eat.` : null) : `Nitrate is at ${sayWithUnit('nitrate', reads.nitrate)}.${nitrate ? ` Change water before it reaches ${nitrate}.` : ''}`
  );
}

/** mg/L of oxygen with room to spare for a bad night. */
const PLENTY = 7.5;

function breath(tank: LabTank): Told {
  const { state, hour } = tank;
  const { reads } = standingOf(tank);
  const oxygen = reads.oxygen;
  if (oxygen === null) return said('There is no water to breathe');
  const { least } = dayOfIt(tank, 'oxygen');
  return said(
    `${oxygen >= PLENTY ? 'Plenty of oxygen' : 'Enough oxygen'}, ${sayWithUnit('oxygen', oxygen)}`,
    hour && bothWays('oxygen', hour, state),
    least.tick === state.tick ? null : `The lowest it got in the last day was ${sayWithUnit('oxygen', least.value)}, at ${hourName(least.tick % DAY)}.`
  );
}

/** How far pH may move in a day and be said to hold. */
const PH_HOLDS = 0.3;

function buffer(tank: LabTank): Told {
  const { reads } = standingOf(tank);
  if (reads.ph === null) return said('There is no water to test');
  const { least, most } = dayOfIt(tank, 'ph');
  const swings = most.value - least.value > PH_HOLDS;
  return said(
    swings ? `pH swings between ${say('ph', least.value)} and ${say('ph', most.value)}` : `pH holds at ${say('ph', reads.ph)}`,
    `CO₂ pulls it down and carbonate holds it up. Right now that is ${sayWithUnit('co2', reads.co2)} against ${sayWithUnit('kh', reads.kh)}.`,
    swings ? `It is ${say('ph', reads.ph)} now. Nothing here minds the swing.` : null
  );
}

/** °F the water may move in a day and be said to be steady. */
const STEADY = 1;

function water(tank: LabTank): Told {
  const { state, hour } = tank;
  const { reads, edges } = standingOf(tank);
  const { least, most } = dayOfIt(tank, 'temperature');
  const { heater } = state.equipment;
  const { low, high } = edges.temperature ?? {};
  const now = reads.temperature!;
  const [isSteady, dipped] = [most.value - least.value < STEADY, now - least.value > STEADY];
  return said(
    isSteady ? `Steady at ${sayWithUnit('temperature', now)}` : dipped ? `Back up at ${sayWithUnit('temperature', now)}` : `The water is at ${sayWithUnit('temperature', now)}`,
    dipped ? `It dipped to ${sayWithUnit('temperature', least.value)} at ${hourName(least.tick % DAY)}.` : null,
    isPowered(heater) ? hour && bothWays('temperature', hour, state) : `${lacksPower(state, 'heater') ? 'The heater has no power' : 'No heater here'}: the water follows the room, at ${toFahrenheit(state.environment.roomTemperature).toFixed(0)} °F.`,
    low && high ? `${low.who ? 'Everyone here is' : 'It is'} fine from ${sayEdge('temperature', low.watch)} to ${sayEdgeWithUnit('temperature', high.watch)}.` : null,
  );
}

const FOODS = ['phosphate', 'potassium', 'iron'] as const;

function light(tank: LabTank): Told {
  const { state } = tank;
  const { light: lamp, substrate } = state.equipment;
  const { reads } = standingOf(tank);
  const bed = BEDS[substrate.type];
  const isLit = lampLit(state);
  const best = Math.max(0, ...state.lightByHour);
  const [reach, under] = [surroundingsOf(state).light.floor.par, READINGS.floor_par.read(state)];
  const taken = Math.round(100 * (1 - reach / lamp.par));
  const gone = FOODS.filter((id) => Number(say(id, reads[id])) === 0).map((id) => GAUGES[id].name.toLowerCase());
  const food = `Phosphate is at ${say('phosphate', reads.phosphate)}, potassium at ${say('potassium', reads.potassium)} and iron at ${sayWithUnit('iron', reads.iron)}.`;
  const sentence = lacksPower(state, 'light') ? 'The lamp has no power' : !lamp.enabled ? 'No lamp is burning' : isLit ? `${reach.toFixed(0)} of the lamp’s ${lamp.par} PAR reach the ${bed}` : `The lamp is off until ${hourName(lamp.schedule.startHour)}`;
  return said(
    sentence,
    isLit
      ? `Water takes ${taken}% on the way down.${state.plants.length > 0 ? ` Leaves shade ${Math.round(100 * (1 - under / reach))}% of the rest, so the ${bed} under them gets ${under.toFixed(0)}.` : ''}`
      : isPowered(lamp) && best > 0
        ? `It burns ${lamp.schedule.duration} hours a day, and ${best.toFixed(0)} of its ${lamp.par} PAR reach the ${bed}.`
        : null,
    state.plants.length === 0 ? null : gone.length > 0 ? `There is no ${gone.length > 1 ? `${gone.slice(0, -1).join(', ')} or ${gone.at(-1)}` : gone[0]} left in the water. The plants live on what they have stored.` : food
  );
}

/** Everyone in a tank and how they do, in one sentence. */
function everyone({ fish, plants, colonies }: SimulationState, reads: Reads): string {
  const crews = colonies.map((colony) => `${Math.round(headCount(colony))} ${drawingOf(colony.species).many}`);
  const animals = [...(fish.length > 0 ? [fish.length === 1 ? `One ${drawingOf(fish[0]!.species).one}` : `${fish.length} fish`] : []), ...crews];
  const who = animals.length > 0 ? listed(animals.slice(0, 2)) : plants.length === 1 ? `One ${drawingOf(plants[0]!.species).one}` : `${plants.length} plants`;
  const least = Math.min(...(animals.length > 0 ? [reads.weakestFish, reads.crawlerCondition] : [reads.weakestPlant]).filter((value) => value !== null));
  const isOne = who.startsWith('One ') && animals.length <= 1;
  if (least >= HEALTHY_CONDITION) return `${who}, ${isOne ? '' : 'all '}in good health`;
  return `${who}, ${isOne ? '' : 'the weakest '}at ${least.toFixed(0)}%`;
}

function life(tank: LabTank): Told {
  const { state } = tank;
  const { reads } = standingOf(tank);
  const held = [...new Set([...state.fish, ...state.colonies, ...state.plants].map(({ species }): Species => species))];
  const [dearest] = held
    .flatMap((species) => {
      const toll = judgeOf(tank, species)?.toll;
      const cost = toll && notableCost(toll);
      return cost && cost.by !== 'age' ? [{ species, toll, points: cost.points }] : [];
    })
    .sort((a, b) => b.points - a.points);
  const isThriving = [reads.weakestFish, reads.crawlerCondition, reads.weakestPlant].every((value) => value === null || value >= HEALTHY_CONDITION);
  const isUnharmed = held.flatMap((species) => tollsOf(tank, species)).every((toll) => toll && !notableCost(toll));
  const why = dearest ? sayToll(dearest.toll, ...sufferers(dearest.species, isColonySpecies(dearest.species) ? Infinity : conditionsOf(state, dearest.species).length)) : isUnharmed ? 'Nothing in the water is harming them.' : null;
  const fed = reads.fishFed === null ? null : `The fish are well fed, with their reserves ${say('fishFed', reads.fishFed)}% full.`;
  return { ...said(everyone(state, reads), why, reads.fishFed !== null && reads.fishFed >= 80 ? fed : null), chip: isThriving ? 'Thriving' : 'In band' };
}

function nobody({ state: { equipment }, history }: LabTank, hasLost: boolean): Told {
  const isNew = (history.ticks[0] ?? 0) <= DAY && Object.keys(history.alive).length === 0;
  const next = isPowered(equipment.filter)
    ? 'Its bacteria are what fish need first. Give them ammonia until they clear it in a day.'
    : 'Start with the filter. Its bacteria need a few weeks before the first fish.';
  return { chip: 'Empty', sentence: `Nobody lives here${isNew ? ' yet' : hasLost ? ' any more' : ''}`, lines: [isNew ? next : 'Add fish or plants, and what they need decides what is safe here.'] };
}

const TELLS: Record<LensId, (tank: LabTank) => Told> = { cycle, breath, buffer, water, light, life };

/** What a tank with nothing wrong is told by: everyone who lives in it, or what one lens reads. */
export function calm(tank: LabTank, lens: LensId | null): Told & Pick<Finding, 'lens'> {
  const { isEmpty, lost } = standingOf(tank);
  if (isEmpty) return { lens: null, ...nobody(tank, lost.length > 0) };
  return { lens, ...TELLS[lens ?? 'life'](tank) };
}
