import { FILTER_SPECS, FISH_SPECIES_DATA, MAX_STOCKED_SIZE, PLANT_SPECIES_DATA, stockedMass, type FishSpecies, type Mortal, type PlantSpecies, type SimulationState } from '../../index.js';
import type { ReadingId } from '../../readings/index.js';
import { drawingOf, type Species } from '../draw/catalogue.js';
import { ago, total } from '../figures.js';
import { RATIONS_PER_PINCH } from '../../keeper/index.js';
import { DRIFTWOOD, GRAVEL_VAC, LIMESTONE, RINSE, type Act } from '../hands/index.js';
import type { LensId } from '../lenses/lenses.js';
import { sayGrams } from './about.js';

/** One reading as the page tells it. Every reading the engine records has an entry. */
export interface Words {
  /** What it is. */
  is: string;
  /** Why it moves. */
  why: string;
  /** What it is measured against, where no band holds it, or what says so of a tank. */
  against?: string | ((state: SimulationState) => string);
  /** What it moves downstream, nearest first. */
  moves: readonly ReadingId[];
  /** The acts tried for it where nothing is wrong with it, as they may move it either way. A condition is advised on as its species is. */
  acts: readonly Act[];
}

/** The species with the least and the most of something, as the engine has them now. */
function endsOf<S extends Species>(species: readonly S[], of: (one: S) => number): readonly [least: { many: string; is: number }, most: { many: string; is: number }] {
  const sorted = species.map((each) => ({ many: drawingOf(each).many, is: of(each) })).sort((a, b) => a.is - b.is);
  return [sorted[0]!, sorted.at(-1)!];
}

const [HARDIEST, HUNGRIEST] = endsOf(Object.keys(PLANT_SPECIES_DATA) as PlantSpecies[], (species) => PLANT_SPECIES_DATA[species].tolerableLight[0]);

/** Grams of one full grown: its body grows as the cube of its length. */
const grownMass = (species: FishSpecies): number => stockedMass(species, MAX_STOCKED_SIZE) / (MAX_STOCKED_SIZE / 100) ** 3;
const [LIGHTEST, HEAVIEST] = endsOf(Object.keys(FISH_SPECIES_DATA) as FishSpecies[], grownMass);

const TURNOVERS = Object.values(FILTER_SPECS).map(({ targetTurnover }) => targetTurnover);

/** When the last death among some kinds was, and what would be too many: of one there is no more to say than when it was. */
const sinceDeaths =
  (kinds: readonly Mortal[], tooMany: string) =>
  ({ deaths, tick }: SimulationState): string => {
    const count = total(kinds.map((kind) => deaths[kind].count));
    const when = ago(tick - Math.max(...kinds.map((kind) => deaths[kind].last ?? 0)));
    return ['No band here.', ...(count === 0 ? [tooMany] : count === 1 ? [`The one death was ${when}.`] : [`The last death was ${when}.`, tooMany])].join(' ');
  };

const CREW_MOVES = ['film', 'mulm', 'tan'] as const satisfies readonly ReadingId[];

