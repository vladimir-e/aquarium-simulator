import type { Cause, LoneCause, PartOf } from '../../index.js';
import type { HAND, Told, ToldCause } from '../run/hour.js';

/** Words for every cause, and for each of its parts where it is never told without one. */
type Words = { [C in LoneCause | 'keeper' | typeof HAND]: string } & { [C in Exclude<Cause, LoneCause | 'keeper'>]: Record<PartOf<C>, string> };

/** What the engine calls a cause and its part, in a reader's words. */
const WHO: Words = {
  keeper: 'the keeper',
  hand: 'your hands',
  'gill-excretion': { fish: 'the fish', colonies: 'the snails and shrimp' },
  decomposition: { food: 'rotting food', waste: 'rotting waste', carrion: 'rotting bodies', mulm: 'rot in the bed', debris: 'rot in the filter' },
  'nitrogen-cycle-aob': { media: 'the bacteria in the filter', surface: 'the bacteria on the glass', bed: 'the bacteria in the bed' },
  'nitrogen-cycle-comammox': { media: 'the slow bacteria in the filter that clear nitrite', surface: 'the slow bacteria on the glass that clear nitrite', bed: 'the slow bacteria in the bed that clear nitrite' },
  'nitrogen-cycle-nob': { media: 'the bacteria in the filter that clear nitrite', surface: 'the bacteria on the glass that clear nitrite', bed: 'the bacteria in the bed that clear nitrite' },
  'nitrogen-cycle-growth': 'bacteria growing',
  'nitrogen-cycle-death': 'bacteria dying back',
  'nitrogen-cycle-drift': 'bacteria settling and shedding',
  uptake: { plants: 'the plants', algae: 'the algae' },
  photosynthesis: 'leaves in the light',
  spores: 'algae settling in',
  respiration: 'the breathing of plants and algae',
  'fish-respiration': 'the breathing of the fish',
  'fish-digestion': 'the fish digesting',
  'fish-broods': 'the fish carrying their young',
  'colony-respiration': 'the breathing of snails and shrimp',
  'colony-digestion': 'snails and shrimp digesting',
  'airless-rot': 'rot that ran out of air',
  'gas-exchange-o2': 'the surface',
  'gas-exchange-co2': 'the surface',
  evaporation: 'evaporation',
  'co2-generator': 'the CO₂ system',
  bicarbonate: 'the water’s carbonate',
  calcite: 'limestone',
  'driftwood-acid': 'tannins from the driftwood',
  'substrate-buffer': 'the soil',
  'substrate-leak': 'the bed',
  'substrate-binding': 'the bed',
  'root-uptake': 'the roots',
  heater: 'the heater',
  'temperature-drift': 'the room',
  ato: 'the top-off',
  'auto-doser': 'the doser',
  'auto-feeder': 'the feeder',
  feeding: { fish: 'the fish', colonies: 'the snails and shrimp' },
  scavenging: { fish: 'the fish', colonies: 'the snails and shrimp' },
  grazing: 'grazing snails and shrimp',
  settling: { food: 'food that sank', waste: 'waste that sank' },
  filter: { food: 'food caught in the filter', waste: 'waste caught in the filter', debris: 'rot held in the filter' },
  'fish-metabolism': 'droppings from the fish',
  'colony-metabolism': 'droppings from snails and shrimp',
  'fish-milt': 'spawning fish',
  'fish-death': 'fish that died',
  'colony-death': 'snails and shrimp that died',
  'plant-death': 'plants that died',
  'plant-shedding': 'leaves the plants shed',
  'algae-shedding': 'algae coming loose',
  'algae-death': 'algae that died',
  'algae-settling': 'algae that sank',
  'dead-eggs': 'eggs that died',
};

/** The same as the head of a row, short enough to stand beside a chart. */
export const ROWS: Words = {
  keeper: 'The keeper',
  hand: 'Your hands',
  'gill-excretion': { fish: 'Fish, at the gills', colonies: 'Crew, at the gills' },
  decomposition: { food: 'Rotting food', waste: 'Rotting waste', carrion: 'Rotting bodies', mulm: 'Rot in the bed', debris: 'Rot in the filter' },
  'nitrogen-cycle-aob': { media: 'Ammonia bacteria, filter', surface: 'Ammonia bacteria, glass', bed: 'Ammonia bacteria, bed' },
  'nitrogen-cycle-comammox': { media: 'Slow nitrite bacteria, filter', surface: 'Slow nitrite bacteria, glass', bed: 'Slow nitrite bacteria, bed' },
  'nitrogen-cycle-nob': { media: 'Nitrite bacteria, filter', surface: 'Nitrite bacteria, glass', bed: 'Nitrite bacteria, bed' },
  'nitrogen-cycle-growth': 'Growth',
  'nitrogen-cycle-death': 'Dying back',
  'nitrogen-cycle-drift': 'Settling and shedding',
  uptake: { plants: 'Plants, feeding', algae: 'Algae, feeding' },
  photosynthesis: 'Leaves in the light',
  spores: 'Algae settling in',
  respiration: 'Plants, breathing',
  'fish-respiration': 'Fish, breathing',
  'fish-digestion': 'Fish, digesting',
  'fish-broods': 'Fish, carrying young',
  'colony-respiration': 'Crew, breathing',
  'colony-digestion': 'Crew, digesting',
  'airless-rot': 'Airless rot',
  'gas-exchange-o2': 'The surface',
  'gas-exchange-co2': 'The surface',
  evaporation: 'Vapour',
  'co2-generator': 'The CO₂ system',
  bicarbonate: 'The water’s carbonate',
  calcite: 'Limestone and scale',
  'driftwood-acid': 'Driftwood tannins',
  'substrate-buffer': 'The soil',
  'substrate-leak': 'Out of the bed',
  'substrate-binding': 'The bed, binding',
  'root-uptake': 'Roots, feeding',
  heater: 'The heater',
  'temperature-drift': 'The room',
  ato: 'Automatic top-off',
  'auto-doser': 'The doser',
  'auto-feeder': 'The feeder',
  feeding: { fish: 'Fish, eating', colonies: 'Crew, eating' },
  scavenging: { fish: 'Fish, scavenging', colonies: 'Crew, scavenging' },
  grazing: 'Crew, grazing',
  settling: { food: 'Food, sinking', waste: 'Waste, sinking' },
  filter: { food: 'Food, caught by filter', waste: 'Waste, caught by filter', debris: 'Rot, held in the filter' },
  'fish-metabolism': 'Fish droppings',
  'colony-metabolism': 'Crew droppings',
  'fish-milt': 'Spawning fish',
  'fish-death': 'Fish that died',
  'colony-death': 'Crew that died',
  'plant-death': 'Plants that died',
  'plant-shedding': 'Shed leaves',
  'algae-shedding': 'Algae coming loose',
  'algae-death': 'Algae that died',
  'algae-settling': 'Algae, sinking',
  'dead-eggs': 'Eggs that died',
};

/** Causes that go both ways, as the head of the row they feed by: `ROWS` has them as they drain. */
export const GIVING: Partial<Record<ToldCause, string>> = {
  'substrate-binding': 'The bed, letting go',
};

function wordsFor(words: Words, { cause, part }: Told): string {
  const said: string | Partial<Record<string, string>> = words[cause];
  return typeof said === 'string' ? said : said[part!]!;
}

export const sayCause = (told: Told): string => wordsFor(WHO, told);

/** A cause as the head of its row on a side. */
export const sayRow = (told: Told, side: 'feeds' | 'drains'): string => (side === 'feeds' && GIVING[told.cause]) || wordsFor(ROWS, told);
