/**
 * Nitrogen cycle - biological conversion of ammonia to nitrite to nitrate.
 *
 * Two stages, on the ammonia rot and the fish mint, both in mg:
 * 1. Ammonia → Nitrite, by the ammonia oxidisers (AOB)
 * 2. Nitrite → Nitrate, by the nitrite oxidisers (NOB) and by the comammox themselves
 *
 * Two kinds of ammonia oxidiser share the first. Nitrosomonas grow fast on
 * plentiful ammonia and hand every milligram of nitrite on. Comammox grow slowly,
 * live on a trace, and run the second stage on their own cells as well, on their
 * own nitrite curve: most of what they make they finish themselves. Which of them
 * holds a tank is settled by those curves on the ammonia it stands at.
 *
 * Storage model: Nitrogen compounds stored as mass (mg).
 * Concentration (ppm) derived as mass/water where a reading needs one.
 *
 * Stoichiometry: N-mass is conserved across the chain (same number of
 * nitrogen atoms before and after). Compound mass grows with molecular
 * weight: NH3 (17.03) → NO2⁻ (46.01) → NO3⁻ (62.00). So 1 mg NH3
 * oxidised yields 2.702 mg NO2⁻, and 1 mg NO2⁻ oxidised yields 1.348 mg
 * NO3⁻. Equivalently, 0.823 mg of elemental N passes through each step.
 *
 * Both oxidations are aerobic, and pay for themselves in oxygen: 4.57 mg of
 * O2 per mg of nitrogen carried the whole way, three quarters of it spent on
 * the first step. The cells breathe a little more to stay alive, fed or not.
 * The colonies are as oxygen-limited as they are temperature-limited, NOB the
 * more sensitive of the two, which is why a tank short of oxygen stands nitrite
 * while its ammonia still falls. Free NH₃ holds NOB back as well, which is why
 * an overdosed cycle sticks on nitrite, and nitrous acid holds back both, NOB first.
 *
 * Each kind is three populations of one model — on the open surfaces, in the
 * bed and on the filter media — each living on what the tank's water delivers
 * to it: across a boundary layer, through the porewater, or on the filter's
 * flow, whose oxygen they share with the debris rotting among them.
 */

import type { Conditions } from '../conditions.js';
import type { SimulationState } from '../state.js';
import { nitrousAcidPpm, unionizedAmmoniaFraction } from '../core/acid-base.js';
import { getPh } from '../core/carbonate.js';
import {
  alkalinityMoved,
  MW_NH3,
  NH3_TO_NO2_MASS_RATIO,
  NO2_TO_NO3_MASS_RATIO,
  O2_PER_NH3_OXIDIZED,
  O2_PER_NO2_OXIDIZED,
  PROTONS_PER_N,
} from '../core/chemistry.js';
import { moved, type Effect } from '../core/effects.js';
import { consistentHour, levelInside, monodUptakes, stockLeft } from '../core/kinetics.js';
import { sum } from '../core/sum.js';
import {
  AMMONIA_OXIDISERS,
  COLONY_KEYS,
  getPpm,
  guildIn,
  HABITATS,
  KINDS,
  mapHabitats,
  mapNitrifiers,
  mapOxidisers,
  type AmmoniaOxidiser,
  type Colonies,
  type Guild,
  type Habitat,
  type Nitrifier,
} from '../resources/index.js';
import { debrisBreath, openRot, rotIn, type Pools, type Rot } from './decomposition.js';
import {
  besideAcid,
  besideAmmonia,
  nitrifierOxygenFactor,
  nitrifierPace,
  secondStep,
  survivalOxygenFactor,
  totalAmmoniaHalfSaturation,
  type Inhibitors,
} from './nitrifier-pace.js';
import { accessibleShare, colonyQuarters, type OpenQuarters, type Quarters } from './nitrifier-quarters.js';
import { BACTERIA_DEATH_RATE, BACTERIA_OXYGEN_DEMAND, BACTERIA_PROCESSING_RATE, NITRIFIER_TRAITS } from './nitrifiers.js';

/**
 * mg of O₂ an hour a colony breathes to stay alive, at no shortage of it: the
 * cells its maintenance decay costs it, burned.
 */
function colonyUpkeep(population: number, temperature: number): number {
  return population * BACTERIA_DEATH_RATE * nitrifierPace(temperature).tau * BACTERIA_OXYGEN_DEMAND;
}