export const WORDS: Record<ReadingId, Words> = {
  no2: {
    is: 'The halfway point: one kind of bacteria makes it out of ammonia, and another turns it into nitrate.',
    why: 'It stands only when the second falls behind the first, as in a new tank or after the filter has been off. Fish take it up through the gills, where it stops their blood carrying oxygen.',
    moves: ['fish_health', 'no3', 'nob', 'o2'],
    acts: ['waterChange', 'filter'],
  },
  tan: {
    is: 'What animals breathe out at the gills and what rots both arrive as ammonia.',
    why: 'Settled bacteria keep it near nothing, and plants take a share. Most of it is a harmless form. How much of it is poison depends on pH.',
    moves: ['nh3', 'aob', 'no2', 'kh'],
    acts: ['waterChange', 'filter', 'removeBodies', 'doseAmmonia'],
  },
  nh3: {
    is: 'The part of the ammonia that poisons.',
    why: 'pH and warmth decide how much of the total it is: about ten times more for each step of pH up. The same ammonia that passes unnoticed at pH 6.5 burns gills at 8.5.',
    moves: ['fish_health', 'cherry_shrimp_condition', 'nob', 'aob'],
    acts: ['waterChange', 'filter'],
  },
  no3: {
    is: 'Where the cycle ends. All the ammonia that the bacteria clear turns up here.',
    why: 'Plants eat some, a rich bed leaks some back, and the rest waits for a water change. Animals stand far more of it than of nitrite.',
    moves: ['plant_cond', 'film', 'green_water', 'fish_health'],
    acts: ['waterChange', 'dose'],
  },
  waste: {
    is: 'Droppings, shed leaves and algae, loose in the water.',
    why: 'It rots within days, taking oxygen as it goes and leaving ammonia behind. What does not rot first sinks into the bed or is caught by the filter.',
    moves: ['tan', 'o2', 'mulm', 'debris'],
    acts: ['filter', 'powerhead', 'scrubAlgae'],
  },
  bodies: {
    is: 'The dead that nobody has taken out.',
    why: 'A body rots where it lies, and the fish, bladder snails and shrimp pick at it. One small fish hardly shows in a large tank. Several at once foul it for everyone left.',
    moves: ['tan', 'o2', 'waste'],
    acts: ['removeBodies'],
  },
  mulm: {
    is: 'What has settled into the bed: waste, uneaten food, shed leaves.',
    why: 'It rots slowly where it lies and feeds the water as it does. Snails and shrimp graze it, and a gravel vac takes a share out with the water.',
    moves: ['tan', 'po4', 'o2', 'rotting'],
    acts: [GRAVEL_VAC],
  },
  debris: {
    is: 'What the filter has caught, sitting in its media.',
    why: 'It rots there and takes the air the bacteria beside it need. The more it holds, the less water passes, so a filter nobody opens slows down. Stopped, it rots without air, and what that leaves comes out as the filter starts again.',
    against: 'No band here. It counts by what it costs the flow, and a rinse takes nine tenths of it.',
    moves: ['filter_flow', 'media_nob', 'tan', 'o2'],
    acts: [RINSE],
  },
  rotting: {
    is: 'Everything with rotting still ahead of it: food nobody ate, loose waste, the mulm in the bed and the dirt in the filter.',
    why: 'This is ammonia that has not happened yet. Feeding fills it. Rot empties it hour by hour, and a gravel vac or a filter rinse takes it out before it can.',
    against: 'No band here. Read it beside the bacteria that will have to clear it.',
    moves: ['tan', 'o2', 'co2', 'po4'],
    acts: [GRAVEL_VAC, RINSE],
  },
  aob: {
    is: 'The bacteria that burn ammonia for a living, wherever they sit: in the filter, on the glass and in the bed.',
    why: 'They grow on the work they do and die back at a steady rate, so the colony sizes itself to what the tank is fed. It takes weeks to build and does not wait for new fish.',
    against: 'No band here. The right number is the one that leaves no ammonia standing.',
    moves: ['tan', 'no2', 'kh', 'o2'],
    acts: ['filter', 'doseAmmonia'],
  },
  nitrosomonas: {
    is: 'The first of two kinds that burn ammonia. It makes nitrite and leaves it there.',
    why: 'It is quick on plentiful ammonia, so it does the most in a new tank. As the ammonia thins out the other kind does better on the crumbs and slowly takes its place.',
    against: 'No band here. It is one of two, and either can run a tank.',
    moves: ['tan', 'no2', 'aob'],
    acts: ['doseAmmonia', 'filter'],
  },
  comammox: {
    is: 'The second kind that burns ammonia, and the only one that can carry it all the way to nitrate in one cell.',
    why: 'It is slow to grow and thrives on traces, so it takes over filters that have run for months. Sour water stops it well before it stops the other kind.',
    against: 'No band here. It is one of two, and either can run a tank.',
    moves: ['tan', 'no3', 'aob'],
    acts: ['filter'],
  },
  media_aob: {
    is: 'The ammonia bacteria that live on the filter’s media.',
    why: 'The flow brings them food and air, which is why most of them settle there. With the filter off they get neither, and die off over days.',
    against: 'No band here. Hold it against all of the ammonia bacteria to see how much rides on the filter.',
    moves: ['tan', 'no2', 'aob'],
    acts: ['filter'],
  },
  nob: {
    is: 'The bacteria that turn nitrite into nitrate and finish the job.',
    why: 'They need more air than the ammonia bacteria do, and too much ammonia slows them. So they start later in a new tank and falter first when a filter stops.',
    against: 'No band here. The right number is the one that leaves no nitrite standing.',
    moves: ['no2', 'no3', 'o2'],
    acts: ['filter', 'airPump'],
  },
  media_nob: {
    is: 'The nitrite bacteria that live on the filter’s media.',
    why: 'They live on what the flow brings. Rinse the media in tap water and the chlorine kills most of them. Rinse them in tank water and most of them stay.',
    against: 'No band here. Hold it against all of the nitrite bacteria to see how much rides on the filter.',
    moves: ['no2', 'no3', 'nob'],
    acts: ['filter'],
  },
  o2: {
    is: 'Everything alive in here breathes it, and so does everything that rots.',
    why: 'Leaves in the light make it, and the surface trades with the room all day and night. It is lowest just before the lamp comes on. Warm water holds less. What rotted without air takes its share later, once it meets some.',
    moves: ['fish_health', 'nob', 'aob', 'waste'],
    acts: ['airPump', 'filter', 'powerhead'],
  },
  co2: {
    is: 'Everything that breathes gives it off, and leaves in the light take it in.',
    why: 'It swings with the lamp and takes pH with it. Water left alone settles a little over what the room’s air holds.',
    moves: ['ph', 'plant_cond', 'film', 'o2'],
    acts: ['airPump', 'co2Generator', 'waterChange'],
  },
  ph: {
    is: 'How acid the water is.',
    why: 'It has no store of its own and moves the moment CO₂ or carbonate does. With plants it climbs all day and falls all night. The narrowest range among the animals here sets its band.',
    moves: ['nh3', 'fish_health', 'comammox', 'plant_cond'],
    acts: ['waterChange', 'airPump', 'co2Generator', LIMESTONE, DRIFTWOOD],
  },
  kh: {
    is: 'Carbonate hardness, the water’s buffer against acid.',
    why: 'The bacteria spend some of it with every bit of ammonia they burn. Tap water and limestone bring it back. When it runs out pH falls, and the bacteria stall with it.',
    moves: ['ph', 'aob', 'co2'],
    acts: ['waterChange', LIMESTONE],
  },
  gh: {
    is: 'General hardness: the calcium and magnesium in the water.',
    why: 'It comes with the tap and out of limestone. Plants take a little and fresh soil takes more. What evaporates leaves it behind. Shells and moults are built from it. The narrowest range among the animals here sets its band.',
    moves: ['fish_health', 'cherry_shrimp_condition', 'pest_snail_condition', 'plant_cond'],
    acts: ['waterChange', 'topOff', LIMESTONE],
  },
  temp: {
    is: 'How warm the water is, for everyone in it.',
    why: 'The room pulls the water toward itself and the heater puts back what is lost. Too warm, a fish burns food faster than it can take it in, and starves on a full ration. Further out, cold and heat injure it within days.',
    moves: ['o2', 'fish_health', 'fish_reserve', 'nh3', 'waste'],
    acts: ['heater', 'waterChange'],
  },
  level: {
    is: 'How full the tank is.',
    why: 'Only water leaves as vapour. Everything dissolved in it stays and grows stronger until the next top-off.',
    moves: ['no3', 'gh', 'kh', 'fish_health'],
    acts: ['topOff', 'ato', 'lid'],
  },
  filter_flow: {
    is: 'How much water the filter passes as it stands, not what it is rated for.',
    why: 'It carries food and air to the bacteria inside, and stirs the surface that gases cross. The dirt it catches slows it down.',
    against: `No band here. A filter is rated to turn the tank over ${Math.min(...TURNOVERS)} to ${Math.max(...TURNOVERS)} times an hour, by its kind.`,
    moves: ['media_aob', 'media_nob', 'o2', 'debris'],
    acts: [RINSE, 'filter'],
  },
  light: {
    is: 'What is left of the lamp’s light when it reaches the bed in the open.',
    why: 'The water takes its share on the way down, and more once it turns green. A deep tank keeps less of the same lamp.',
    against: `No band here. Each plant has its own need, from ${HARDIEST.is} PAR for ${HARDIEST.many} to ${HUNGRIEST.is} for ${HUNGRIEST.many}.`,
    moves: ['floor_par', 'plant_cond', 'film', 'o2'],
    acts: ['light', 'waterChange'],
  },
  floor_par: {
    is: 'What the lamp leaves on the floor once the water and every leaf above have had theirs.',
    why: 'A carpet lives on this figure. It falls as the plants fill in, and a trim gives it back.',
    against: `No band here. The hardiest plant lives from ${HARDIEST.is} PAR, and under 2 the floor is dark.`,
    moves: ['plant_cond', 'film'],
    acts: ['trimPlants', 'light', 'removePlant'],
  },
  shade: {
    is: 'The share of the light that leaves take before it reaches the floor.',
    why: 'It grows with every leaf and drops with a trim. It keeps algae down, and it can starve whatever grows low.',
    against: 'No band here. Past 80% whatever grows under the leaves stands in the dark.',
    moves: ['floor_par', 'film', 'plant_cond'],
    acts: ['trimPlants', 'removePlant', 'addPlant'],
  },
  cover: {
    is: 'The floor the plants stand on, as a share of all there is.',
    why: 'Each plant takes more of it as it grows. Past the whole floor they stand in each other’s light.',
    against: 'No band here. How much of the floor to plant is yours to choose.',
    moves: ['shade', 'no3', 'fry', 'plant_cond'],
    acts: ['addPlant', 'trimPlants', 'removePlant'],
  },
  po4: {
    is: 'One of the four foods plants and algae are built from.',
    why: 'It comes in with the fish food, at the gills and out of what rots. Plants need little of it, so a stocked tank rarely runs short. Beds bind some and give it back.',
    moves: ['plant_cond', 'film', 'green_water'],
    acts: ['waterChange', 'dose'],
  },
  k: {
    is: 'Potassium, the plant food that fish bring least of for what plants need.',
    why: 'Most of it comes from a bottle or from tabs in the bed. A planted tank that is never dosed runs short of it.',
    against: 'No band here. No amount a keeper would dose does harm, and only having none does.',
    moves: ['plant_cond', 'film'],
    acts: ['dose', 'autoDoser', 'waterChange'],
  },
  fe: {
    is: 'Iron, the plant food needed in traces.',
    why: 'It comes with fertilizer and leaves the water by itself, as rust that settles into the bed. So it has to be given little and often.',
    against: 'No band here. No amount a keeper would dose does harm, and only having none does.',
    moves: ['plant_cond', 'film'],
    acts: ['dose', 'autoDoser', 'waterChange'],
  },
  green_water: {
    is: 'Algae adrift in the water, thick enough to colour it at the far end of this scale.',
    why: 'It sinks all the time, and outgrows that only in strong light, long days, rich water and few plants. It shades everything under it. Thriving plants hold it back.',
    moves: ['light', 'o2', 'co2', 'mulm'],
    acts: ['waterChange', 'light', 'addPlant'],
  },
  film: {
    is: 'Algae on every lit surface, leaves included.',
    why: 'It lives on what light and food the plants leave. Snails and shrimp graze it, and a scrub takes what is on the glass.',
    moves: ['plant_cond', 'nerite_mass', 'o2', 'waste'],
    acts: ['scrubAlgae', 'light'],
  },
  food: {
    is: 'What was fed and has not been eaten yet.',
    why: 'Fish find a meal at once, and snails and shrimp find the rest slowly. What is left after that sinks, or is caught by the filter, and rots.',
    against: `No band here. A keeper’s pinch is ${RATIONS_PER_PINCH === 2 ? 'twice' : `${RATIONS_PER_PINCH} times`} what the fish eat in a day, so some of it is always left over.`,
    moves: ['fish_reserve', 'rotting', 'tan', 'pest_snail_mass'],
    acts: ['feed', 'autoFeeder'],
  },
  fish: {
    is: 'Every fish in the tank, fry among them.',
    why: 'You add them and take them out. Some kinds breed here, and the larger hunt the smaller.',
    against: 'No band here. What a tank can carry is told by its ammonia and its oxygen.',
    moves: ['tan', 'o2', 'waste', 'food'],
    acts: ['addFish', 'removeFish'],
  },
  fry: {
    is: 'The young that are still under half their grown length.',
    why: 'Most are eaten in their first days by anything with a mouth wide enough. Leaves and stones are what hides them.',
    against: 'No band here. Most tanks have none, and a guppy tank can have dozens.',
    moves: ['fish', 'tan'],
    acts: ['sellFry'],
  },
  fish_health: {
    is: 'The condition of the fish, all of them averaged: the buffer each has between dying and thriving.',
    why: 'Good water and a full reserve raise it on what is missing. Every harm takes its points by the hour, and several small ones add up. At nothing the fish dies.',
    moves: ['fish', 'bodies'],
    acts: [],
  },
  animals_died: {
    is: 'Fish that died here, whatever killed them, and colonies of snails or shrimp that died out. Those you took out are not counted.',
    why: 'A body left in the tank rots, and what it gives off can take the next one with it.',
    against: sinceDeaths(['fish', 'colonies'], 'Age takes one now and then, and several in a week is something wrong.'),
    moves: ['bodies', 'tan', 'fish'],
    acts: [],
  },
  fish_mass: {
    is: 'What one fish here weighs, on average.',
    why: 'A fish grows on what its reserve can spare after its keep. The figure falls when small ones are born or large ones go.',
    against: `No band here. Full grown, ${LIGHTEST.many} weigh ${sayGrams(LIGHTEST.is)} each and ${HEAVIEST.many} ${sayGrams(HEAVIEST.is)}.`,
    moves: ['tan', 'o2', 'waste'],
    acts: ['feed', 'removeFish'],
  },
  fish_reserve: {
    is: 'The food each fish has stored in its body, as a share of all it can hold.',
    why: 'It pays for keep first, then for growth, eggs and repair. It drains for weeks before a hungry fish begins to look it.',
    moves: ['fish_health', 'fish_mass', 'fry'],
    acts: ['feed', 'autoFeeder'],
  },
  pest_snail_mass: {
    is: 'All of the bladder snails together, by weight.',
    why: 'They breed on what is left over. Feed too much and they follow. Feed less, and hungry snails thin out by themselves.',
    against: 'No band here. How many there are says how much food goes uneaten.',
    moves: CREW_MOVES,
    acts: [{ hand: 'removeColony', settings: { species: 'pest_snail' } }],
  },
  pest_snail_condition: {
    is: 'The condition of the bladder snails, told for the colony as one.',
    why: 'Hunger lowers it, and so does soft or sour water, which eats at their shells. Under full condition the colony thins, faster the lower it stands.',
    moves: ['pest_snail_mass', 'bodies'],
    acts: [],
  },
  nerite_mass: {
    is: 'All of the nerites together, by weight.',
    why: 'They live on film almost alone. Their eggs never hatch in fresh water, so the colony only grows when you add to it, and age takes a few each season.',
    against: 'No band here. As many as the film can feed is enough.',
    moves: ['film', 'tan'],
    acts: [{ hand: 'addColony', settings: { species: 'nerite' } }, { hand: 'removeColony', settings: { species: 'nerite' } }],
  },
  nerite_condition: {
    is: 'The condition of the nerites, told for the colony as one.',
    why: 'A glass scrubbed too clean starves them, and soft or sour water wears their shells. Under full condition the colony thins.',
    moves: ['nerite_mass', 'film', 'bodies'],
    acts: [],
  },
  cherry_shrimp_mass: {
    is: 'All of the cherry shrimp together, by weight.',
    why: 'They breed until food or room runs out. Any fish that can swallow one will, the young first of all.',
    against: 'No band here. A breeding colony finds its own number.',
    moves: CREW_MOVES,
    acts: [{ hand: 'addColony', settings: { species: 'cherry_shrimp' } }, { hand: 'removeColony', settings: { species: 'cherry_shrimp' } }],
  },
  cherry_shrimp_condition: {
    is: 'The condition of the cherry shrimp, told for the colony as one.',
    why: 'They mind ammonia and nitrite long before a fish does. In soft water their moults fail. Under full condition the colony thins, faster the lower it stands.',
    moves: ['cherry_shrimp_mass', 'bodies'],
    acts: [],
  },
  amano_shrimp_mass: {
    is: 'All of the amano shrimp together, by weight.',
    why: 'They eat leftovers and graze film harder than any other shrimp. Their young need brackish water, so the colony only grows when you add to it.',
    against: 'No band here. As many as the leftovers and the film can feed is enough.',
    moves: CREW_MOVES,
    acts: [{ hand: 'addColony', settings: { species: 'amano_shrimp' } }, { hand: 'removeColony', settings: { species: 'amano_shrimp' } }],
  },
  amano_shrimp_condition: {
    is: 'The condition of the amano shrimp, told for the colony as one.',
    why: 'They mind ammonia and nitrite long before a fish does. In soft water their moults fail. Under full condition the colony thins, faster the lower it stands.',
    moves: ['amano_shrimp_mass', 'bodies'],
    acts: [],
  },
  plants: {
    is: 'Every plant in the tank, each patch, crown or clump counted as one.',
    why: 'A plant with food to spare sends out young ones of its own, so the count can climb without you.',
    against: 'No band here. The floor sets the most there is room for.',
    moves: ['cover', 'o2', 'no3', 'film'],
    acts: ['addPlant', 'removePlant'],
  },
  plants_died: {
    is: 'Plants that starved or were harmed to death here. Those you pulled are not counted.',
    why: 'A dead plant turns to waste all at once, and rots.',
    against: sinceDeaths(['plants'], 'The odd loss is normal, and half a planting is not.'),
    moves: ['waste', 'tan', 'plants'],
    acts: [],
  },
  plant_size: {
    is: 'All the plants together, counted as full-grown ones: two half-grown make one.',
    why: 'They grow on light, carbon and food, and shed leaves when they are doing badly. This is how much plant there is to take ammonia and make oxygen.',
    against: 'No band here. It should hold or climb between trims.',
    moves: ['o2', 'no3', 'shade', 'tan'],
    acts: ['trimPlants', 'addPlant'],
  },
  plant_cond: {
    is: 'The condition of the plants, all of them averaged.',
    why: 'Light fills a plant’s reserve, and the reserve pays for its keep and its repair. Short of light or food it lives on what it has stored, then sheds leaves.',
    moves: ['plant_size', 'waste', 'o2', 'film'],
    acts: [],
  },
};

