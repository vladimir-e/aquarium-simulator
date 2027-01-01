import { CO2_EDGE } from '../../simulation/livestock/tolerance.js';
import type { PresetId } from '../../presets/authoring.js';
import type { Band } from '../../readings/index.js';
import type { BandOverrides } from './readings.js';

const trace: Band = { green: [0, 0.1], amber: [0, 0.25], why: 'a settled filter leaves less than the first colour step of a test kit' };

/** What a settled tank keeps to under a keeper who does the chores, tighter than what any tank may do. */
const kept: BandOverrides = {
  tan: trace,
  no2: { ...trace, green: [0, 0.2] },
  fish: [{ until: 90, green: [0.95, Infinity], amber: [0.9, Infinity], why: 'grown fish in a tank they are settled in: old age takes one in a season, no more' }],
};


const unheated: Band = { green: [66, 76], amber: [60, 80], why: 'no heater in a 72 °F room: it stands at the room, or a little under' };

const injected: Band = { green: [15, CO2_EDGE], amber: [8, CO2_EDGE], why: 'injected tanks aim 20–30 mg/L while the lights are on' };

const dried = 'nobody tops it up: by now a few hard inches, if any';
const drying = 'nobody tops it up, so what the tap brought gathers in less and less water';

/** What each preset's character asks of a reading, over what the table asks of any tank. */
export const PRESET_BANDS: Record<PresetId, BandOverrides> = {
  bare: {
    temp: unheated,
    no3: { green: [0, 0.5], amber: [0, 2], why: 'nothing lives in it to make any' },
    ph: { green: [5, 8.8], amber: [4.5, 9.2], why: 'it hardens as it dries' },
    kh: [
      { until: 90, green: [4, 20], amber: [3, 30], why: drying },
      { green: [0, 40], amber: [0, 100], why: dried },
    ],
    gh: [
      { until: 90, green: [6, 30], amber: [5, 45], why: drying },
      { green: [0, 60], amber: [0, 150], why: dried },
    ],
    floor_par: { green: [0, 0], amber: [0, 0], why: 'it has no light' },
  },
  'starter-kit': {
    temp: unheated,
    no2: [
      {
        until: 30,
        green: [0, 1.5],
        amber: [0, 3],
        why: 'two weeks old with fish in, it is in its nitrite spike: left alone it peaks near 2.3 ppm, and a third of the water new every other day holds it near 0.5',
      },
    ],
    fish: { green: [0.6, Infinity], amber: [0.5, Infinity], why: 'cycling a tank on six fish usually costs one or two' },
  },
  'aquascape-start': { co2: injected },
  community: kept,
  'low-tech-planted': kept,
  'nano-shrimp': {
    tan: trace,
    no3: { green: [0, 20], amber: [0, 40], why: 'shrimp keepers hold it under 20, and a colony that small makes little' },
    cherry_shrimp_mass: {
      green: [0.15, 5],
      amber: [0.05, 10],
      why: 'cherry shrimp with nothing to eat them breed until the tank is full of them',
    },
  },
  'high-tech': { ...kept, co2: injected },
  overcrowded: {
    ...kept,
    tan: { green: [0, 0.25], amber: [0, 0.5], why: 'three tanks of fish keep a trace of it in the water however big the filter' },
    no3: { green: [10, 80], amber: [5, 120], why: 'three tanks of fish: nitrate stands high between changes, however often they come' },
    kh: { green: [1.5, 5], amber: [0.5, 6], why: 'nitrifying for that many fish spends the tap’s 4 dKH faster than the changes bring it back' },
    o2: { green: [5, 9], amber: [4, 10], why: 'a gram of fish a litre breathes it well under saturation' },
  },
  'daily-changes': {
    tan: trace,
    fish: kept.fish,
    no3: { green: [0, 5], amber: [0, 15], why: 'half the water new every day: nothing gathers' },
    po4: { green: [0, 0.5], amber: [0, 1.5], why: 'the same' },
    kh: { green: [4, 6], amber: [3, 7], why: 'it is tap water, and the tap is 5' },
    gh: { green: [6, 8], amber: [5, 9], why: 'it is tap water, and the tap is 7' },
    mulm: { green: [0, 5], amber: [0, 20], why: 'half the bed vacuumed every day leaves it bare' },
  },
};