/**
 * The most substrate, in mg, a colony can put through in one tick — population ×
 * the throughput of a bacterium × how fast this temperature lets it
 * work, at no shortage of oxygen.
 * What a colony actually oxidises is a Monod share of this, set by how much
 * substrate the water holds.
 *
 * A property of the cells and the water they sit in, not of the tank's size:
 * the same colony clears the same mass in 10 L as in 1000 L, which is what
 * makes a ppm reading fall with volume the way it does in a real tank.
 */
function colonyMaximum(kind: Nitrifier, population: number, temperature: number): number {
  return population * BACTERIA_PROCESSING_RATE * NITRIFIER_TRAITS[kind].throughput * nitrifierPace(temperature).supply;
}

/** Every kind that draws on the nitrite: NOB, and the ammonia oxidiser that finishes its own. */
const NITRITE_OXIDISERS = ['nob', 'comammox'] as const;
type NitriteOxidiser = (typeof NITRITE_OXIDISERS)[number];

/** ppm of what each guild oxidises: total ammonia, and nitrite. */
type Substrates = Record<Guild, number>;

/** What every habitat's hour runs in, whatever ammonia and nitrite the tank stands at. */
interface HourWater {
  /** Share of the total ammonia standing as NH₃. */
  freeShare: number;
  /**
   * ppm of HNO₂ the hour opened on: read off the nitrite NOB leave, it would have
   * them clear more the less there was, and the hour could end on two levels.
   */
  nitrousAcid: number;
  ph: number;
}

/** One habitat's colonies as the hour finds them. */
interface Crew {
  /** mg an hour each kind could oxidise, at no shortage of oxygen and beside nothing that slows it. */
  maxima: Record<Nitrifier, number>;
  /** mg of O₂ an hour each guild breathes to stay alive. */
  upkeep: Record<Guild, number>;
}

/** A crew in the water reaching it, its `maxima` what each could oxidise in water this acid. */
interface Vigour extends Crew {
  /** L/h */
  flow: number;
  /** mg of its substrate the flow brings an hour at which each runs at half rate. */
  ammoniaHalves: Record<AmmoniaOxidiser, number>;
  nitriteHalves: Record<NitriteOxidiser, number>;
  /** mg of O₂ an hour what rots beside them breathes, at this many mg/L inside. */
  rot: (inside: number) => number;
}

/** What a habitat's colonies do in an hour at one level of the oxygen inside. */
interface Work {
  /** mg each kind could put through on that oxygen, beside what slows it: ammonia, and NOB's nitrite. */
  capacity: Record<Nitrifier, number>;
  /** mg of that each took. */
  used: Record<Nitrifier, number>;
  /** mg of NH₃ the ammonia oxidisers took together. */
  ammonia: number;
  /** mg of NO₂⁻ cleared. */
  nitrite: number;
  /** mg of that each kind cleared. */
  cleared: Record<NitriteOxidiser, number>;
  /** mg of O₂ breathed: on the ammonia oxidisers' first step and their upkeep, on the comammox's second, and on NOB's work and theirs. */
  oxygen: Record<'aob' | NitriteOxidiser, number>;
  /** Free NH₃ inside, ppm. */
  freeAmmonia: number;
}

/** What one habitat's colonies do in an hour. */
interface HabitatHour {
  work: Work;
  /** mg/L of O₂ inside. */
  inside: number;
  inhibitors: Inhibitors;
}

const STILL: Work = {
  capacity: mapNitrifiers(() => 0),
  used: mapNitrifiers(() => 0),
  ammonia: 0,
  nitrite: 0,
  cleared: { comammox: 0, nob: 0 },
  oxygen: { aob: 0, comammox: 0, nob: 0 },
  freeAmmonia: 0,
};

/** What each of these kinds draws of one stock, on its own curve, and what they draw together. */
function drawnBy<K extends Nitrifier>(
  kinds: readonly K[],
  stock: number,
  capacity: Readonly<Record<K, number>>,
  halves: Readonly<Record<K, number>>
): { by: Record<K, number>; total: number } {
  const drawn = monodUptakes(stock, kinds.map((kind) => capacity[kind]), kinds.map((kind) => halves[kind]));
  const by = {} as Record<K, number>;
  kinds.forEach((kind, i) => (by[kind] = drawn[i]!));
  return { by, total: sum(drawn) };
}

/**
 * The colonies at one level of oxygen inside, `inside` mg/L. The ammonia oxidisers
 * share the ammonia on the level they leave together, and NOB meet the nitrite made
 * beside them before it washes out.
 */