/** What a reading no band holds is measured against, as this tank has it. */
export function sayAgainst(reading: ReadingId, state: SimulationState): string {
  const { against = 'Nothing that lives here sets a band for it.' } = WORDS[reading];
  return typeof against === 'string' ? against : against(state);
}

/** Each lens as its stretch of the page opens. */
export const STRETCHES: Record<LensId, { about: string; says: string }> = {
  cycle: {
    about: 'waste to nitrate',
    says: 'Fish and rot make ammonia. One kind of bacteria turns it into nitrite and another into nitrate. Plants and water changes take what is left.',
  },
  breath: {
    about: 'oxygen and CO₂',
    says: 'Fish, plants, rot and bacteria all breathe the same oxygen. By day the leaves make more than everyone uses. The surface trades the rest with the room.',
  },
  buffer: {
    about: 'pH, KH, GH',
    says: 'pH is read off two things at once: CO₂ pulls it down and carbonate holds it up. What spends the carbonate decides how long that lasts.',
  },
  water: {
    about: 'warmth, level, flow',
    says: 'Warmth sets the pace of everything alive in here. Flow brings it what it needs, and the water itself slowly leaves for the room.',
  },
  light: {
    about: 'and plant food',
    says: 'Light falls through water and leaves and pays for all plant growth, as long as the food for it is there. Algae live on whatever is left over.',
  },
  life: {
    about: 'fish and plants',
    says: 'Every animal and plant has a condition from 0 to 100. Good water raises it and harm lowers it. A reserve of food pays for keep first, then for growth, young and repair.',
  },
};
