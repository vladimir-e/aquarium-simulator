import type { SimulationState } from '../../index.js';
import type { Side } from '../bands/bands.js';
import { GAUGES, sayWithUnit } from '../bands/gauges.js';
import { capital } from '../figures.js';
import type { LastHour } from '../run/hour.js';
import { moversOf, trendOf, type Mover } from './balance.js';
import type { End } from './lenses.js';

/** The water's own chemistry answers what moves its CO₂, and moves none by itself. */
const ANSWERS = ['co2-freed', 'co2-bound'];

/** Share of the CO₂ that has to come or go in an hour for pH to follow it by a figure. */
const FOLLOWS = 0.005;

/** Which way the last hour took pH, and who moved the most of the CO₂ that took it there; null where it held. */
function pullOn(hour: LastHour, state: SimulationState): { isRising: boolean; mover: Mover } | null {
  const trend = trendOf('co2', hour, FOLLOWS);
  if (trend === 0) return null;
  const [mover] = moversOf('co2', trend < 0 ? 'drains' : 'feeds', hour, state).filter(({ id }) => !ANSWERS.includes(id!));
  return mover ? { isRising: trend < 0, mover } : null;
}

const PLACE: Record<string, End> = {
  'co2-leaves': ['plants', 'glass'],
  'co2-plants': ['plants', 'glass'],
  'co2-animals': ['animals'],
  'co2-injected': ['diffuser', 'air'],
  'co2-rot': ['bed'],
};

/** A ribbon that carries no figure: how one thing holds another, or moves it. */
export interface PullRibbon {
  id: string;
  from: End;
  to: End;
  bow: number;
  text: string;
  says: string;
  isInk: boolean;
  /** The side it pushes pH to; none for what holds it. */
  pushes: Side | null;
}

/** pH has no stock of its own: carbonate holds it, and whatever moves the CO₂ moves it. */
export function pullsOnPh(hour: LastHour, state: SimulationState): PullRibbon[] {
  const pull = pullOn(hour, state);
  const ph: End = { vessel: 'ph' };
  const held: PullRibbon = { id: 'ph-held', from: { vessel: 'kh' }, to: ph, bow: -0.08, text: 'holds', says: 'pH: carbonate holds it up', isInk: false, pushes: pull ? null : 'high' };
  if (!pull) return [held];
  const { isRising, mover } = pull;
  const place = PLACE[mover.id!] ?? (['air'] as const);
  return [
    held,
    isRising
      ? { id: 'ph-pulled', from: ph, to: place, bow: 0.14, text: 'CO₂ out, pH up', says: `pH: ${mover.who} ${mover.did} CO₂, and it climbs`, isInk: true, pushes: 'high' }
      : { id: 'ph-pulled', from: place, to: ph, bow: -0.14, text: 'CO₂ in, pH down', says: `pH: ${mover.who} ${mover.did} CO₂, and it falls`, isInk: true, pushes: 'low' },
  ];
}

const LEAVING: Record<string, string> = {
  'co2-leaves': '{who} are taking CO₂ out of the water',
  'co2-out': 'CO₂ is leaving through the surface',
};
const COMING: Record<string, string> = {
  'co2-animals': '{who} are breathing CO₂ into the water',
  'co2-plants': '{who} are breathing CO₂ into the water',
  'co2-injected': 'the CO₂ system is putting in more than gets out',
  'co2-rot': 'rot is putting CO₂ into the water',
  'co2-in': 'CO₂ is coming in through the surface',
};

/** Why pH stands out on a side, by what moves its CO₂. */
export function pullOnPhSays(side: Side, hour: LastHour, state: SimulationState): string {
  const pull = pullOn(hour, state);
  if (!pull) {
    const [co2, kh] = (['co2', 'kh'] as const).map((id) => sayWithUnit(id, GAUGES[id].read(state)));
    return side === 'high' ? `CO₂ is holding at ${co2}, too little to pull pH down against a KH of ${kh}.` : `CO₂ is holding at ${co2}, more than a KH of ${kh} can stand up to.`;
  }
  const { isRising, mover } = pull;
  const goes = side === 'high' ? (isRising ? 'pH climbs as it goes' : 'pH is coming back down with it') : isRising ? 'pH is coming back up as it goes' : 'pH falls as it builds';
  const says = (isRising ? LEAVING : COMING)[mover.id!];
  return says ? `${capital(says.replace('{who}', mover.who))}, and ${goes}.` : `${capital(mover.who)} ${mover.did} CO₂, and ${goes}.`;
}