function workAt({ flow, maxima, ammoniaHalves, nitriteHalves, upkeep }: Vigour, tank: Substrates, inside: number, freeShare: number): Work {
  const oxidising = mapOxidisers((kind) => maxima[kind] * nitrifierOxygenFactor(kind, inside));
  const { by: oxidised, total: ammonia } = drawnBy(AMMONIA_OXIDISERS, tank.aob * flow, oxidising, ammoniaHalves);
  const freeAmmonia = (tank.aob - ammonia / flow) * freeShare;
  const nob = maxima.nob * nitrifierOxygenFactor('nob', inside) * besideAmmonia('nob', freeAmmonia);
  // The comammox's second step runs on the same cells as their first and so at the same pace.
  const { by: cleared, total: nitrite } = drawnBy(
    NITRITE_OXIDISERS,
    tank.nob * flow + ammonia * NH3_TO_NO2_MASS_RATIO,
    { nob, comammox: oxidising.comammox * secondStep('comammox') },
    nitriteHalves
  );
  const alive = survivalOxygenFactor(inside);
  return {
    capacity: { ...oxidising, nob },
    used: { ...oxidised, nob: cleared.nob },
    ammonia,
    nitrite,
    cleared,
    oxygen: {
      aob: ammonia * O2_PER_NH3_OXIDIZED + upkeep.aob * alive,
      comammox: cleared.comammox * O2_PER_NO2_OXIDIZED,
      nob: cleared.nob * O2_PER_NO2_OXIDIZED + upkeep.nob * alive,
    },
    freeAmmonia,
  };
}

/**
 * A habitat's hour in a tank standing at these levels. Oxygen, ammonia and
 * nitrite each balance inside where the flow pays what the colonies take, and of
 * the oxygen what rots beside them. The colonies' upkeep draws on the oxygen
 * whatever they are fed, so the level inside runs down to none with the flow, and
 * a habitat no water reaches is the end of that. The search for that level opens
 * at `from`.
 */
function habitatHour(
  vigour: Vigour,
  tank: Substrates,
  oxygen: number,
  { freeShare, nitrousAcid, ph }: HourWater,
  from: number
): HabitatHour {
  if (vigour.flow <= 0) return { work: STILL, inside: 0, inhibitors: { freeAmmonia: 0, nitrousAcid, ph } };
  const inside = levelInside(
    oxygen,
    vigour.flow,
    (level) => {
      const { oxygen: breathed } = workAt(vigour, tank, level, freeShare);
      return breathed.aob + breathed.comammox + breathed.nob + vigour.rot(level);
    },
    from
  );
  const work = workAt(vigour, tank, inside, freeShare);
  return { work, inside, inhibitors: { freeAmmonia: work.freeAmmonia, nitrousAcid, ph } };
}

export interface NitrifierWater {
  /** mg */
  ammonia: number;
  /** mg */
  nitrite: number;
  /** L */
  water: number;
  temperature: number;
  ph: number;
}

export interface Nitrified {
  /** mg NH₃ */
  ammoniaConsumed: number;
  /** mg NO₂⁻ */
  nitriteProduced: number;
  /** mg NO₂⁻, what both the ammonia oxidisers and the nitrite oxidisers took */
  nitriteConsumed: number;
  /** The colonies of each habitat apart: what they took of the ammonia, the nitrite and the oxygen. */
  taken: Record<Habitat, Pick<Work, 'ammonia' | 'cleared' | 'oxygen'>>;
  /** mg/L of O₂ where each colony sits, and what rots beside it. */
  oxygen: Record<Habitat, number>;
  /** What slowed each colony where it sits. */
  inhibitors: Record<Habitat, Inhibitors>;
  /** mg each colony could have put through on the oxygen it had, beside those inhibitors. */
  capacity: Record<Nitrifier, Record<Habitat, number>>;
  /** Share of that capacity each colony used. */
  utilization: Record<Nitrifier, Record<Habitat, number>>;
}

const restful = (): number => 0;

/** What every habitat's hour comes to together. */
const acrossHabitats = (hour: Record<Habitat, HabitatHour>, of: 'ammonia' | 'nitrite'): number =>
  hour.surface.work[of] + hour.bed.work[of] + hour.media.work[of];

/**
 * The habitats' hour at the ammonia and the nitrite it leaves in the tank, so
 * together they never take more than the water holds. The two are solved as
 * one: the guilds share each habitat's oxygen, and NOB feed on what the ammonia
 * oxidisers make.
 * Each search opens where the last one ended.
 */
