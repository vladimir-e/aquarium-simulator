import type { FishSpecies, HardscapeType, SimulationState } from '../../simulation/index.js';
import { nitrogenCycleDefaults } from '../../simulation/config/index.js';
import { COLONY_KEYS, HABITATS } from '../../simulation/resources/index.js';
import { BLOOM_COVERAGE_LINE } from '../../simulation/alerts/bloom.js';
import type { Schedule } from '../../keeper/index.js';
import {
  COMMUNITY,
  NANO_SHRIMP,
  OVERCROWDED,
  change,
  daily,
  dose,
  feed,
  fish,
  heated,
  injected,
  lit,
  plant,
  ration,
  scape,
  scrub,
  topOff,
  trim,
  weekly,
  type Recipe,
} from '../../presets/authoring.js';
import { BETTA_NANO, breedingPair, GUPPY_PAIR, HOT, LONG_DAYS_PLANTED, LONG_DAYS_SPARSE, LOW_FLOW, OLD_TANK, SNAIL_BOOM, cycled } from '../scenarios/recipes.js';
import { overfed, setup, type Setup } from '../scenarios/setups.js';
import type { Life, Moment } from './life.js';
import { first, fixed, hasFallen, lastMonth, levelsOff, on, percent, says, story, uncut, withDay, without, type Story } from './telling.js';

/** A 20 gal like the low-flow tank with a tap or a scape of its own, `life` days in and kept by `schedule` from there. */
const plainTank = (id: string, tank: Partial<Recipe['tank']>, days: number, schedule: Schedule): Setup => ({
  ...setup(id, id, { ...LOW_FLOW, id, tank: { ...LOW_FLOW.tank, tankCapacity: 75, ...tank }, life: days === 0 ? [] : cycled(days), age: days }),
  keeper: { schedule },
});

/** The same tank planted on its first day. */
const plantedTank = (id: string, tank: Partial<Recipe['tank']>, plants: Schedule, days: number, schedule: Schedule): Setup => {
  const { recipe, ...kept } = plainTank(id, tank, days, schedule);
  return { ...kept, recipe: { ...recipe, life: [...plants, ...recipe.life] } };
};

/** A ppm of ammonia into a tank in one go, once a filter made over on day 1 has settled. */
const SPILL = { on: 30, action: { type: 'doseAmmonia', ppm: 1 } } as const;

/** The classic beginner's: a 10 gal kit stocked at an inch of fish a gallon, all of them on the first evening. */
const NEW_TANK: Setup = {
  ...setup('new-tank', '10 gal on a sponge filter, filled today, six guppies in this evening', { ...LOW_FLOW, id: 'new-tank', tank: { ...LOW_FLOW.tank, tankCapacity: 38 }, life: [], age: 0 }),
  keeper: { schedule: [...fish(1, 'guppy', 6, { sex: 'male' }), weekly(change(0.25)), scrub, topOff, feed()] },
};

const TETRAS = 10;
/** Ten neons in on the first evening and no water changed after, in soft water that keeps to their pH. */
const tetrasIn = (id: string, days: number): Setup =>
  plainTank(id, { tapKh: 3 }, days, [...fish(1, 'neon_tetra', TETRAS, { sex: 'female' }), scrub, topOff, feed()]);

const GUPPIES = 6;
/** Neons and guppies in a cycled tank on a tap of this much KH, its GH within both their ranges. */
const mixedOn = (tapKh: number): Setup =>
  plainTank(`tap-kh-${tapKh}`, { tapKh, tapGh: 8 }, 42, [
    ...fish(1, 'neon_tetra', TETRAS, { sex: 'female' }),
    ...fish(1, 'guppy', GUPPIES, { sex: 'male' }),
    weekly(change(0.25)),
    scrub,
    topOff,
    feed(),
  ]);

/** A fishless cycle on four times the bottled ammonia one is run on every week, and this besides. */
const overdosed = (id: string, tapKh: number, ...besides: Schedule): Setup =>
  plainTank(id, { tapKh }, 0, [weekly({ type: 'doseAmmonia', ppm: 4 }), topOff, ...besides]);

const scapedWith = (...pieces: HardscapeType[]): Setup =>
  plainTank(`scaped-${pieces[0] ?? 'bare'}`, { tapKh: 1, tapGh: 2, hardscape: scape(...pieces) }, 0, [weekly(change(0.25)), topOff]);

/** A pair of egg-layers alone in a planted 30 gal on a tap of this much KH. */
const eggLayers = (species: FishSpecies, tapKh: number): Setup => {
  const pair = breedingPair(`${species}-pair`, species);
  return setup(pair.id, 'a pair left alone with their eggs', { ...pair, tank: { ...pair.tank, tapKh } });
};

const crowd = setup('overcrowded', 'the overcrowded preset', OVERCROWDED);
const community = setup('community', 'the community preset', COMMUNITY);
const betta = setup('betta-nano', '5 gal nano, one betta', BETTA_NANO);
const snails = setup('snail-boom', 'ten bladder snails just in with small fish', SNAIL_BOOM);
/** The same tank under a keeper who puts in what the fish eat and no more. */
const careful: Setup = {
  ...snails,
  keeper: { ...snails.keeper, schedule: snails.keeper.schedule.map((entry) => (entry.action.type === 'feed' ? ration : entry)) },
};

/** Every fish in the tank has come to the end of its life: the engine finds it dead of old age within the hour. */
const oldAge = (tank: SimulationState): SimulationState => ({ ...tank, fish: tank.fish.map((f) => ({ ...f, survivalDraw: 1 })) });

const airPumped = (tank: SimulationState): SimulationState => ({
  ...tank,
  equipment: { ...tank.equipment, airPump: { ...tank.equipment.airPump, enabled: true } },
});

/** Its comammox gone, and in their place, where they sat, the Nitrosomonas that oxidise as much ammonia at full pace. */
const onStartersAlone = (tank: SimulationState): SimulationState => {
  const resources = { ...tank.resources };
  for (const habitat of HABITATS) {
    const { nitrosomonas, comammox } = COLONY_KEYS[habitat];
    resources[nitrosomonas] += (resources[comammox] * nitrogenCycleDefaults.comammox.throughput) / nitrogenCycleDefaults.nitrosomonas.throughput;
    resources[comammox] = 0;
  }
  return { ...tank, resources };
};

const inCoolRoom = (tank: SimulationState): SimulationState => ({ ...tank, environment: { ...tank.environment, roomTemperature: 25 } });

const SCHOOL = { neon_tetra: 10, corydoras: 5, guppy: 6 } as const;
const SCHOOLED = Object.keys(SCHOOL) as (keyof typeof SCHOOL)[];
/** The three of them just into a cycled 20 gal, its heater set at 25 °C in a room of this many. */
const heatedTank = (id: string, roomTemperature: number, watts: number): Setup => {
  const { recipe, ...kept } = plainTank(id, { roomTemperature, heater: heated(25, watts) }, 42, [weekly(change(0.25)), scrub, topOff, feed()]);
  const stocked = SCHOOLED.flatMap((species) => fish(43, species, SCHOOL[species], { sex: 'male' }));
  return { ...kept, recipe: { ...recipe, life: [...recipe.life, ...stocked], age: 43 } };
};
/** The evening the heater goes wrong. */
const FAILS = 3;
const coldRoom = heatedTank('cold-room', 15, 150);
const heaterOff = (hours?: number): Setup => withDay(coldRoom, { on: FAILS, action: { type: 'switchOff', device: 'heater', ...(hours && { hours }) } });

const warmRoom = heatedTank('warm-room', 22, 200);
/** Its thermostat's contacts have welded shut: it heats whatever the water stands at. */
const stuckOn = (tank: SimulationState): SimulationState => ({
  ...tank,
  equipment: { ...tank.equipment, heater: { ...tank.equipment.heater, targetTemperature: 100 } },
});

const jungle = uncut(setup('long-days-planted', 'a planted floor nobody cuts', LONG_DAYS_PLANTED));
const cooked = setup('hot', 'a planted community in a 90 °F room', HOT);

/** Tufts of monte carlo set a few centimetres apart over soil, and never cut. */
const freshCarpet = plainTank(
  'fresh-carpet',
  {
    tankCapacity: 60,
    filter: { enabled: true, type: 'canister' },
    light: lit(110, 8),
    co2Generator: injected(1, 8),
    autoDoser: { enabled: true, doseAmountMl: 1, startHour: 10 },
    substrate: { type: 'aqua_soil' },
  },
  0,
  [...plant(1, 'monte_carlo', 18, 30), weekly(change(0.5, 0)), scrub, topOff]
);

