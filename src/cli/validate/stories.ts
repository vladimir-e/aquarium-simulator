import type { HardscapeType, SimulationState, TunableConfig } from '../../simulation/index.js';
import { OXYGEN_EDGE } from '../../simulation/livestock/tolerance.js';
import type { Device, Schedule, ScheduleEntry } from '../../keeper/index.js';
import { COMMUNITY, NANO_SHRIMP, OVERCROWDED, change, fish, ration, scape, scrub, topOff, weekly, type Recipe } from '../../presets/authoring.js';
import { BETTA_NANO, GUPPY_PAIR, HOT, LONG_DAYS_PLANTED, LONG_DAYS_SPARSE, LOW_FLOW, OLD_TANK, SNAIL_BOOM, cycled } from '../scenarios/recipes.js';
import { withEvent } from '../scenarios/schedule-flags.js';
import { overfed, setup, type Setup } from '../scenarios/setups.js';
import type { Check, Open } from './check.js';
import { live, type Life, type Moment } from './life.js';

export interface Told {
  checks: Check[];
  faults: string[];
}

export interface Story {
  id: string;
  tells: string;
  tell: (config: TunableConfig) => Told;
}

interface Telling<Tank extends string> extends Omit<Story, 'tell'> {
  days: number;
  /** Hours between readings: 1 when left out, for what is over within a day. */
  sampleEvery?: number;
  /** The tanks it is told by, each kept from its opening. */
  tanks: Record<Tank, Setup>;
  /** What must happen, as relations over what they lived through. */
  check: (lives: Record<Tank, Life>) => Check[];
}

function story<Tank extends string>({ days, sampleEvery = 1, tanks, check, ...rest }: Telling<Tank>): Story {
  return {
    ...rest,
    tell: (config): Told => {
      const lived = (Object.entries(tanks) as [Tank, Setup][]).map(([tank, kept]) => [tank, live(kept, days, sampleEvery, config)] as const);
      const lives = Object.fromEntries(lived.map(([tank, { life }]) => [tank, life])) as Record<Tank, Life>;
      return { checks: check(lives), faults: lived.flatMap(([, { faults }]) => faults) };
    },
  };
}

const says = (what: string, holds: boolean, seen: string, open?: Open): Check => ({ says: what, holds, seen, ...(open && { open }) });
/** A figure to so many places, never a minus before nothing; a dash where there was none to read. */
const fixed = (value: number, digits: number): string => (Number.isNaN(value) ? '—' : value.toFixed(digits).replace(/^-(0\.?0*)$/, '$1'));
const first = (day: number): string => (day === Infinity ? 'none died' : `the first on day ${day}`);
const on = ({ value, day }: Moment, digits: number, unit: string): string => `${fixed(value, digits)} ${unit} on day ${day}`;
const percent = (share: number): string => `${fixed(100 * share, 0)} %`;

const withDay = (kept: Setup, entry: ScheduleEntry): Setup => ({
  ...kept,
  keeper: { ...kept.keeper, schedule: withEvent(kept.keeper.schedule, entry) },
});

/** A 20 gal like the low-flow tank with a tap or a scape of its own, `life` days in and kept by `schedule` from there. */
const plainTank = (id: string, tank: Partial<Recipe['tank']>, days: number, schedule: Schedule): Setup => ({
  ...setup(id, id, { ...LOW_FLOW, id, tank: { ...LOW_FLOW.tank, tankCapacity: 75, ...tank }, life: days === 0 ? [] : cycled(days), age: days }),
  keeper: { schedule },
});

const NEW_TANK: Setup = {
  ...setup('new-tank', '30 gal on a sponge filter, filled today, six guppies in this evening', { ...LOW_FLOW, id: 'new-tank', life: [], age: 0 }),
  keeper: { schedule: [...fish(1, 'guppy', 6, { sex: 'male' }), weekly(change(0.25)), scrub, topOff, ration()] },
};

const TETRAS = 10;
/** Ten neons in on the first evening and no water changed after, in soft water that keeps to their pH. */
const tetrasIn = (id: string, days: number): Setup =>
  plainTank(id, { tapKh: 3 }, days, [...fish(1, 'neon_tetra', TETRAS, { sex: 'female' }), scrub, topOff, ration()]);