function balancedHour(
  ammonia: number,
  nitrite: number,
  water: number,
  hourAt: (tank: Substrates) => Record<Habitat, HabitatHour>
): Record<Habitat, HabitatHour> {
  let ammoniaLeft = ammonia;
  const atNitrite = (nob: number): Record<Habitat, HabitatHour> => {
    ammoniaLeft = stockLeft(ammonia, (left) => acrossHabitats(hourAt({ aob: left / water, nob }), 'ammonia'), ammoniaLeft);
    return hourAt({ aob: ammoniaLeft / water, nob });
  };
  const everyAtom = ammonia * NH3_TO_NO2_MASS_RATIO;
  const nitriteLeft = stockLeft(nitrite + everyAtom, (left) => {
    const hour = atNitrite(left / water);
    return everyAtom - acrossHabitats(hour, 'ammonia') * NH3_TO_NO2_MASS_RATIO + acrossHabitats(hour, 'nitrite');
  });
  return atNitrite(nitriteLeft / water);
}

/** The nitrifiers of a tank ready for its hour, up to the flow its filter runs at. */
export interface OpenNitrifiers {
  /** L */
  water: number;
  temperature: number;
  colonies: Colonies;
  quarters: OpenQuarters;
  crews: Record<Habitat, Crew>;
}

/** Those nitrifiers with their filter running. */
export interface Nitrifiers extends OpenNitrifiers {
  quarters: Record<Habitat, Quarters>;
}

const guildOf = (kind: Nitrifier): Guild => (kind === 'nob' ? 'nob' : 'aob');

/** What these colonies could do in these quarters, in this much water this warm. */
export function openNitrifiers(
  { water, temperature }: Pick<NitrifierWater, 'water' | 'temperature'>,
  colonies: Colonies,
  quarters: OpenQuarters
): OpenNitrifiers {
  const crews = mapHabitats((habitat): Crew => {
    const working = (kind: Nitrifier): number =>
      colonies[COLONY_KEYS[habitat][kind]] * accessibleShare(guildIn(colonies, guildOf(kind), habitat), quarters[habitat].ceiling);
    const upkeep = (guild: Guild): number => colonyUpkeep(sum(KINDS[guild].map(working)), temperature);
    return {
      maxima: mapNitrifiers((kind) => colonyMaximum(kind, working(kind), temperature)),
      upkeep: { aob: upkeep('aob'), nob: upkeep('nob') },
    };
  });
  return { water, temperature, colonies, quarters, crews };
}

/**
 * The hour's two oxidations on water the hour leaves at `oxygen` mg/L: the
 * ammonia oxidisers on the ammonia there is, NOB on the nitrite there is and what
 * they make of it.
 *
 * Capacity is a Monod maximum on substrate as well as on oxygen, so a mature
 * colony holds a trace rather than none, and a pulse stands until the colony
 * has worked it down. Ammonia oxidisers take free NH₃, but the ammonium around it refills it
 * as fast as it is drawn, so they draw on the whole pool. Nothing is oxidised
 * in a tank with no water. `rotting` is what rots on the media with them: the mg
 * of O₂ an hour it breathes, at this many mg/L inside.
 */
export function nitrifyAt(
  { water, temperature, quarters, crews }: Nitrifiers,
  { ammonia, nitrite, ph }: Pick<NitrifierWater, 'ammonia' | 'nitrite' | 'ph'>,
  oxygen: number,
  rotting: (inside: number) => number = restful
): Nitrified {
  const hourWater: HourWater = {
    freeShare: unionizedAmmoniaFraction(ph, temperature),
    nitrousAcid: nitrousAcidPpm({ nitrite, water, temperature, ph }),
    ph,
  };
  const ammoniaHalves = mapOxidisers((kind) => totalAmmoniaHalfSaturation(kind, ph, temperature));
  const vigour = mapHabitats((habitat): Vigour => {
    const { maxima, upkeep } = crews[habitat];
    const { flow } = quarters[habitat];
    return {
      upkeep,
      flow,
      maxima: mapNitrifiers((kind) => maxima[kind] * besideAcid(kind, hourWater)),
      ammoniaHalves: mapOxidisers((kind) => ammoniaHalves[kind] * flow),
      nitriteHalves: { comammox: NITRIFIER_TRAITS.comammox.nitriteHalfSaturation * flow, nob: NITRIFIER_TRAITS.nob.halfSaturation * flow },
      rot: habitat === 'media' ? rotting : restful,
    };
  });
  const inside = mapHabitats(() => oxygen);
  const hourIn = (habitat: Habitat, tank: Substrates): HabitatHour => {
    const hour = habitatHour(vigour[habitat], tank, oxygen, hourWater, inside[habitat]);
    inside[habitat] = hour.inside;
    return hour;
  };
  const hourAt = (tank: Substrates): Record<Habitat, HabitatHour> => mapHabitats((habitat) => hourIn(habitat, tank));
  const hour = water > 0 ? balancedHour(ammonia, nitrite, water, hourAt) : hourAt({ aob: 0, nob: 0 });

  const ammoniaConsumed = acrossHabitats(hour, 'ammonia');
  return {
    ammoniaConsumed,
    nitriteProduced: ammoniaConsumed * NH3_TO_NO2_MASS_RATIO,
    nitriteConsumed: acrossHabitats(hour, 'nitrite'),
    taken: mapHabitats((habitat) => {
      const { ammonia, cleared, oxygen } = hour[habitat].work;
      return { ammonia, cleared, oxygen };
    }),
    oxygen: mapHabitats((habitat) => hour[habitat].inside),
    inhibitors: mapHabitats((habitat) => hour[habitat].inhibitors),
    capacity: mapNitrifiers((kind) => mapHabitats((habitat) => hour[habitat].work.capacity[kind])),
    utilization: mapNitrifiers((kind) =>
      mapHabitats((habitat) => {
        const { capacity, used } = hour[habitat].work;
        return capacity[kind] > 0 ? used[kind] / capacity[kind] : 0;
      })
    ),
  };
}