const covers = (tank: Life, ...days: readonly number[]): string => days.map((day) => `${tank.at('cover', day).toFixed(2)} on day ${day}`).join(', ');

/** One sword straight from the shop into bare gravel, and nothing given it but light and top-offs. */
const unfedSword = plainTank('unfed-sword', { light: lit(60, 8) }, 0, [...plant(1, 'amazon_sword', 1), topOff]);

const SLOW_GROWERS: Schedule = [...plant(1, 'java_fern', 2), ...plant(1, 'anubias', 2)];
/** Ferns and anubias under an ordinary light and no fish, their leaves wiped each week or never. */
const slowGrowers = (id: string, ...wiped: Schedule): Setup =>
  plantedTank(id, { light: lit(60, 10) }, SLOW_GROWERS, 42, [weekly(change(0.25)), topOff, dose(2), ...wiped]);

const allSorts = plantedTank(
  'all-sorts',
  { light: lit(80, 8), co2Generator: injected(1, 8), substrate: { type: 'aqua_soil' } },
  [...plant(1, 'monte_carlo', 4), ...plant(1, 'amazon_sword', 1), ...SLOW_GROWERS],
  14,
  [weekly(change(0.25)), scrub, topOff, dose(2)]
);
const PLANTS = ['monte_carlo', 'amazon_sword', 'java_fern', 'anubias'] as const;

const neglected = setup('old-tank', 'soft tap, changed 10 % a month', OLD_TANK);
const RESCUE_DAY = 300;
const OUTAGE = { on: 10, days: 4 };
const BACK_ON = OUTAGE.on + OUTAGE.days + 1;

/** A keeper nets out the dead on the evening of day 1. */
const NETTED = { on: 1, action: { type: 'removeBodies' } } as const;

const oneNeonDead = (tank: SimulationState): SimulationState => {
  const old = tank.fish.find(({ species }) => species === 'neon_tetra');
  return { ...tank, fish: tank.fish.map((f) => (f === old ? { ...f, survivalDraw: 1 } : f)) };
};

const RINSE_DAY = 40;
const RINSE = { type: 'filterClean', water: 'tank' } as const;
const wellFed = overfed(3, community);
/** The filter off four days, the water kept airy by a pump. */
const stoppedAired: Setup = withDay({ ...wellFed, befalls: airPumped }, { on: OUTAGE.on, action: { type: 'switchOff', device: 'filter', hours: OUTAGE.days * 24 } });

const fishOver = (type: 'gravel' | 'aqua_soil'): Setup =>
  setup(`fish-over-${type}`, 'fish and no plants, a quarter changed a week', { ...LOW_FLOW, id: `fish-over-${type}`, tank: { ...LOW_FLOW.tank, substrate: { type } } });

/** A gravel tank with no filter and far too much food in it, so its water runs out of oxygen. */
const airless = (id: string, ...first: Schedule): Setup =>
  plainTank(id, { filter: { enabled: false } }, 0, [...first, ...[1, 4, 7, 10].map((on) => ({ on, action: { type: 'feed', amount: 10 } }) as const), topOff]);

const WINDOW = lit(150, 12);
const LAMP = lit(40, 8);
/** A 20 gal filled today with six guppies in this evening, in the light it stands in, fed so many pinches a day. */
const freshUnder = (id: string, light: typeof WINDOW, fed: number, ...planting: Schedule): Setup =>
  plainTank(id, { light, filter: { enabled: true, type: 'hob' } }, 0, [
    ...planting,
    ...fish(1, 'guppy', GUPPIES, { sex: 'male' }),
    weekly(change(0.25)),
    scrub,
    topOff,
    feed(fed),
  ]);
const THICKET: Schedule = [...plant(1, 'amazon_sword', 2), ...plant(1, 'dwarf_hairgrass', 4), dose(2), ...trim];

const RUSHED = 6;
const NANO = { tankCapacity: 19, filter: { enabled: true, type: 'sponge' } } as const;
const BIG = { tankCapacity: 285, filter: { enabled: true, type: 'canister' } } as const;
/** Six of a species into it the evening it is filled. */
const rushed = (id: string, tank: Partial<Recipe['tank']>, species: FishSpecies): Setup =>
  plainTank(id, tank, 0, [...fish(1, species, RUSHED, { sex: 'male' }), weekly(change(0.25)), scrub, topOff, feed()]);
const inColdRoom = (id: string, tank: Partial<Recipe['tank']>, watts: number): Setup =>
  withDay(plainTank(id, { ...tank, roomTemperature: 15, heater: heated(25, watts) }, 0, [topOff]), { on: FAILS, action: { type: 'switchOff', device: 'heater' } });

const LEFTOVERS = 10;
/** That many grams of food let lie in a tank with nothing to eat it. */
const leftToRot = (id: string, temperature: number): Setup =>
  plainTank(id, { initialTemperature: temperature, roomTemperature: temperature, heater: { enabled: false } }, 0, [{ on: 1, action: { type: 'feed', amount: LEFTOVERS } }, topOff]);

const FRESH_SOIL = { substrate: { type: 'aqua_soil' } } as const;
const neonsFrom = (day: number): Schedule => [...fish(day, 'neon_tetra', TETRAS, { sex: 'female' }), { ...feed(), from: day }, topOff];
const SOIL_WAIT = 43;

