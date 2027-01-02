import { sum } from './sum.js';

export const KELVIN = 273.15;

/** °C every temperature-paced rate in the engine is quoted at, Add-my-Pet's own. */
export const REFERENCE_TEMPERATURE = 20;

/** `exp(T_A/T₀ − T_A/T)` in kelvin, T₀ given in °C: 1 at T₀, and rising with T without end. */
const rise = (temperature: number, arrheniusTemp: number, from: number): number =>
  Math.exp(arrheniusTemp / (from + KELVIN) - arrheniusTemp / (temperature + KELVIN));

/** The Arrhenius rise on a T_A in kelvin, the pace of what an organism owes: 1 at the reference temperature. */
export function arrheniusFactor(temperature: number, arrheniusTemp: number): number {
  return rise(temperature, arrheniusTemp, REFERENCE_TEMPERATURE);
}

/** A thermal performance curve: Arrhenius temperatures in kelvin, the temperatures they turn at in °C. */
export interface ThermalParams {
  /** T_A: how steeply its rates rise with warmth. */
  arrheniusTemp: number;
  /** T_L: where cold alone inactivates half its supply. */
  lowTemp: number;
  /** T_H: where heat alone inactivates half its supply. */
  highTemp: number;
  /** T_AL */
  lowArrheniusTemp: number;
  /** T_AH */
  highArrheniusTemp: number;
}

/** Share of its supply enzymes that cold and heat leave active, 0–1. */
function activeShare(temperature: number, p: ThermalParams): number {
  const cold = rise(p.lowTemp, p.lowArrheniusTemp, temperature);
  const heat = rise(temperature, p.highArrheniusTemp, p.highTemp);
  return 1 / (1 + cold + heat);
}

/**
 * Sharpe–Schoolfield in DEB's form, the pace of what an organism takes in: the
 * Arrhenius rise times the share of its enzymes still active, so it all but
 * keeps up with upkeep inside its band and never outruns it.
 */
export function thermalPerformance(temperature: number, p: ThermalParams): number {
  return arrheniusFactor(temperature, p.arrheniusTemp) * activeShare(temperature, p);
}

/** The paces an organism lives at in water this warm. */
export interface ThermalPace {
  /** τ: of what it mobilises and owes, 1 at the reference temperature. */
  tau: number;
  /** Of what it takes in, repairs and develops at: τ inside its band, less past either edge. */
  supply: number;
}

export const thermalPace = (temperature: number, p: ThermalParams): ThermalPace => ({
  tau: arrheniusFactor(temperature, p.arrheniusTemp),
  supply: thermalPerformance(temperature, p),
});

/** Share of its supply an organism has lost at either edge of its band; past an edge supply falls away from cost. */
export const BAND_EDGE_LOSS = 0.1;

// The low end of what DEB fits carry: half of supply to a tenth of it within 4 °C of cold and 2 °C of heat.
const LOW_ARRHENIUS = 50_000;
const HIGH_ARRHENIUS = 100_000;

/** The curve of an organism that lives in `[low, high]` °C: T_L and T_H stand outside its band, where cold and heat together have cost it `BAND_EDGE_LOSS` at each edge. */
export function bandThermal(arrheniusTemp: number, [low, high]: readonly [number, number]): ThermalParams {
  const lossOdds = BAND_EDGE_LOSS / (1 - BAND_EDGE_LOSS);
  const coldAtHigh = rise(low, LOW_ARRHENIUS, high);
  const heatAtLow = rise(low, HIGH_ARRHENIUS, high);
  const both = 1 - coldAtHigh * heatAtLow;
  const halfway = (edge: number, steepness: number, odds: number): number =>
    1 / (1 / (edge + KELVIN) + Math.log(odds) / steepness) - KELVIN;
  return {
    arrheniusTemp,
    lowTemp: halfway(low, -LOW_ARRHENIUS, (lossOdds * (1 - heatAtLow)) / both),
    highTemp: halfway(high, HIGH_ARRHENIUS, (lossOdds * (1 - coldAtHigh)) / both),
    lowArrheniusTemp: LOW_ARRHENIUS,
    highArrheniusTemp: HIGH_ARRHENIUS,
  };
}

/** Share of a stock a first-order draw at `rate` per hour takes over the hour: `1 − e^−rate`. */
export function hourlyDraw(rate: number): number {
  return -Math.expm1(-rate);
}

/** Shares of a stock several first-order draws running on it together take over the hour: `1 − e^−Σk`, split in proportion to each `k`. */
export function hourlyDraws(rates: readonly number[]): number[] {
  const total = sum(rates);
  const drawn = hourlyDraw(total);
  return rates.map((rate) => (total > 0 ? (drawn * rate) / total : 0));
}

/** Share of a steady inflow over the hour that the same draw takes before the hour ends. */
export function hourlyInflowDraw(rate: number): number {
  return 1 - meanOfExp(-rate);
}