/** The nitrifiers, their filter running at this many L/h. */
export const onFilterFlow = (opened: OpenNitrifiers, flow: number): Nitrifiers => ({
  ...opened,
  quarters: { ...opened.quarters, media: { ...opened.quarters.media, flow } },
});

/** The nitrifiers on a tank's `pools`, sharing the media's oxygen with the rot there. */
export const nitrifyPools = (opened: OpenNitrifiers, rot: Rot, { resources, equipment }: Pools, oxygen: number): Nitrified =>
  nitrifyAt(
    onFilterFlow(opened, rot.filterFlow),
    { ammonia: resources.ammonia, nitrite: resources.nitrite, ph: getPh(resources) },
    oxygen,
    debrisBreath(rot, equipment.filter.debris)
  );

/** The nitrifiers' hour on a whole tank as it stands. */
export const nitrifyTank = (state: SimulationState, conditions: Pick<Conditions, 'surface' | 'flow'>, oxygen: number): Nitrified =>
  nitrifyPools(openNitrifiers(state.resources, state.resources, colonyQuarters(state, conditions)), rotIn(openRot(state, conditions), state), state, oxygen);

/**
 * The hour of the tank's nitrifiers once its ammonia has come to rest: `load` mg
 * of it arriving each hour, and standing at the level where they take just that.
 * They have to be able to, or it never does.
 */
export function nitrifyAtRest(
  state: SimulationState,
  conditions: Pick<Conditions, 'surface' | 'flow'>,
  load: number,
  oxygen: number
): Nitrified {
  const { resources, equipment } = state;
  const opened = openNitrifiers(resources, resources, colonyQuarters(state, conditions));
  const rot = rotIn(openRot(state, conditions), state);
  return consistentHour(
    0,
    (standing) => ({
      standing,
      ...nitrifyPools(opened, rot, { resources: { ...resources, ammonia: standing + load }, equipment }, oxygen),
    }),
    ({ standing, ammoniaConsumed }) => standing + load - ammoniaConsumed,
    () => load
  );
}

/** What an hour's oxidising takes from `water` litres and leaves in them. */
export const oxidation = ({ taken }: Pick<Nitrified, 'taken'>, water: number): Effect[] =>
  HABITATS.flatMap((habitat) => {
    const { ammonia, cleared, oxygen } = taken[habitat];
    const aob = { cause: 'nitrogen-cycle-aob', part: habitat } as const;
    return [
      ...moved('ammonia', -ammonia, aob),
      ...moved('nitrite', ammonia * NH3_TO_NO2_MASS_RATIO, aob),
      ...moved('oxygen', -getPpm(oxygen.aob, water), aob),
      ...moved('kh', alkalinityMoved(ammonia / MW_NH3, PROTONS_PER_N.nitrify), aob),
      ...NITRITE_OXIDISERS.flatMap((kind) => {
        const by = { cause: `nitrogen-cycle-${kind}`, part: habitat } as const;
        return [
          ...moved('nitrite', -cleared[kind], by),
          ...moved('nitrate', cleared[kind] * NO2_TO_NO3_MASS_RATIO, by),
          ...moved('oxygen', -getPpm(oxygen[kind], water), by),
        ];
      }),
    ];
  });