const GUPPIES = 6;
/** Neons and guppies in a cycled tank on a tap of this much KH, its GH within both their ranges. */
const mixedOn = (tapKh: number): Setup =>
  plainTank(`tap-kh-${tapKh}`, { tapKh, tapGh: 8 }, 42, [
    ...fish(1, 'neon_tetra', TETRAS, { sex: 'female' }),
    ...fish(1, 'guppy', GUPPIES, { sex: 'male' }),
    weekly(change(0.25)),
    scrub,
    topOff,
    ration(),
  ]);

const scapedWith = (...pieces: HardscapeType[]): Setup =>
  plainTank(`scaped-${pieces[0] ?? 'bare'}`, { tapKh: 1, tapGh: 2, hardscape: scape(...pieces) }, 0, [weekly(change(0.25)), topOff]);

const uncut = (kept: Setup): Setup => ({
  ...kept,
  keeper: { ...kept.keeper, schedule: kept.keeper.schedule.filter(({ action: { type } }) => type !== 'trimPlants' && type !== 'thinPlanting') },
});

const without = (device: Device, kept: Setup): Setup => withDay(kept, { on: 1, action: { type: 'switchOff', device } });

const crowd = setup('overcrowded', 'the overcrowded preset', OVERCROWDED);
const community = setup('community', 'the community preset', COMMUNITY);
const betta = setup('betta-nano', '5 gal nano, one betta', BETTA_NANO);
const snails = setup('snail-boom', 'ten bladder snails just in with small fish', SNAIL_BOOM);

/** Every fish in the tank has come to the end of its life: the engine finds it dead of old age within the hour. */
const oldAge = (tank: SimulationState): SimulationState => ({ ...tank, fish: tank.fish.map((f) => ({ ...f, survivalDraw: 1 })) });

const airPumped = (tank: SimulationState): SimulationState => ({
  ...tank,
  equipment: { ...tank.equipment, airPump: { ...tank.equipment.airPump, enabled: true } },
});

const inCoolRoom = (tank: SimulationState): SimulationState => ({ ...tank, environment: { ...tank.environment, roomTemperature: 25 } });

const jungle = uncut(setup('long-days-planted', 'a planted floor nobody cuts', LONG_DAYS_PLANTED));
const cooked = setup('hot', 'a planted community in a 90 °F room', HOT);

const RESCUE_DAY = 300;
const OUTAGE = { on: 10, days: 4 };
const BACK_ON = OUTAGE.on + OUTAGE.days + 1;

/** Growth of a population over the last 60 days of a run, a month on the month before it. */
const lastMonth = (life: Life, id: 'fish' | 'cherry_shrimp_mass', days: number): number =>
  life.mean(id, days - 29, days) / life.mean(id, days - 59, days - 30) - 1;

/** A month's growth under this is a population that has stopped growing, its broods coming and going. */
const LEVEL = 0.1;