/** The mean of `e^{xt}` over t from 0 to 1: `(e^x − 1)/x`, and 1 at x = 0. */
export function meanOfExp(x: number): number {
  return x === 0 ? 1 : Math.expm1(x) / x;
}

/**
 * Substrate scaling for biological rates — `[S] / (K + [S])`, the Monod curve.
 *
 * Full rate while the substrate is plentiful, half rate at `K`, and nothing at
 * all once it is gone. Every process quotes its own half-saturation constant.
 *
 * Read at the start of a tick the factor tapers a draw but does not bound it:
 * a stock that must never be overdrawn is drawn through `monodUptake`, which
 * reads the curve where the tick ends.
 *
 * The empty-substrate guard comes first, which matters to the counterfactual
 * runs that take the term out with `K = 0`: those read 1 at every concentration
 * except exactly none, where they read 0 like everything else.
 */
export function monodFactor(concentration: number, halfSaturation: number): number {
  if (concentration <= 0) return 0;
  return concentration / (halfSaturation + concentration);
}

/**
 * What a Monod consumer draws from a stock over one tick, with the curve read
 * at the stock the tick ends on: the root of
 * `uptake = capacity × monodFactor(stock − uptake, halfSaturation)`.
 *
 * Read at the start instead, a colony with more throughput than the stock's
 * half-saturation mass empties the pool every tick and a concentration it
 * should hold at hundredths of a ppm reads zero. Read at the end, the uptake
 * never exceeds either the stock or the capacity, at any tick length, and the
 * stock a steady state leaves behind is the one the continuous curve gives.
 *
 * Both amounts share a unit, so `halfSaturation` here is a mass — the
 * concentration constant times the volume it is dissolved in.
 */
export function monodUptake(stock: number, capacity: number, halfSaturation: number): number {
  if (stock <= 0 || capacity <= 0) return 0;
  const b = halfSaturation + stock + capacity;
  const root = (2 * capacity * stock) / (b + Math.sqrt(Math.max(0, b * b - 4 * capacity * stock)));
  return Math.min(stock, capacity, root);
}

const ROOT_TOLERANCE = 1e-12;
const ROOT_STEPS = 100;

/**
 * What several Monod consumers draw from one stock over one tick, each on its
 * own curve read at the level they leave together: `monodUptake` for more than
 * one, and exactly it where one draws alone. One that saturates on a trace, its
 * half-saturation 0, is served first and in full, as `monodUptake` has it, and
 * where several such ask more than the stock holds they share it by capacity.
 */
export function monodUptakes(stock: number, capacities: readonly number[], halfSaturations: readonly number[]): number[] {
  let sated = 0;
  let curved = 0;
  let total = 0;
  let sharpest = Infinity;
  for (let i = 0; i < capacities.length; i++) {
    const capacity = capacities[i]!;
    if (capacity <= 0) continue;
    if (halfSaturations[i]! <= 0) sated += capacity;
    else {
      curved++;
      total += capacity;
      sharpest = Math.min(sharpest, halfSaturations[i]!);
    }
  }
  const served = stock <= 0 || sated <= 0 ? 0 : Math.min(1, stock / sated);
  const rest = Math.max(0, stock - served * sated);
  const left = curved > 1 ? levelLeft(rest, total, sharpest, capacities, halfSaturations) : 0;
  return capacities.map((capacity, i) => {
    const half = halfSaturations[i]!;
    if (capacity <= 0) return 0;
    if (half <= 0) return capacity * served;
    return curved > 1 ? capacity * monodFactor(left, half) : monodUptake(rest, capacity, half);
  });
}

/**
 * The level the consumers with a curve leave of a stock: the root of what is left
 * plus what is drawn at it. That rises ever more slowly with the level, so Newton's
 * steps climb to the root from below. They open where one consumer of every
 * capacity on the `sharpest` curve would leave the stock, which is under it, and
 * on it where the curves are alike or one kind draws next to nothing.
 */
function levelLeft(
  stock: number,
  total: number,
  sharpest: number,
  capacities: readonly number[],
  halfSaturations: readonly number[]
): number {
  let left = stock - monodUptake(stock, total, sharpest);
  for (let step = 0; step < ROOT_STEPS; step++) {
    let short = stock - left;
    let slope = 1;
    for (let i = 0; i < capacities.length; i++) {
      const capacity = capacities[i]!;
      const half = halfSaturations[i]!;
      if (capacity <= 0 || half <= 0) continue;
      const reach = half + left;
      short -= (capacity * left) / reach;
      slope += (capacity * half) / (reach * reach);
    }
    if (Math.abs(short) <= stock * ROOT_TOLERANCE) break;
    left = Math.max(0, left + short / slope);
  }
  return left;
}

