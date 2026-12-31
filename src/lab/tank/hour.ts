import { DEFAULT_CONFIG, runHour, type SimulationState, type VitalityResult } from '../../index.js';
import { openKeeper, type Keeper } from '../../keeper/index.js';
import { ledger, passHour, type Ledger, type LedgerRow, type LedgerStock, type PassedHour } from '../../readings/index.js';
import type { Species } from '../draw/catalogue.js';

/** Every stock with a ledger but the bacteria, which grow by the day. */
export const STOCKS = [
  'temperature',
  'water',
  'oxygen',
  'co2',
  'ammonia',
  'nitrite',
  'nitrate',
  'phosphate',
  'potassium',
  'iron',
  'kh',
  'gh',
  'food',
  'waste',
  'carrion',
  'mulm',
  'debris',
] as const satisfies readonly LedgerStock[];

export type Stock = (typeof STOCKS)[number];

/** The hour a tank last went through, by what it moved. A tank has one, and the next takes its place. */
export interface LastHour {
  /** The tick it ended at. */
  tick: number;
  ledgers: Record<Stock, Ledger>;
  /** The species with one among them under full condition that lost some in it. */
  falling: Species[];
  tolls: Tolls;
}

/** What the hour took from one species' condition and what it gave back, in points by the day, of whichever of them fared worst. */
export interface Toll {
  /** By the engine's own names, largest first. */
  costs: { by: string; perDay: number }[];
  earns: number;
}

export type Tolls = Partial<Record<Species, Toll>>;

const DAY = 24;

function tollsOf(opened: SimulationState): Tolls {
  const { livestock, flora } = runHour(opened, DEFAULT_CONFIG);
  const all: [Species, VitalityResult][] = [
    ...opened.fish.map(({ species }, i): [Species, VitalityResult] => [species, livestock.vitalities[i]!]),
    ...opened.colonies.map(({ species }, i): [Species, VitalityResult] => [species, livestock.colonies[i]!.vitality]),
    ...opened.plants.map(({ species }, i): [Species, VitalityResult] => [species, flora.vitalities[i]!]),
  ];
  const worst = new Map<Species, VitalityResult['breakdown']>();
  for (const [species, { breakdown }] of all) if (breakdown.net < (worst.get(species)?.net ?? Infinity)) worst.set(species, breakdown);
  return Object.fromEntries(
    [...worst].map(([species, { stressors, benefitRate, healed }]): [Species, Toll] => [
      species,
      {
        costs: stressors
          .filter(({ amount }) => amount > 0)
          .map(({ key, amount }) => ({ by: key, perDay: amount * DAY }))
          .sort((a, b) => b.perDay - a.perDay),
        earns: (benefitRate + healed) * DAY,
      },
    ])
  );
}

/** Points of condition an hour that show as a tenth of one by the day. Less is standing still. */
const FALLS = 0.05 / DAY;
/** What still reads as whole. */
const WHOLE = 99.5;

function fallingIn({ before, after }: PassedHour): Species[] {
  const conditions = ({ fish, plants, colonies }: SimulationState): [string, Species, number][] => [
    ...fish.map(({ id, species, health }): [string, Species, number] => [id, species, health]),
    ...plants.map(({ id, species, condition }): [string, Species, number] => [id, species, condition]),
    ...colonies.map(({ species, condition }): [string, Species, number] => [species, species, condition]),
  ];
  const was = new Map(conditions(before).map(([id, , condition]) => [id, condition]));
  return [...new Set(conditions(after).flatMap(([id, species, condition]) => (condition < WHOLE && (was.get(id) ?? 0) - condition > FALLS ? [species] : [])))];
}

const ledgersOf = (passed: PassedHour): LastHour['ledgers'] => Object.fromEntries(STOCKS.map((stock) => [stock, ledger(stock, passed)])) as LastHour['ledgers'];

/** The hour that opens from a tank, its keeper seeing to it first. */
export function hourFrom(state: SimulationState, keeper: Keeper): LastHour {
  const passed = passHour(state, DEFAULT_CONFIG, openKeeper(state, keeper, DEFAULT_CONFIG));
  return { tick: passed.after.tick, ledgers: ledgersOf(passed), falling: fallingIn(passed), tolls: tollsOf(passed.opened) };
}

/** The cause of what a hand did, beside the keeper's own. */
export const HAND = 'hand';

const signed = ({ feeds, drains }: Pick<Ledger, 'feeds' | 'drains'>, cause: string): number => {
  const amount = (rows: LedgerRow[]): number => rows.find((row) => row.cause === cause)?.amount ?? 0;
  return amount(feeds) - amount(drains);
};

/** The hour with what a hand then did to the tank it left, so that it ends on the tank as it stands. */
export function handedOn(hour: LastHour, before: SimulationState, after: SimulationState): LastHour {
  const { nutrients } = before.equipment.substrate;
  const acts = ledgersOf({ before, opened: after, transfers: [], bed: { met: nutrients, left: nutrients }, after });
  const joined = STOCKS.map((stock): [Stock, Ledger] => {
    const [was, act] = [hour.ledgers[stock], acts[stock]];
    const amount = signed(was, HAND) + signed(act, 'keeper');
    const side = (rows: LedgerRow[], sign: 1 | -1): LedgerRow[] =>
      [...rows.filter(({ cause }) => cause !== HAND), ...(sign * amount > 0 ? [{ cause: HAND, amount: Math.abs(amount) }] : [])].sort((a, b) => b.amount - a.amount);
    return [stock, { ...was, after: act.after, feeds: side(was.feeds, 1), drains: side(was.drains, -1) }];
  });
  return { ...hour, ledgers: Object.fromEntries(joined) as LastHour['ledgers'] };
}