export const STORIES: readonly Story[] = [
  story({
    id: 'new-tank-cycles',
    tells: 'A new tank cycles',
    days: 90,
    tanks: { tank: NEW_TANK },
    check: ({ tank }) => {
      const [ammonia, nitrite] = [tank.peak('tan'), tank.peak('no2')];
      const [nh3, no2] = [tank.peak('nh3', 80), tank.peak('no2', 80)];
      const [before, after] = [tank.at('no3', ammonia.day), tank.at('no3', 90)];
      return [
        says('ammonia peaks, then falls', tank.at('tan', 90) < ammonia.value / 4, `total ${on(ammonia, 2, 'ppm')}, ${tank.at('tan', 90).toFixed(2)} on day 90`),
        says('nitrite peaks after it, then falls', nitrite.day > ammonia.day && tank.at('no2', 90) < nitrite.value / 4, `${on(nitrite, 2, 'ppm')}, ${tank.at('no2', 90).toFixed(2)} on day 90`),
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
    id: 'uncycled-water-poisons',
    tells: 'Fish put in an uncycled tank, its water never changed, sicken and die, and the same fish in a cycled one do not',
    days: 45,
    tanks: { uncycled: tetrasIn('uncycled', 0), cycled: tetrasIn('cycled', 42) },
    check: ({ uncycled, cycled: safe }) => {
      const [ammonia, nitrite] = [uncycled.peak('nh3'), uncycled.at('no2', uncycled.firstLoss)];
      const [sick, well] = [uncycled, safe].map((tank) => tank.low('fish_health', 2, uncycled.firstLoss - 1).value) as [number, number];
      return [
        says(
          'free ammonia passes its alert line, and in the cycled tank neither toxin does',
          ammonia.value > uncycled.lines.ammonia && safe.peak('nh3').value < safe.lines.ammonia && safe.peak('no2').value < safe.lines.nitrite,
          `${on(ammonia, 3, 'ppm')} of ${uncycled.lines.ammonia.toFixed(3)}, against ${safe.peak('nh3').value.toFixed(3)}`
        ),
        says('the fish sicken, and in the cycled tank do not', sick < well / 2 && well > 90, `health down to ${sick.toFixed(0)} % before the first death, against ${well.toFixed(0)}`),
        says(
          'they die after the ammonia has peaked, in nitrite past its line',
          uncycled.firstLoss > ammonia.day && nitrite > uncycled.lines.nitrite,
          `${first(uncycled.firstLoss)}, NO₂ at ${fixed(nitrite, 2)} of ${uncycled.lines.nitrite.toFixed(2)}`
        ),
        says(
          'most are lost, and in the cycled tank none',
          uncycled.at('fish', 45) < TETRAS / 2 && safe.at('fish', 45) === TETRAS,
          `${uncycled.at('fish', 45)} of ${TETRAS} left, against ${safe.at('fish', 45)}`
        ),
      ];
    },
  }),
  story({
    id: 'overfeeding-crashes',
    tells: 'Overfeeding crashes a full tank: the overcrowded preset at five times its ration',
    days: 21,
    tanks: { rationed: crowd, overfed: overfed(5, crowd), aired: { ...overfed(5, crowd), befalls: airPumped } },
    check: ({ rationed, overfed: fouled, aired }) => {
      const [waste, least] = [fouled.peak('waste'), fouled.low('o2')];
      const [nh3, held] = [fouled.peak('nh3'), rationed.peak('nh3')];
      const [left, kept] = [fouled.at('fish', 21) / fouled.at('fish', 1), rationed.at('fish', 21) / rationed.at('fish', 1)];
      return [
        says('waste piles up', waste.value > 5 * rationed.peak('waste').value, `${on(waste, 1, 'g')} against ${rationed.peak('waste').value.toFixed(1)}`),
        says(
          'free ammonia passes its alert line, and on the ration never does',
          nh3.value > fouled.lines.ammonia && held.value < rationed.lines.ammonia,
          `${on(nh3, 3, 'ppm')} against ${held.value.toFixed(3)}, the line ${fouled.lines.ammonia.toFixed(3)}`
        ),
        says(
          'oxygen sags under what fish need, and on the ration never does',
          least.value < OXYGEN_EDGE && rationed.low('o2').value > OXYGEN_EDGE,
          `${on(least, 1, 'mg/L')} against ${rationed.low('o2').value.toFixed(1)}`
        ),
        says('fish die, and on the ration live', left < 0.5 && kept > 0.9, `${percent(left)} alive against ${percent(kept)}`),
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
    tells: 'An ordinary community tank fed five times its ration for two months fouls',
    days: 60,
    tanks: { rationed: community, overfed: overfed(5, community) },
    check: ({ rationed, overfed: fouled }) => {
      const [nitrate, usual, nh3, line] = [fouled.peak('no3').value, rationed.peak('no3').value, fouled.peak('nh3'), fouled.lines.ammonia];
      const [alive, health] = [fouled.at('fish', 60) / fouled.at('fish', 1), fouled.low('fish_health').value];
      return [
        says('nitrate climbs to several times what the ration leaves', nitrate > 3 * usual, `${nitrate.toFixed(0)} ppm against ${usual.toFixed(0)}`),
        says(
          'free ammonia passes its line and the fish sicken or die',
          nh3.value > line && (health < 80 || alive < 0.9),
          `${on(nh3, 3, 'ppm')} of ${line.toFixed(3)}, ${percent(alive)} alive, health never under ${health.toFixed(0)} %`,
          {
            asks: 'does an ordinary tank shrug off five times its food for two months?',
            excuses: 'free ammonia at a third of its line or more',
            within: nh3.value > line / 3,
          }
        ),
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
        says('the sparse tank ends far more covered in algae', open > 3 * shaded, `coverage ${open.toFixed(0)} against ${shaded.toFixed(0)}, film and green water together`),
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
    tells: 'Alkaline water wears down neon tetras, whose range ends at pH 8, and not guppies, whose runs to 8.5 and who are hardier past it',
    days: 60,
    tanks: { soft: mixedOn(2), alkaline: mixedOn(20) },
    check: ({ soft, alkaline }) => {
      const [neons, guppies] = (['neon_tetra', 'guppy'] as const).map((species) => [alkaline.alive(species, 60), soft.alive(species, 60)]) as [[number, number], [number, number]];
      return [
        says('the tap sets the pH out of the neons’ range, and the soft one keeps it in', alkaline.low('ph', 2).value > 8.3 && soft.peak('ph').value < 8, `never under ${alkaline.low('ph', 2).value.toFixed(2)} against never over ${soft.peak('ph').value.toFixed(2)}`),
        says('the tank’s health falls away', alkaline.low('fish_health', 2).value < 0.8 * soft.low('fish_health', 2).value, `down to ${alkaline.low('fish_health', 2).value.toFixed(0)} % against ${soft.low('fish_health', 2).value.toFixed(0)}`),
        says('most of the neons die of it, and in soft water none', neons[0] < neons[1] / 2 && neons[1] === TETRAS, `${neons[0]} of ${TETRAS} left against ${neons[1]}`),
        says('it costs the guppies next to nothing', guppies[0] > 0.75 * guppies[1], `${guppies[0]} of ${GUPPIES} left against ${guppies[1]}`),
      ];
    },
  }),
  story({
    id: 'hot-water-cooks',
    tells: 'A tank cooking at 90 °F loses its cool-water fish and its carpet and keeps its hardy ones, and in a cool room loses nothing',
    days: 90,
    tanks: { hot: cooked, cool: { ...cooked, befalls: inCoolRoom } },
    check: ({ hot, cool }) => {
      const kept = (tank: Life, species: Parameters<Life['alive']>[0]): number => tank.alive(species, 90) / tank.alive(species, 1);
      const told = (species: Parameters<Life['alive']>[0]): string => `${hot.alive(species, 1)} → ${hot.alive(species, 90)}, cool ${cool.alive(species, 90)}`;
      return [
        says('the neons and corydoras die', kept(hot, 'neon_tetra') < 0.5 && kept(hot, 'corydoras') < 0.5, `neons ${told('neon_tetra')}; corydoras ${told('corydoras')}`),
        says('the guppies live', kept(hot, 'guppy') > 0.8, told('guppy')),
        says('the carpet dies', kept(hot, 'monte_carlo') < 0.5, told('monte_carlo')),
        says('the java fern lives', kept(hot, 'java_fern') >= 1, told('java_fern')),
        says('in a cool room all of them live', (['neon_tetra', 'corydoras', 'guppy', 'monte_carlo', 'java_fern'] as const).every((species) => kept(cool, species) > 0.8), `${cool.at('fish', 90)} of ${cool.at('fish', 1)} fish`),
      ];
    },
  }),
  story({
    id: 'old-tank-collapses',
    tells: 'An old tank’s pH collapses on soft water and a tenth changed a month, and a rescue change turns its ammonium toxic',
    days: RESCUE_DAY + 3,
    tanks: {
      tank: withDay(setup('old-tank', 'soft tap, changed 10 % a month', OLD_TANK), {
        on: RESCUE_DAY,
        action: { type: 'waterChange', amount: 0.5, tapKh: 5 },
      }),
    },
    check: ({ tank }) => {
      const spent = tank.at('kh', RESCUE_DAY);
      const quiet = tank.peak('nh3', 90, RESCUE_DAY - 1);
      const spike = tank.peak('nh3', RESCUE_DAY);
      const [tan, line] = [tank.at('tan', RESCUE_DAY), tank.lines.ammonia];
      return [
        says('KH runs out', spent < 0.1, `${fixed(tank.at('kh', 1), 2)} → ${fixed(spent, 2)} dKH`),
        says('pH drops under 6.5', tank.at('ph', RESCUE_DAY) < 6.5, `${tank.at('ph', 1).toFixed(2)} → ${tank.at('ph', RESCUE_DAY).toFixed(2)}`),
        says('total ammonia stands high while the free form stays under its line', tan > 1 && quiet.value < line, `total ${tan.toFixed(1)} ppm, free to ${quiet.value.toFixed(3)} of ${line.toFixed(3)}`),
        says(
          'the acid takes the angelfish, whose range ends at pH 6, and leaves the neons, whose runs to 5',
          tank.alive('angelfish', RESCUE_DAY) < tank.alive('angelfish', 1) / 2 && tank.alive('neon_tetra', RESCUE_DAY) > 0.9 * tank.alive('neon_tetra', 1),
          `angelfish ${tank.alive('angelfish', 1)} → ${tank.alive('angelfish', RESCUE_DAY)}, neons ${tank.alive('neon_tetra', 1)} → ${tank.alive('neon_tetra', RESCUE_DAY)}`
        ),
        says('changing half for harder water spikes free ammonia past it', spike.value > line, `${on(spike, 3, 'ppm')}`),
      ];
    },
  }),
  story({
    id: 'filter-off',
    tells: 'A filter left off four days crashes the colony, and it is weeks growing back',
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
      return [
        says('the colony on the media collapses', share(BACK_ON - 1) < 0.1, `${percent(share(BACK_ON - 1))} of the running tank's on day ${BACK_ON - 1}`),
        says('ammonia rises half again past anything the tank stood at before, or the running tank does', ammonia.value > 1.5 * usual('tan'), `total ${on(ammonia, 2, 'ppm')} against ${usual('tan').toFixed(2)}`),
        says('nitrite rises past them too', nitrite.value > 1.5 * usual('no2'), `${on(nitrite, 2, 'ppm')} against ${usual('no2').toFixed(2)}`),
        says('it recovers over weeks', week < 0.5 && end > 0.7, `${percent(week)} a week after the restart, ${percent(end)} on day 60`),
      ];
    },
  }),
  story({
    id: 'dead-fish-fouls',
    tells: 'A dead fish fouls a small tank unless it is taken out',
    days: 14,
    tanks: { living: betta, left: { ...betta, befalls: oldAge } },
    check: ({ living, left }) => {
      const [body, before] = [left.peak('tan'), living.peak('tan')];
      const [rotting, usual, weighed] = [left.peak('waste', 1, 1), living.peak('waste', 1, 1), living.at('fish_mass', 1)];
      return [
        says('left in, it raises ammonia well over what the fish did alive', left.tallies.deaths === 1 && body.value > 3 * before.value, `total ${on(body, 3, 'ppm')} against ${before.value.toFixed(3)}`),
        says('its body lies whole for a day, to be taken out', rotting.value < usual.value + weighed / 20, `${rotting.value.toFixed(2)} g of waste in the water the day it dies against ${usual.value.toFixed(2)}`, {
          asks: 'can a keeper remove a body before it fouls the water?',
          excuses: 'no more waste than the fish weighed',
          within: rotting.value < weighed,
        }),
      ];
    },
  }),
  story({
    id: 'guppies-find-their-population',
    tells: 'A guppy pair left to breed finds its population',
    days: 300,
    sampleEvery: 24,
    tanks: { tank: setup('guppy-pair', '30 gal, a guppy pair', GUPPY_PAIR) },
    check: ({ tank }) => {
      const growth = lastMonth(tank, 'fish', 300);
      return [
        says('the pair multiplies', tank.at('fish', 300) > 5, `${tank.at('fish', 1)} → ${tank.at('fish', 150)} by day 150 → ${tank.at('fish', 300)}`),
        says('and levels off', Math.abs(growth) < LEVEL, `${percent(growth)} over the last month`, {
          asks: 'does crowding have to hold a livebearer’s numbers: fewer or no broods, or fry the adults eat?',
          excuses: 'growing by under half a month',
          within: growth > 0 && growth < 0.5,
        }),
      ];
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
        says('and levels off', Math.abs(late) < LEVEL && grams(400) > grams(1), `${percent(late)} over the last month, ${grams(1).toFixed(2)} → ${grams(400).toFixed(2)} g`),
      ];
    },
  }),
  story({
    id: 'snails-follow-the-food',
    tells: 'A snail boom follows the food: three times the ration against the ration',
    days: 120,
    sampleEvery: 24,
    tanks: { rationed: snails, overfed: overfed(3, snails) },
    check: ({ rationed, overfed: fed }) => {
      const [few, many] = [rationed, fed].map((tank) => tank.at('pest_snail_mass', 120)) as [number, number];
      const start = fed.at('pest_snail_mass', 1);
      return [
        says('overfed, the snails boom', many > 3 * start, `${start.toFixed(2)} → ${many.toFixed(2)} g`),
        says('and end several times what the ration feeds', many > 3 * few, `${many.toFixed(2)} g against ${few.toFixed(2)}`),
        says(
          'on the ration a handful live on',
          rationed.alive('pest_snail', 120) >= 1,
          `${rationed.alive('pest_snail', 1)} → ${rationed.alive('pest_snail', 14)} in two weeks → ${rationed.alive('pest_snail', 120)}`,
          {
            asks: 'does a tank fed only what its fish eat starve out its last snail, or do mulm and droppings keep a handful going?',
            excuses: 'a snail left after two weeks',
            within: rationed.alive('pest_snail', 14) >= 1,
          }
        ),
      ];
    },
  }),
];