/**
 * The stock several consumers leave over one tick, each drawing on it with
 * its own curve read where the tick ends, the way `monodUptake` reads one:
 * the root of `left = stock − draw(left)`, `draw` their total at that level.
 *
 * Every draw has to rise with the stock, take nothing from an empty one, and
 * run continuous down to it. Then the stock less the draw at any level lies
 * across the root from that level, so each reading bounds the root on both
 * sides. A draw that jumps at zero — a Monod curve at K = 0 — has no root once
 * it asks more than the stock holds, and the search lands on the empty stock,
 * where nobody draws anything.
 *
 * The search steps by secant while the bracket closes fast and halves it when
 * it doesn't, and returns its lower edge, where the draws never sum past the
 * stock. It opens at `from`: nearer the root, fewer steps.
 */
export function stockLeft(stock: number, draw: (left: number) => number, from = stock): number {
  let low = 0;
  let high = stock;
  let probe = Math.min(from, stock);
  let last: { probe: number; excess: number } | null = null;
  for (let step = 0; step < ROOT_STEPS && high - low > stock * ROOT_TOLERANCE; step++) {
    const width = high - low;
    const excess = stock - probe - draw(probe);
    const mirror = probe + excess;
    if (excess >= 0) {
      low = probe;
      high = Math.min(high, mirror);
    } else {
      high = probe;
      low = Math.max(low, mirror);
    }
    const secant =
      last === null || last.excess === excess
        ? mirror
        : probe - (excess * (probe - last.probe)) / (excess - last.excess);
    last = { probe, excess };
    probe = high - low <= width / 2 && secant >= low && secant <= high ? secant : (low + high) / 2;
  }
  return low;
}

/** How closely the level an hour ends at has to match the level it ran on, as a share of `of`. */
const SETTLED = 1e-5;

/** A level, in the stock's own unit, too low to tell from none. */
const NOTHING_LEFT = 1e-9;

/**
 * The hour that ends on the level it ran on: `run` is the whole hour with
 * every draw on a stock read at one level, `left` the level it leaves. The
 * search opens at `from` and follows the hour's own answer, by secant, halving
 * its bracket when that stalls. The two match to a share `of` the level, or of
 * the flow through it where that is what the hour is wanted for.
 *
 * Every draw has to run continuous in the level and take nothing from an empty
 * stock. Then there is always such an hour, and none returned leaves less than
 * nothing.
 */
export function consistentHour<T>(
  from: number,
  run: (level: number) => T,
  left: (hour: T) => number,
  of: (level: number) => number = (level) => level
): T {
  let low = 0;
  let high = Infinity;
  let under: T | null = null;
  let probe = Math.max(0, from);
  let last: { probe: number; excess: number } | null = null;
  const closed = (): boolean => high <= NOTHING_LEFT || (high < Infinity && high - low <= ROOT_TOLERANCE * high);
  for (let step = 0; step < ROOT_STEPS && !closed(); step++) {
    const width = high - low;
    const hour = run(probe);
    const end = left(hour);
    const excess = end - probe;
    if (Math.abs(excess) <= SETTLED * of(probe)) return hour;
    if (excess > 0) {
      low = probe;
      under = hour;
    } else high = probe;

    const secant =
      last === null || last.excess === excess ? end : probe - (excess * (probe - last.probe)) / (excess - last.excess);
    last = { probe, excess };
    if (high === Infinity) probe = secant > low ? secant : end;
    else probe = high - low <= width / 2 && secant > low && secant < high ? secant : (low + high) / 2;
  }
  return under ?? run(0);
}

/**
 * The level a solute settles at inside a place the tank's water passes through
 * at `flow` L/h, standing at `level` outside and drawn on at `draw` mg/h
 * within: where what the flow brings, less what it carries back out, pays the
 * draw. Water that never moves runs out.
 */
export function levelInside(level: number, flow: number, draw: (inside: number) => number, from = level): number {
  return flow > 0 ? stockLeft(level, (inside) => draw(inside) / flow, from) : 0;
}

/** Where an increasing `f` crosses zero between `lo` and `hi`, by halving. */
export function risingRoot(f: (x: number) => number, lo: number, hi: number): number {
  for (let step = 0; step < ROOT_STEPS && hi - lo > ROOT_TOLERANCE * Math.max(Math.abs(lo), Math.abs(hi)); step++) {
    const mid = (lo + hi) / 2;
    if (f(mid) < 0) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Irradiance scaling for photosynthesis — `tanh(I / Ik)`, the Jassby–Platt
 * photosynthesis–irradiance curve.
 *
 * `Ik` is the saturating irradiance, where the leaf already runs at 76 % of its
 * maximum. Below it the response is close to linear — twice the light, nearly
 * twice the rate; above it the curve flattens hard, so a brighter fixture stops
 * buying anything.
 *
 * Not Monod, though the shapes rhyme: light is not a stock anything can
 * overdraw, so the curve comes from the leaf rather than from the pool. Why
 * that distinction picks this curve is in the docs portal, Light § Saturation.
 */
export function lightSaturationFactor(par: number, saturationIrradiance: number): number {
  if (par <= 0) return 0;
  if (saturationIrradiance <= 0) return 1;
  return Math.tanh(par / saturationIrradiance);
}