export const STORIES: readonly Story[] = [
  story({
    id: 'new-tank-cycles',
    tells: 'A new tank cycles',
    days: 90,
    seeds: 5,
    tanks: { tank: NEW_TANK },
    check: ({ tank }) => {
      const [ammonia, nitrite] = [tank.peak('tan'), tank.peak('no2')];
      const [nh3, no2] = [tank.peak('nh3', 80), tank.peak('no2', 80)];
      const [before, after] = [tank.at('no3', ammonia.day), tank.at('no3', 90)];
      return [
        says('ammonia peaks, then falls', hasFallen(ammonia, tank.at('tan', 90)), `total ${on(ammonia, 2, 'ppm')}, ${tank.at('tan', 90).toFixed(2)} on day 90`),
        says('nitrite peaks after it, then falls', nitrite.day > ammonia.day && hasFallen(nitrite, tank.at('no2', 90)), `${on(nitrite, 2, 'ppm')}, ${tank.at('no2', 90).toFixed(2)} on day 90`),
        says('nitrate rises', after > before + 1, `${before.toFixed(1)} → ${after.toFixed(1)} ppm`),
        says(
          'both toxins end under their alert lines',
          nh3.value < tank.lines.ammonia && no2.value < tank.lines.nitrite,
          `last ten days: free NH₃ to ${nh3.value.toFixed(3)} of ${tank.lines.ammonia.toFixed(3)}, NO₂ to ${no2.value.toFixed(2)} of ${tank.lines.nitrite.toFixed(2)}`
        ),
      ];
    },
  }),
  story({
    id: 'starters-give-way',
    tells: 'A new tank is started by one kind of ammonia oxidiser and kept by another, which hands on less nitrite',
    days: SPILL.on + 6,
    tanks: {
      fresh: NEW_TANK,
      mature: withDay(community, SPILL),
      starters: { ...withDay(community, SPILL), befalls: onStartersAlone },
    },
    check: ({ fresh, mature, starters }) => {
      const share = (tank: Life, day: number): number => tank.at('nitrosomonas', day) / tank.at('aob', day);
      const early = [7, 14, 21, 28].map((day) => share(fresh, day));
      const [stands, alone] = [mature, starters].map((tank) => tank.mean('no2', SPILL.on, SPILL.on + 6)) as [number, number];
      return [
        says('Nitrosomonas are most of a new tank’s ammonia oxidisers for its first four weeks', early.every((each) => each > 0.5), `${early.map(percent).join(', ')} a week apart`),
        says('and under a tenth of an established one’s', share(mature, 1) < 0.1, `${percent(share(mature, 1))} of the community’s`),
        says(
          'on the same load and the same spill of ammonia, the established filter stands clearly less nitrite than it would settled on Nitrosomonas alone',
          stands < 0.85 * alone,
          `${stands.toFixed(2)} ppm against ${alone.toFixed(2)}, the mean of the week after`
        ),
      ];
    },
  }),
  story({
    id: 'overdosed-cycle-sticks',
    tells: 'A fishless cycle overdosed in soft water sticks on nitrite, and on the same doses hard water or weekly changes see it through',
    days: 70,
    tanks: {
      soft: overdosed('overdosed-soft', 2),
      hard: overdosed('overdosed-hard', 10),
      changed: overdosed('overdosed-changed', 2, weekly(change(0.5, 0))),
    },
    check: ({ soft, hard, changed }) => {
      const worst = soft.peak('no2');
      const cleared = (tank: Life): boolean => tank.peak('nh3', 70).value < tank.lines.ammonia && tank.peak('no2', 70).value < tank.lines.nitrite;
      const told = (tank: Life): string => `NO₂ to ${on(tank.peak('no2'), 0, 'ppm')}, ${fixed(tank.peak('no2', 70).value, 2)} by the eve of the next dose`;
      return [
        says('the soft water’s buffer is spent', soft.at('kh', 70) < 0.1 * soft.at('kh', 1), `${fixed(soft.at('kh', 1), 2)} → ${fixed(soft.at('kh', 70), 2)} dKH, pH ${soft.at('ph', 70).toFixed(1)}`),
        says(
          'its nitrite piles up and stays',
          worst.value > 10 * soft.lines.nitrite && soft.low('no2', 64).value > 0.75 * worst.value,
          `${on(worst, 0, 'ppm')}, never under ${soft.low('no2', 64).value.toFixed(0)} in the last week, the line ${soft.lines.nitrite.toFixed(2)}`
        ),
        says('in hard water the cycle completes: a week’s dose is gone before the next, both toxins under their lines', cleared(hard), told(hard)),
        says('and in the soft with half of it changed a week', cleared(changed), told(changed)),
      ];
    },
  }),
  story({
    id: 'uncycled-water-poisons',
    tells: 'Fish put in an uncycled tank, its water never changed, sicken and die, and the same fish in a cycled one do not',
    days: 45,
    seeds: 5,
    tanks: { uncycled: tetrasIn('uncycled', 0), cycled: tetrasIn('cycled', 42) },
    check: ({ uncycled, cycled: safe }) => {
      const [ammonia, trace] = [uncycled.peak('nh3'), safe.peak('nh3')];
      const [nitrite, line] = [uncycled.peak('no2'), uncycled.lines.nitrite];
      const stands = uncycled.low('no2', nitrite.day - 5, nitrite.day + 5).value;
      const [sick, well] = [uncycled.atHour('fish_health', uncycled.intactUntil).value, safe.low('fish_health', 2).value];
      const [left, kept] = [uncycled.at('fish', 45), safe.at('fish', 45)];
      return [
        says(
          'nitrite passes its alert line and stands past it for ten days and more, and in the cycled tank never does',
          stands > line && safe.peak('no2').value < safe.lines.nitrite,
          `${on(nitrite, 2, 'ppm')}, never under ${stands.toFixed(2)} in the five days either side, against ${safe.peak('no2').value.toFixed(2)}, the line ${line.toFixed(2)}`
        ),
        says(
          'free ammonia passes its alert line, and in the cycled tank never does',
          ammonia.value > uncycled.lines.ammonia && trace.value < safe.lines.ammonia,
          `${on(ammonia, 4, 'ppm')} against ${trace.value.toFixed(4)}, the line ${uncycled.lines.ammonia.toFixed(3)}`
        ),
        says('the fish sicken, and in the cycled tank do not', sick < 50 && well > 90, `health down to ${sick.toFixed(0)} % the hour before the first dies, against ${well.toFixed(0)}`),
        says('most are lost, and in the cycled tank none', left < TETRAS / 2 && kept === TETRAS, `${left} of ${TETRAS} left, against ${kept}`),
      ];
    },
  }),
  story({
    id: 'overfeeding-crashes',
    tells: 'Overfeeding crashes a full tank: the overcrowded preset at five times its usual food',
    days: 21,
    tanks: { usual: crowd, overfed: overfed(5, crowd), aired: { ...overfed(5, crowd), befalls: airPumped } },
    check: ({ usual, overfed: fouled, aired }) => {
      const least = fouled.low('o2');
      // The sentence runs overfeed → waste piles up → the water fouls → the
      // fish die, so what it is about is read at the last sample with every
      // fish in both tanks still alive.
      const intact = Math.min(fouled.intactUntil, usual.intactUntil);
      const [piled, cleared] = [fouled.atHour('rotting', intact), usual.atHour('rotting', intact)];
      const [nh3, held] = [fouled.peak('nh3'), usual.peak('nh3')];
      const [no2, stood] = [fouled.peak('no2'), usual.peak('no2')];
      const [left, kept] = [fouled.at('fish', 21) / fouled.at('fish', 1), usual.at('fish', 21) / usual.at('fish', 1)];
      return [
        says(
          'waste piles up to more than twice the usual’s, in the two days or so before the first of them dies: too little food to multiply the six months of rot already there fivefold',
          piled.value > 2 * cleared.value,
          `${fixed(piled.value, 1)} g rotting on day ${piled.day}, against ${fixed(cleared.value, 1)}`
        ),
        says(
          'nitrite passes its alert line, and on the usual never does',
          no2.value > fouled.lines.nitrite && stood.value < usual.lines.nitrite,
          `${on(no2, 2, 'ppm')} against ${stood.value.toFixed(2)}, the line ${fouled.lines.nitrite.toFixed(2)}`
        ),
        says(
          'free ammonia passes its alert line, and on the usual never does',
          nh3.value > fouled.lines.ammonia && held.value < usual.lines.ammonia,
          `${on(nh3, 3, 'ppm')} against ${held.value.toFixed(3)}, the line ${fouled.lines.ammonia.toFixed(3)}`
        ),
        says(
          'oxygen falls under what its fish need, and on the usual never does',
          least.value < fouled.lines.oxygen && usual.low('o2').value > usual.lines.oxygen,
          `${on(least, 1, 'mg/L')} against ${usual.low('o2').value.toFixed(1)}, the first of them harmed under ${usual.lines.oxygen.toFixed(1)}`
        ),
        says('fish die, and on the usual live', left < 0.5 && kept > 0.9, `${percent(left)} alive against ${percent(kept)}`),
        says('they suffocate: the first die within a day of the oxygen’s lowest', Math.abs(fouled.firstLoss - least.day) <= 1, `${first(fouled.firstLoss)}, the lowest on day ${least.day}`),
        says(
          'on the same food under an air pump they live',
          aired.at('fish', 21) > 0.9 * aired.at('fish', 1),
          `${percent(aired.at('fish', 21) / aired.at('fish', 1))} alive, oxygen never under ${aired.low('o2').value.toFixed(1)} mg/L`
        ),
      ];
    },
  }),
  story({
    id: 'ordinary-tank-overfed',
    tells: 'An ordinary community tank fed five times its usual food fouls, and inside two months its fish suffocate',
    days: 60,
    tanks: { usual: community, overfed: overfed(5, community) },
    check: ({ usual, overfed: fouled }) => {
      const [nitrate, left] = [fouled, usual].map((tank) => tank.atHour('no3', fouled.intactUntil)) as [Moment, Moment];
      const [no2, stood] = [fouled.peak('no2'), usual.peak('no2')];
      const [alive, kept] = [fouled, usual].map((tank) => tank.at('fish', 60) / tank.at('fish', 1)) as [number, number];
      const [least, aired] = [fouled.low('o2'), usual.low('o2').value];
      return [
        says('nitrate climbs to over three times what the usual leaves while every fish still lives', nitrate.value > 3 * left.value, `${on(nitrate, 0, 'ppm')} against ${left.value.toFixed(0)}`, {
          asks: 'does five times the food treble a community’s nitrate before anything dies, or does it want longer than the three weeks ours have until they suffocate?',
          excuses: 'over twice by then',
          within: nitrate.value > 2 * left.value,
        }),
        says(
          'nitrite passes its line, and on the usual never does',
          no2.value > fouled.lines.nitrite && stood.value < usual.lines.nitrite,
          `${on(no2, 2, 'ppm')} against ${stood.value.toFixed(2)}, the line ${fouled.lines.nitrite.toFixed(2)}`
        ),
        says(
          'what rots uses up the oxygen its fish need, and on the usual never does',
          least.value < fouled.lines.oxygen && aired > usual.lines.oxygen,
          `${on(least, 1, 'mg/L')} against ${aired.toFixed(1)}, the first of them harmed under ${usual.lines.oxygen.toFixed(1)}`
        ),
        says('most of the fish die, and on the usual none but the old', alive < 0.5 && kept > 0.9, `${percent(alive)} alive, ${first(fouled.firstLoss)}, against ${percent(kept)}`),
      ];
    },
  }),
  story({
    id: 'plants-against-algae',
    tells: 'Plants and algae fight for the light: twelve bright hours a day, nobody scrubbing',
    days: 60,
    tanks: {
      sparse: setup('long-days-sparse', 'one java fern', LONG_DAYS_SPARSE),
      planted: setup('long-days-planted', 'a planted floor', LONG_DAYS_PLANTED),
    },
    check: ({ sparse, planted }) => {
      const [open, shaded] = [sparse, planted].map((tank) => tank.at('film', 60) + tank.at('green_water', 60)) as [number, number];
      const held = planted.at('plant_size', 60) / planted.at('plant_size', 1);
      return [
        says('the sparse tank ends covered, and far more so than the planted one', open > 90 && open > 3 * shaded, `coverage ${open.toFixed(0)} against ${shaded.toFixed(0)}, film and green water together`),
        says('the planted one’s water stays clear', planted.peak('green_water').value < 5, `green water to ${planted.peak('green_water').value.toFixed(2)} %`),
        says('the planting holds', held > 0.8 && planted.at('plant_cond', 60) > 80, `${percent(held)} of its size, condition ${planted.at('plant_cond', 60).toFixed(0)} %`),
      ];
    },
  }),
  story({
    id: 'plants-grow-on-light-and-co2',
    tells: 'Plants grow on what they are given: one planted tank with CO₂, without it, and in the dark',
    days: 42,
    tanks: { injected: jungle, plain: without('co2Generator', jungle), dark: without('light', jungle) },
    check: ({ injected, plain, dark }) => {
      const [fed, unfed, unlit] = [injected, plain, dark].map((tank) => tank.at('plant_size', 42) / tank.at('plant_size', 1)) as [number, number, number];
      return [
        says('with CO₂ they outgrow themselves without it', fed > 1.5 * unfed, `${percent(fed)} of their size in six weeks against ${percent(unfed)}`),
        says('and grow half again as large', fed > 1.5, percent(fed)),
        says('in the dark they die back', unlit < 0.5, percent(unlit)),
      ];
    },
  }),
  story({
    id: 'carpet-closes',
    tells: 'A carpet planted in tufts closes over its floor in four to eight weeks under CO₂',
    days: 56,
    tanks: { tank: freshCarpet },
    check: ({ tank }) => [
      says('bare floor still shows at four weeks', tank.at('cover', 28) < 1, covers(tank, 2, 28)),
      says('and none at eight', tank.at('cover', 56) >= 1, covers(tank, 56)),
    ],
  }),
  story({
    id: 'carpet-without-co2',
    tells: 'The same carpet without CO₂ takes three to six months',
    days: 180,
    sampleEvery: 24,
    tanks: { tank: without('co2Generator', freshCarpet) },
    check: ({ tank }) => [
      says('bare floor still shows at three months', tank.at('cover', 90) < 1, covers(tank, 2, 90)),
      says('and none at six', tank.at('cover', 180) >= 1, covers(tank, 120, 180), {
        asks: 'how does a carpet close in half a year on the CO₂ a room’s air alone holds: on what the soil’s rot gives its roots?',
        excuses: 'cover up by half in four months',
        within: tank.at('cover', 120) > 1.5 * tank.at('cover', 2),
      }),
    ],
  }),
  story({
    id: 'untrimmed-carpet',
    tells: 'A carpet nobody trims closes the floor and is done',
    days: 360,
    sampleEvery: 24,
    tanks: { tank: freshCarpet },
    check: ({ tank }) => [
      says('an untrimmed carpet stops thickening once it has closed the floor', tank.at('cover', 150) < 1.2, covers(tank, 60, 150, 330, 360), {
        asks: 'what stops a closed carpet laying mat on mat, before its own shade does at some four and a half floors deep: runners that root under it in the dark?',
        excuses: 'levelled by a year, under five floors deep',
        within: tank.at('cover', 360) < 1.02 * tank.at('cover', 330) && tank.at('cover', 360) < 5,
      }),
    ],
  }),
  story({
    id: 'unfed-sword-runs-short',
    tells: 'An amazon sword in bare gravel, with no fish, no doses and no water changed, runs short of food',
    days: 300,
    seeds: 5,
    sampleEvery: 24,
    tanks: { tank: unfedSword },
    check: ({ tank }) => {
      const told = (...days: number[]): string =>
        days.map((day) => `day ${day}: size ${tank.at('plant_size', day).toFixed(0)}, condition ${tank.at('plant_cond', day).toFixed(0)} %`).join('; ');
      const grew = (from: number, to: number): number => tank.at('plant_size', to) / tank.at('plant_size', from) - 1;
      return [
        says('it stops growing and pales within four months', grew(90, 120) < 0.02 && tank.at('plant_cond', 120) < 80, told(2, 90, 120, 270, 300), {
          asks: 'does a shop sword carry food for seven months of growth, and stand green once it is spent, as ours does, or does it stall and yellow within a few?',
          excuses: 'growing by under a tenth a month at ten months, where it doubles in its first three',
          within: grew(270, 300) < 0.1,
        }),
      ];
    },
  }),
  story({
    id: 'film-smothers-slow-growers',
    tells: 'Film left to coat the leaves of ferns and anubias stops their growth and wears them down, and wiped off each week they grow on',
    days: 300,
    seeds: 3,
    sampleEvery: 24,
    tanks: { coated: slowGrowers('coated'), wiped: slowGrowers('wiped', scrub) },
    check: ({ coated, wiped }) => {
      const grown = (tank: Life): string => [1, 100, 150, 200, 250, 300].map((day) => tank.at('plant_size', day).toFixed(0)).join(' → ');
      return [
        says('left alone, the film coats most of everything', coated.low('film', 100).value > 75, `coverage never under ${coated.low('film', 100).value.toFixed(0)} from day 100`),
        says('under it they have stopped growing by the fifth month, and lose ground from there', [200, 250, 300].every((day) => coated.at('plant_size', day) < coated.at('plant_size', day - 50)), `size ${grown(coated)}`),
        says('wiped, they at least double', wiped.at('plant_size', 300) > 2 * wiped.at('plant_size', 1), `size ${grown(wiped)}`),
      ];
    },
  }),
  story({
    id: 'blackout',
    tells: 'Plants sit out a week’s blackout, and left in the dark they go in the order they grow, over weeks',
    days: 90,
    tanks: { week: withDay(allSorts, { on: 1, action: { type: 'switchOff', device: 'light', hours: 7 * 24 } }), dark: without('light', allSorts) },
    check: ({ week, dark }) => {
      const gone = PLANTS.map((species) => Array.from({ length: 90 }, (_, i) => i + 1).find((day) => dark.alive(species, day) === 0) ?? Infinity);
      return [
        says('a week costs no plant its life', PLANTS.every((species) => week.alive(species, 30) >= week.alive(species, 1)), PLANTS.map((species) => `${species.replace('_', ' ')} ${week.alive(species, 1)} → ${week.alive(species, 30)}`).join(', ')),
        says(
          'they green up over the weeks, not the days: four days after the lamps are back they are still short of full',
          week.at('plant_cond', 12) < 95,
          `condition ${week.low('plant_cond').value.toFixed(0)} % at its lowest, ${week.at('plant_cond', 12).toFixed(0)} on day 12 and ${week.at('plant_cond', 21).toFixed(0)} on day 21`
        ),
        says('and three weeks on they stand healthy and larger', week.at('plant_cond', 30) > 95 && week.at('plant_size', 30) > week.at('plant_size', 1), `condition ${week.low('plant_cond').value.toFixed(0)} % at its lowest, ${week.at('plant_cond', 30).toFixed(0)} on day 30`),
        says('in the dark for good, the carpet goes first and the anubias last', gone.every((day, i) => i === 0 || day > gone[i - 1]!), PLANTS.map((species, i) => `${species.replace('_', ' ')} on day ${gone[i]}`).join(', ')),
        says('none in its first ten days, and all inside ten weeks', gone[0]! > 10 && gone.at(-1)! <= 70, `days ${gone[0]} to ${gone.at(-1)}`),
      ];
    },
  }),
  story({
    id: 'rock-and-wood-change-the-water',
    tells: 'In soft water limestone raises the hardness and driftwood lowers the pH',
    days: 30,
    tanks: { bare: scapedWith(), rock: scapedWith('calcite_rock', 'calcite_rock'), wood: scapedWith('driftwood', 'driftwood') },
    check: ({ bare, rock, wood }) => {
      const against = (id: 'kh' | 'gh' | 'ph', tank: Life, unit = ''): string => `${tank.at(id, 30).toFixed(1)}${unit} against ${bare.at(id, 30).toFixed(1)}`;
      return [
        says('the rock raises KH', rock.at('kh', 30) > bare.at('kh', 30) + 1, against('kh', rock, ' dKH')),
        says('and GH', rock.at('gh', 30) > bare.at('gh', 30) + 1, against('gh', rock, ' dGH')),
        says('the wood lowers pH', wood.at('ph', 30) < bare.at('ph', 30) - 0.1, against('ph', wood)),
        says('and spends KH', wood.at('kh', 30) < 0.8 * bare.at('kh', 30), against('kh', wood, ' dKH')),
      ];
    },
  }),
  story({
    id: 'alkaline-water-wears-on-tetras',
    tells: 'Alkaline water wears neon tetras, whose range ends at pH 8, to within an inch of their lives, and not guppies, whose runs to 8.5 and who are hardier past it',
    days: 60,
    seeds: 3,
    tanks: { soft: mixedOn(2), alkaline: mixedOn(20) },
    check: ({ soft, alkaline }) => {
      const [worn, whole] = [alkaline, soft].map((tank) => tank.health('neon_tetra', 60)) as [number, number];
      const [neons, guppies] = (['neon_tetra', 'guppy'] as const).map((species) => [alkaline.alive(species, 60), soft.alive(species, 60)]) as [[number, number], [number, number]];
      return [
        says('the tap sets the pH out of the neons’ range, and the soft one keeps it in', alkaline.low('ph', 2).value > 8.3 && soft.peak('ph').value < 8, `never under ${alkaline.low('ph', 2).value.toFixed(2)} against never over ${soft.peak('ph').value.toFixed(2)}`),
        says('the tank’s health falls away', alkaline.low('fish_health', 2).value < 0.8 * soft.low('fish_health', 2).value, `down to ${alkaline.low('fish_health', 2).value.toFixed(0)} % against ${soft.low('fish_health', 2).value.toFixed(0)}`),
        says(
          'what neons it does not kill it leaves under a quarter of their health, and in soft water none is lost or worn',
          neons[1] === TETRAS && !(worn >= 25) && whole > 90,
          `${neons[0]} of ${TETRAS} left at ${fixed(worn, 0)} % against ${neons[1]} at ${fixed(whole, 0)}`
        ),
        says('it costs the guppies next to nothing', guppies[0] > 0.75 * guppies[1], `${guppies[0]} of ${GUPPIES} left against ${guppies[1]}`),
      ];
    },
  }),
  story({
    id: 'hot-water-cooks',
    tells: 'A tank cooking at 90 °F loses the cool-water fish and the carpet that it keeps in a cool room, and keeps its hardy ones',
    days: 90,
    seeds: 5,
    tanks: { hot: cooked, cool: { ...cooked, befalls: inCoolRoom } },
    check: ({ hot, cool }) => {
      const lost = (species: Parameters<Life['alive']>[0]): boolean => hot.alive(species, 90) < cool.alive(species, 90) / 2;
      const told = (species: Parameters<Life['alive']>[0]): string => `${hot.alive(species, 1)} → ${hot.alive(species, 90)}, cool ${cool.alive(species, 90)}`;
      return [
        says('the neons and corydoras die', lost('neon_tetra') && lost('corydoras'), `neons ${told('neon_tetra')}; corydoras ${told('corydoras')}`),
        says('the guppies live, as many as in the cool room but for one that old age may take', hot.alive('guppy', 90) >= cool.alive('guppy', 90) - 1, told('guppy')),
        says('the carpet dies', lost('monte_carlo'), told('monte_carlo')),
        says('the java fern lives', hot.alive('java_fern', 90) >= hot.alive('java_fern', 1), told('java_fern')),
        says(
          'in a cool room all but the old live',
          cool.at('fish', 90) > 0.8 * cool.at('fish', 1) && (['monte_carlo', 'java_fern'] as const).every((species) => cool.alive(species, 90) >= cool.alive(species, 1)),
          `${cool.at('fish', 90)} of ${cool.at('fish', 1)} fish`
        ),
      ];
    },
  }),
  story({
    id: 'heater-fails-in-winter',
    tells: 'A heater dies on a winter evening in a 59 °F room: back on by morning it costs no fish, and left off the neons are gone within the week; the room is no colder than the guppies’ own cold edge',
    days: FAILS + 7,
    tanks: { heated: coldRoom, overnight: heaterOff(12), off: heaterOff() },
    check: ({ heated: kept, overnight, off }) => {
      const lost = (tank: Life, species: keyof typeof SCHOOL, day: number): number => SCHOOL[species] - tank.alive(species, day);
      const end = FAILS + 7;
      const told = (tank: Life): string =>
        SCHOOLED.map((species) => {
          const living = tank.alive(species, end);
          return `${species.replace('_', ' ')} ${living} of ${SCHOOL[species]}${living > 0 ? ` at health ${fixed(tank.health(species, end), 0)}` : ''}`;
        }).join(', ');
      const alive = (tank: Life): boolean => SCHOOLED.every((species) => lost(tank, species, end) === 0);
      return [
        says('by the next afternoon the water is under 61 °F', off.at('temp', FAILS + 1) < 16, `${off.at('temp', FAILS).toFixed(1)} → ${off.at('temp', FAILS + 1).toFixed(1)} °C`),
        says('with the heater running all of them live', alive(kept), told(kept)),
        says('and with it off for the one night', alive(overnight), `${told(overnight)}, the water down to ${overnight.low('temp', FAILS).value.toFixed(1)} °C`),
        says('left off, every neon is dead within the week', off.alive('neon_tetra', end) === 0, `${told(off)}, ${first(off.firstLoss)}`),
        says('and the guppies and corydoras are still there', lost(off, 'guppy', end) === 0 && lost(off, 'corydoras', end) === 0, told(off)),
      ];
    },
  }),
  story({
    id: 'heater-stuck-on',
    tells: 'A big heater sticks on and cooks the tank: every fish is dead within two days',
    days: 4,
    tanks: { steady: warmRoom, stuck: { ...warmRoom, befalls: stuckOn } },
    check: ({ steady, stuck }) => {
      const hot = stuck.peak('temp');
      return [
        says('the water passes 100 °F, where the steady heater holds it in the seventies', hot.value > 37.8 && steady.peak('temp').value < 26.5, `${on(hot, 1, '°C')} against ${steady.peak('temp').value.toFixed(1)}`),
        says('every fish is dead by the end of the second day', stuck.at('fish', 3) === 0, `${[1, 2, 3].map((day) => stuck.at('fish', day)).join(' → ')}, ${first(stuck.firstLoss)}`),
        says('and on the steady heater none', steady.at('fish', 4) === steady.at('fish', 1), `${steady.at('fish', 4)} of ${steady.at('fish', 1)}`),
      ];
    },
  }),
  story({
    id: 'old-tank-collapses',
    tells: 'An old tank’s KH runs out on soft water and a tenth changed a month: its pH crashes, its cycle stalls, and its ammonia sits as harmless ammonium until a water change turns it toxic',
    days: RESCUE_DAY + 10,
    seeds: 6,
    tanks: {
      old: withDay(neglected, { on: RESCUE_DAY, action: { type: 'waterChange', amount: 0.5, tapKh: 5 } }),
      tended: { ...neglected, keeper: { schedule: [weekly(change(0.25)), scrub, topOff, feed(), ...trim] } },
    },
    check: ({ old, tended }) => {
      const eve = RESCUE_DAY - 1;
      const [opened, settled] = [old.at('ph', 1), old.peak('ph', eve - 30, eve).value];
      const [stood, trace] = [old.low('tan', eve - 30, eve).value, tended.peak('tan').value];
      const [quiet, spike, line] = [old.peak('nh3', 1, eve), old.peak('nh3', RESCUE_DAY, RESCUE_DAY + 1), old.lines.ammonia];
      const nitrite = old.peak('no2', eve - 30, eve);
      const [wave, lingers] = [old.peak('no2', RESCUE_DAY), old.peak('nh3', RESCUE_DAY + 3)];
      const hardy = (['neon_tetra', 'corydoras'] as const).map((species) => [old.alive(species, 1), old.alive(species, eve)] as const);
      const [rescued, left] = [eve, RESCUE_DAY + 10].map((day) => old.alive('neon_tetra', day) + old.alive('corydoras', day)) as [number, number];
      const angelfish = [old.alive('angelfish', 1), old.alive('angelfish', eve)] as const;
      const worn = old.health('angelfish', eve);
      return [
        says('KH runs out', old.at('kh', eve) < 0.1 * old.at('kh', 1), `${fixed(old.at('kh', 1), 2)} → ${fixed(old.at('kh', eve), 2)} dKH`),
        says('pH crashes: it falls by more than half a unit and settles under 6.5', settled < Math.min(6.5, opened - 0.5), `${opened.toFixed(2)} → never over ${settled.toFixed(2)} in its last month`),
        says(
          'the cycle stalls: total ammonia stands past 1 ppm and at several times what weekly changes hold',
          stood > Math.max(1, 5 * trace),
          `never under ${stood.toFixed(1)} ppm in a month, against ${trace.toFixed(2)} at most`
        ),
        says(
          'it sits as harmless ammonium: the free form stays under its line and the fish whose range reaches such water live, the neons and corydoras',
          quiet.value < line && hardy[0]![1] + hardy[1]![1] > 0.9 * (hardy[0]![0] + hardy[1]![0]),
          `free NH₃ to ${on(quiet, 3, 'ppm')} of ${line.toFixed(3)}, neons ${hardy[0]!.join(' → ')}, corydoras ${hardy[1]!.join(' → ')}`
        ),
        says(
          'the acid takes the angelfish, whose range ends at pH 6',
          angelfish[1] < angelfish[0] / 2,
          `${angelfish.join(' → ')}${angelfish[1] > 0 ? ` at ${fixed(worn, 0)} % of their health` : ''}`,
          {
            asks: 'how fast does water at pH 5.5 kill an angelfish: can the hardier of a pair last most of a year in it, as ours now and then does?',
            excuses: 'half of them dead by the rescue, and any left under a quarter of their health',
            within: angelfish[1] <= angelfish[0] / 2 && !(worn >= 25),
          }
        ),
        says(
          'what stands is ammonium, not nitrite: nitrite never reaches a tenth of it in the last month',
          nitrite.value < stood / 10,
          `nitrite to ${on(nitrite, 2, 'ppm')} against ${stood.toFixed(1)}, its line ${old.lines.nitrite.toFixed(2)}`
        ),
        says(
          'half its water changed for harder, it turns toxic within the day',
          spike.value > line,
          `free NH₃ to ${on(spike, 3, 'ppm')}`
        ),
        says(
          'some of the hardy fish come through the rescue',
          left > 0,
          `${left} of ${rescued} neons and corydoras alive ten days on, NO₂ to ${on(wave, 1, 'ppm')}, free NH₃ never over ${lingers.value.toFixed(3)} from day ${RESCUE_DAY + 3}`,
          {
            asks: 'does a rescue water change kill a whole old tank by nitrite within five days?',
            excuses: 'the nitrite wave under 25 ppm, and free ammonia back under its line within three days',
            within: wave.value < 25 && lingers.value < line,
          }
        ),
      ];
    },
  }),
  story({
    id: 'filter-off',
    tells: 'A filter left off four days does not kill its colony, as keepers say, but nothing works on the ammonia while it stands',
    days: 60,
    tanks: {
      running: community,
      off: withDay(community, { on: OUTAGE.on, action: { type: 'switchOff', device: 'filter', hours: OUTAGE.days * 24 } }),
    },
    check: ({ running, off }) => {
      const share = (day: number): number => (off.at('media_aob', day) + off.at('media_nob', day)) / (running.at('media_aob', day) + running.at('media_nob', day));
      const [ammonia, nitrite] = [off.peak('tan', OUTAGE.on), off.peak('no2', OUTAGE.on)];
      const usual = (id: 'tan' | 'no2'): number => Math.max(off.peak(id, 1, OUTAGE.on - 1).value, running.peak(id, OUTAGE.on).value);
      const [week, end] = [share(BACK_ON + 7), share(60)];
      const left = share(BACK_ON - 1);
      
      return [
        says('more than half the colony on the media sits it out, though not all', left > 0.5 && left < 0.9, `${percent(left)} of the running tank's on day ${BACK_ON - 1}`),
        says('ammonia rises half again past anything the tank stood at before, or the running tank does', ammonia.value > 1.5 * usual('tan'), `total ${on(ammonia, 2, 'ppm')} against ${usual('tan').toFixed(2)}`),
        says('nitrite rises past them too', nitrite.value > 1.5 * usual('no2'), `${on(nitrite, 2, 'ppm')} against ${usual('no2').toFixed(2)}`),
        says('what died grows back over the weeks, not the days', week > left && week < 0.95 && end > 0.9, `${percent(week)} a week after the restart, ${percent(end)} on day 60`),
      ];
    },
  }),
  story({
    id: 'dead-fish-fouls',
    tells: 'A dead fish fouls a small tank unless it is taken out',
    days: 14,
    tanks: { living: betta, left: { ...betta, befalls: oldAge }, taken: withDay({ ...betta, befalls: oldAge }, NETTED) },
    check: ({ living, left, taken }) => {
      const [body, before] = [left.peak('tan'), living.peak('tan')];
      const [rotting, usual, weighed] = [left.peak('waste', 1, 1), living.peak('waste', 1, 1), living.at('fish_mass', 1)];
      return [
        says('left in, it raises ammonia well over what the fish did alive', left.tallies.deaths === 1 && body.value > 3 * before.value, `total ${on(body, 3, 'ppm')} against ${before.value.toFixed(3)}`),
        says('its body lies whole for a day, to be taken out', rotting.value < usual.value + weighed / 20, `${rotting.value.toFixed(2)} g of waste in the water the day it dies against ${usual.value.toFixed(2)}`),
        says(
          'taken out that evening, it leaves under half the ammonia from the next day on',
          taken.peak('tan', 2).value < left.peak('tan', 2).value / 2,
          `total ${on(taken.peak('tan', 2), 3, 'ppm')} against ${left.peak('tan', 2).value.toFixed(3)}`
        ),
      ];
    },
  }),
  story({
    id: 'the-dead-are-eaten',
    tells: 'A small fish dead in a community is picked clean in a day or two, and one dead alone lies there for days',
    days: 7,
    tanks: { school: { ...community, befalls: oneNeonDead }, alone: { ...betta, befalls: oldAge } },
    check: ({ school, alone }) => {
      const left = (tank: Life, day: number): number => tank.at('bodies', day) / tank.peak('bodies', 1, 1).value;
      return [
        says('among tankmates it is all but gone in two days', school.tallies.deaths === 1 && left(school, 3) < 0.1, `${percent(left(school, 2))} left on day 2, ${percent(left(school, 3))} on day 3`),
        says('alone, half of it is still there', left(alone, 3) > 0.5 && left(alone, 7) < 0.5, `${percent(left(alone, 3))} on day 3, ${percent(left(alone, 7))} on day 7`),
      ];
    },
  }),
  story({
    id: 'filter-clogs',
    tells: 'A canister nobody opens slows as it clogs, and a rinse in tank water brings its flow back for a little of its colony',
    days: 60,
    seeds: 3,
    tanks: { left: wellFed, rinsed: withDay(wellFed, { on: RINSE_DAY, action: RINSE }) },
    check: ({ left, rinsed }) => {
      const flow = (tank: Life, day: number): number => tank.at('filter_flow', day);
      const colony = (tank: Life): number => tank.at('media_aob', RINSE_DAY + 1) / left.at('media_aob', RINSE_DAY + 1);
      return [
        says('on three times the food it slows by a fifth and more', flow(left, 60) < 0.8 * flow(left, 1), `${flow(left, 1).toFixed(0)} → ${flow(left, 60).toFixed(0)} L/h`),
        says('rinsed, it runs a quarter faster', flow(rinsed, RINSE_DAY + 1) > 1.25 * flow(left, RINSE_DAY + 1), `${flow(rinsed, RINSE_DAY + 1).toFixed(0)} against ${flow(left, RINSE_DAY + 1).toFixed(0)} L/h`),
        says('for no more than a sixth of its colony', colony(rinsed) > 5 / 6 && colony(rinsed) < 1, `${percent(colony(rinsed))} of the unrinsed`),
      ];
    },
  }),
  story({
    id: 'stopped-filter-goes-septic',
    tells: 'What rots in a stopped filter comes out when it starts again, unless it is rinsed first',
    days: BACK_ON + 2,
    tanks: { restarted: stoppedAired, rinsed: withDay(stoppedAired, { on: OUTAGE.on + OUTAGE.days, action: RINSE }) },
    check: ({ restarted, rinsed }) => {
      const [dumped, clean] = [restarted, rinsed].map((tank) => tank.peak('tan', BACK_ON, BACK_ON).value) as [number, number];
      return [says('started as it stood, its ammonia stands a third and more over the rinsed one’s the next day', dumped > (4 / 3) * clean, `total ${dumped.toFixed(3)} ppm against ${clean.toFixed(3)}`)];
    },
  }),
  story({
    id: 'soil-binds-phosphate',
    tells: 'Soil holds the phosphate of a fish tank out of its water, where gravel leaves most of it',
    days: 90,
    sampleEvery: 24,
    tanks: { gravel: fishOver('gravel'), soil: fishOver('aqua_soil') },
    check: ({ gravel, soil }) => {
      const told = (tank: Life): string => [1, 30, 60, 90].map((day) => tank.at('po4', day).toFixed(2)).join(' → ');
      return [says('over three months it stands under half as much', [30, 60, 90].every((day) => soil.at('po4', day) < gravel.at('po4', day) / 2), `${told(soil)} ppm against ${told(gravel)}`)];
    },
  }),
  story({
    id: 'iron-rusts-out',
    tells: 'Iron dosed into a tank with nothing growing drops out of the water within two weeks',
    days: 15,
    tanks: { tank: plainTank('iron-dosed', {}, 0, [{ on: 1, action: dose(37.5).action }, topOff]) },
    check: ({ tank }) => {
      const dosed = tank.peak('fe').value;
      return [says('under a tenth of it is left', dosed > 0.4 && tank.at('fe', 15) < dosed / 10, `${dosed.toFixed(2)} → ${tank.at('fe', 15).toFixed(3)} ppm`)];
    },
  }),
  story({
    id: 'airless-bed-gives-iron-back',
    tells: 'A bed charged with iron gives it back to water that has run out of oxygen',
    days: 14,
    tanks: { charged: airless('airless-charged', { on: 1, action: { type: 'rootTab', count: 4 } }), plain: airless('airless-plain') },
    check: ({ charged, plain }) => [
      says('the water runs out of oxygen', charged.peak('o2', 5, 10).value < 1, `never over ${charged.peak('o2', 5, 10).value.toFixed(2)} mg/L from day 5 to 10`),
      says('and iron stands at five times and more what the same water holds over a bed with none', charged.at('fe', 14) > 5 * plain.at('fe', 14), `${charged.at('fe', 14).toFixed(2)} ppm against ${plain.at('fe', 14).toFixed(2)}`),
    ],
  }),
  story({
    id: 'guppies-find-their-population',
    tells: 'A guppy pair left to breed finds its population',
    days: 300,
    seeds: 5,
    sampleEvery: 24,
    tanks: { tank: setup('guppy-pair', '30 gal, a guppy pair', GUPPY_PAIR) },
    check: ({ tank }) => {
      const growth = lastMonth(tank, 'fish', 300);
      return [
        says('the pair multiplies', tank.at('fish', 300) > 5, `${tank.at('fish', 1)} → ${tank.at('fish', 150)} by day 150 → ${tank.at('fish', 300)}`),
        says('and levels off', levelsOff(growth), `${percent(growth)} over the last month`, {
          asks: 'does a colony from one pair stop growing inside ten months, or around its first year, as ours does?',
          excuses: 'growing by under half a month',
          within: growth > 0 && growth < 0.5,
        }),
      ];
    },
  }),
  story({
    id: 'guppies-eat-their-young',
    tells: 'A guppy colony too thick to raise its fry holds its own numbers: the grown eat the young as fast as they are born',
    days: 450,
    sampleEvery: 24,
    tanks: { tank: setup('guppy-pair', '30 gal, a guppy pair', GUPPY_PAIR) },
    check: ({ tank }) => {
      const [growth, stands] = [lastMonth(tank, 'fish', 450), tank.mean('fish', 421, 450)];
      const { births, deaths } = tank.tallies;
      return [
        says('young keep coming, several times as many as the tank holds', births > 3 * stands, `${births} born, the odd plantlet among them, and ${stands.toFixed(0)} fish standing`),
        says('most of them are lost', deaths > births / 2, `${deaths} lost`),
        says('and past its first year its numbers hold', levelsOff(growth), `${percent(growth)} over the last month, ${tank.at('fish', 360)} → ${tank.at('fish', 450)}`),
      ];
    },
  }),
  story({
    id: 'egg-layers-raise-a-few',
    tells: 'A pair of neons in soft water, or of corydoras, left alone with their eggs raises a few fry and never fills the tank',
    days: 300,
    sampleEvery: 24,
    tanks: { neons: eggLayers('neon_tetra', 1), corydoras: eggLayers('corydoras', 3) },
    check: ({ neons, corydoras }) => {
      const told = (tank: Life): string => `${tank.at('fish', 1)} → ${tank.at('fish', 150)} by day 150 → ${tank.at('fish', 300)}`;
      const few = (tank: Life): boolean => tank.at('fish', 300) > 2 && tank.peak('fish').value <= 20;
      return [says('the neons do', few(neons), told(neons)), says('and the corydoras', few(corydoras), told(corydoras))];
    },
  }),
  story({
    id: 'shrimp-find-their-population',
    tells: 'A cherry shrimp colony with nothing to eat it finds its population',
    days: 400,
    sampleEvery: 24,
    tanks: { tank: setup('nano-shrimp', 'the shrimp nano preset', NANO_SHRIMP) },
    check: ({ tank }) => {
      const grams = (day: number): number => tank.at('cherry_shrimp_mass', day);
      const [early, late] = [grams(61) / grams(1) - 1, lastMonth(tank, 'cherry_shrimp_mass', 400)];
      return [
        says('the colony grows', early > 0.2, `${percent(early)} in its first two months`),
        says('and levels off', levelsOff(late) && grams(400) > grams(1), `${percent(late)} over the last month, ${grams(1).toFixed(2)} → ${grams(400).toFixed(2)} g`),
      ];
    },
  }),
  story({
    id: 'snails-follow-the-food',
    tells: 'A snail boom follows the food: on three pinches a day, on one, and on no more than the fish eat',
    days: 120,
    sampleEvery: 24,
    tanks: { measured: careful, pinch: snails, overfed: overfed(3, snails) },
    check: ({ measured, pinch, overfed: fed }) => {
      const [few, many] = [pinch, fed].map((tank) => tank.at('pest_snail_mass', 120)) as [number, number];
      const start = fed.at('pest_snail_mass', 1);
      const [came, left] = [1, 120].map((day) => measured.alive('pest_snail', day)) as [number, number];
      return [
        says('overfed, the snails boom', many > 3 * start, `${start.toFixed(2)} → ${many.toFixed(2)} g`),
        says('and end several times what one pinch feeds', many > 3 * few, `${many.toFixed(2)} g against ${few.toFixed(2)}`),
        says('where nothing is left over they dwindle', left < came / 2, `${came} → ${measured.alive('pest_snail', 14)} in two weeks → ${left}`),
      ];
    },
  }),
  story({
    id: 'window-goes-green',
    tells: 'A new tank in a sunny window goes green, its fish overfed and nothing planted to use the fertiliser; under an ordinary lamp it stays clear, and plants hold it off',
    days: 120,
    seeds: 5,
    sampleEvery: 24,
    tanks: {
      dosed: freshUnder('window-dosed', WINDOW, 3, dose(2)),
      undosed: freshUnder('window-undosed', WINDOW, 3),
      pinch: freshUnder('window-pinch', WINDOW, 1),
      lamp: freshUnder('lamp-dosed', LAMP, 3, dose(2)),
      planted: freshUnder('window-planted', WINDOW, 3, ...THICKET),
    },
    check: ({ dosed, undosed, pinch, lamp, planted }) => {
      const worst = (tank: Life): number => tank.peak('green_water').value;
      const early = dosed.peak('green_water', 1, 56);
      const [held, open] = [planted.at('green_water', 56), dosed.at('green_water', 56)];
      return [
        says('in the window the water goes green inside its first eight weeks', early.value > BLOOM_COVERAGE_LINE, `coverage ${on(early, 0, '%')}, the line ${BLOOM_COVERAGE_LINE}`),
        says('and without the fertiliser inside four months', worst(undosed) > BLOOM_COVERAGE_LINE, `coverage ${on(undosed.peak('green_water'), 0, '%')}`, {
          asks: 'how much potassium and iron does a real tap bring a bloom, where ours brings none and the food alone feeds it?',
          excuses: 'over two thirds of the line by then',
          within: worst(undosed) > (2 / 3) * BLOOM_COVERAGE_LINE,
        }),
        says('fed a pinch and no more that one stays clearer', worst(pinch) < worst(undosed) / 2, `${worst(pinch).toFixed(1)} % at most`),
        says('under the lamp it stays clear', worst(lamp) < 5, `${worst(lamp).toFixed(2)} % at most`),
        says('and over swords and hairgrass in the window', worst(planted) < 5, `${held.toFixed(1)} % at eight weeks against ${open.toFixed(0)}, ${worst(planted).toFixed(0)} at most`, {
          asks: 'do two swords and a little hairgrass, short of CO₂ in bare gravel, keep a sunny window clear for four months, or only slow the bloom, as ours do?',
          excuses: 'a tenth of the bare window’s at eight weeks, and never green in the four months',
          within: held < open / 10 && worst(planted) < BLOOM_COVERAGE_LINE,
        }),
      ];
    },
  }),
  story({
    id: 'small-water-forgives-less',
    tells: 'Small water forgives less: of a new nano and a new 75 gal given the same six fish, the nano’s cycle peaks several times higher; it kills neons, which live in the big one, and guppies, among the hardiest there are, live through both',
    days: 60,
    tanks: {
      nano: rushed('nano-rushed', NANO, 'guppy'),
      big: rushed('big-rushed', BIG, 'guppy'),
      nanoNeons: rushed('nano-rushed-neons', NANO, 'neon_tetra'),
      bigNeons: rushed('big-rushed-neons', BIG, 'neon_tetra'),
    },
    check: ({ nano, big, nanoNeons, bigNeons }) => {
      const [tan, thin] = [nano.peak('tan'), big.peak('tan')];
      const [no2, trace] = [nano.peak('no2'), big.peak('no2')];
      const [dead, live] = [nanoNeons, bigNeons].map((tank) => tank.at('fish', 60)) as [number, number];
      const hardy = [nano, big].map((tank) => tank.low('fish_health', 2, 60).value) as [number, number];
      return [
        says('ammonia peaks several times higher in the nano', tan.value > 3 * thin.value, `total ${on(tan, 2, 'ppm')} against ${thin.value.toFixed(2)}`),
        says('and nitrite', no2.value > 3 * trace.value, `${on(no2, 2, 'ppm')} against ${trace.value.toFixed(2)}`),
        says('most of the nano’s neons die', dead < RUSHED / 2, `${dead} of ${RUSHED} left, ${first(nanoNeons.firstLoss)}`),
        says('and the big tank’s live', live === RUSHED, `${live} of ${RUSHED}, health never under ${fixed(bigNeons.low('fish_health', 2).value, 0)} %`),
        says('guppies stay well in both', hardy.every((health) => health > 90), `health never under ${hardy.map((health) => fixed(health, 0)).join(' and ')} %`),
      ];
    },
  }),
  story({
    id: 'big-water-holds-its-heat',
    tells: 'A heater dies in a cold room: a nano has lost half its warmth in hours, and a 75 gal holds it more than twice as long',
    days: FAILS + 7,
    tanks: { nano: inColdRoom('nano-cold', NANO, 100), big: inColdRoom('big-cold', BIG, 500) },
    check: ({ nano, big }) => {
      const eve = (FAILS - 1) * 24;
      const halved = (tank: Life): number => Array.from({ length: 7 * 24 }, (_, i) => i + 1).find((hour) => tank.atHour('temp', eve + hour).value < 20) ?? Infinity;
      const stopped = (tank: Life): number => Array.from({ length: 7 * 24 }, (_, i) => i + 1).find((hour) => tank.atHour('temp', eve + hour).value < 24.5) ?? Infinity;
      const [small, large] = [nano, big].map((tank) => halved(tank) - stopped(tank)) as [number, number];
      return [
        says('the nano is halfway to the room by morning', small < 12, `${small} hours from 24.5 °C to 20, the room at 15`),
        says('and the big tank takes more than twice as long', large > 2 * small, `${large} hours`),
      ];
    },
  }),
  story({
    id: 'still-water-starves',
    tells: 'A crowded tank whose filter stops is short of oxygen by morning, though nothing in it has changed but the current',
    days: 2,
    tanks: {
      running: crowd,
      stopped: withDay(crowd, { on: 1, action: { type: 'switchOff', device: 'filter' } }),
      bubbled: withDay({ ...crowd, befalls: airPumped }, { on: 1, action: { type: 'switchOff', device: 'filter' } }),
    },
    check: ({ running, stopped, bubbled }) => {
      const [kept, least, aired] = [running, stopped, bubbled].map((tank) => tank.low('o2')) as [Moment, Moment, Moment];
      const need = running.lines.oxygen;
      return [
        says('with the filter running the fish have the oxygen they need', kept.value > need, `never under ${kept.value.toFixed(1)} mg/L, the first of them harmed under ${need.toFixed(1)}`),
        says('with it stopped they do not', least.value < need, `down to ${on(least, 1, 'mg/L')}`),
        says('and an air stone makes up for it', aired.value > need, `never under ${aired.value.toFixed(1)} mg/L`),
      ];
    },
  }),
  story({
    id: 'cold-slows-rot',
    tells: 'Food left lying fouls a cold tank more slowly than a warm one, half as fast for ten degrees',
    days: 7,
    tanks: { cold: leftToRot('rot-cold', 18), warm: leftToRot('rot-warm', 28) },
    check: ({ cold, warm }) => {
      const [gone, lost] = [cold, warm].map((tank) => LEFTOVERS - tank.at('rotting', 2)) as [number, number];
      const [thin, foul] = [cold, warm].map((tank) => tank.at('tan', 2)) as [number, number];
      return [
        says('by the next afternoon the warm tank has rotted half again as much of it and more', lost > 1.5 * gone, `${lost.toFixed(1)} g against ${gone.toFixed(1)} of ${LEFTOVERS}`),
        says('and stands at half again as much ammonia', foul > 1.5 * thin, `total ${foul.toFixed(1)} ppm against ${thin.toFixed(1)}`),
      ];
    },
  }),
  story({
    id: 'fresh-soil-leaches',
    tells: 'Fresh aqua soil leaches ammonia for weeks: neons put in on its first day die, and after six weeks of big water changes they live',
    days: 90,
    tanks: {
      empty: plainTank('soil-empty', FRESH_SOIL, 0, [topOff]),
      gravel: plainTank('gravel-empty', {}, 0, [topOff]),
      rushed: plainTank('soil-rushed', FRESH_SOIL, 0, [...neonsFrom(1), scrub]),
      waited: plainTank('soil-waited', FRESH_SOIL, 0, [
        { ...daily(change(0.5, 0)), until: 7 },
        { every: 2, from: 9, until: SOIL_WAIT, action: change(0.5, 0) },
        { ...weekly(change(0.25)), from: SOIL_WAIT + 7 },
        ...neonsFrom(SOIL_WAIT),
        scrub,
      ]),
    },
    check: ({ empty, gravel, rushed: poisoned, waited }) => {
      const [leached, none] = [empty.peak('tan', 1, 21), gravel.peak('tan').value];
      const [nitrite, wave] = [poisoned.peak('no2'), waited.peak('no2', SOIL_WAIT + 1)];
      return [
        says('with nothing in it, ammonia passes 1 ppm in its first three weeks', leached.value > 1, `total ${on(leached, 2, 'ppm')}`),
        says('and over gravel there is none', none < 0.05, `total ${none.toFixed(2)} ppm`),
        says('it is gone inside two months', empty.peak('tan', 60).value < 0.25, `${empty.peak('tan', 60).value.toFixed(3)} ppm at most from day 60`),
        says('never changed, nitrite stands many times its line', nitrite.value > 5 * poisoned.lines.nitrite, `${on(nitrite, 1, 'ppm')}, the line ${poisoned.lines.nitrite.toFixed(2)}`),
        says('the neons put in on day 1 die', poisoned.at('fish', 90) < TETRAS / 2, `${poisoned.at('fish', 90)} of ${TETRAS} left, ${first(poisoned.firstLoss)}`),
        says(
          'and those that waited live, through a small cycle of their own: a tenth of that nitrite at most, under its line again by day 90',
          waited.at('fish', 90) === TETRAS && wave.value < nitrite.value / 10 && waited.at('no2', 90) < waited.lines.nitrite,
          `${waited.at('fish', 90)} of ${TETRAS}, nitrite to ${on(wave, 2, 'ppm')}, ${waited.at('no2', 90).toFixed(2)} on day 90`
        ),
      ];
    },
  }),
];
