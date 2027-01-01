import { describe, expect, it } from 'vitest';
import {
  ALGAE,
  COLONY_SPECIES,
  COLONY_SPECIES_DATA,
  FISH_SPECIES_DATA,
  PLANT_SPECIES_DATA,
  POWERHEAD_FLOW_RATES,
  getKhMass,
  getMassFromPpm,
  gutCapacity,
  isColonySpecies,
  runHour,
  applyAction,
  fishPaceIn,
  tankConditions,
  FOOD_RECIPE,
  mapNutrients,
  toxinEdges,
  worthInFish,
  type FishSpecies,
  type Organics,
  type PlantSpecies,
  type SimulationState,
  type ToxinVector,
  type VitalityResult,
  type Light,
} from '../../index.js';
import { PRESETS } from '../../presets/index.js';
import { isOut, type Side } from '../bands/bands.js';
import { drawCleared, type Organ } from '../draw/anatomy.js';
import { ANIMALS, PLANTS, isAnimal, type AnimalSpecies, type Species } from '../draw/catalogue.js';
import { drawClearedPlant, type LeafPlace } from '../draw/foliage.js';
import { freshTank } from '../grow/fresh.js';
import { carryOn, lifeOf } from '../hands/keeping.js';
import { hungerOf, memberOf, tollOn } from '../lenses/condition.js';
import { HARM_AT, LEAF_PLACES, ORGANS } from '../lenses/harms.js';
import { isEdged, lightOn, limitsOf, type Limit } from '../lenses/limits.js';
import { speciesHeld } from '../lenses/species.js';
import { HARMS, HELPS } from '../lenses/tolls.js';
import { REPAIR } from '../run/day.js';
import { carried } from '../tank/tank.js';
import type { LabTank } from '../terms.js';
import { fishOf, labTankOf, livedDay, tankOf, testPen } from '../testing.js';
import { aboutSpecies } from './about.js';
import { movedPoints } from './balance.js';
import { STORES, bodyOf } from './holds.js';
import { reachesOf } from './Limits.js';
import { lightSteps } from './Planted.js';
import { leadersOn } from './parts.js';
import { stretchesOf } from './places.js';

const FISH = Object.keys(FISH_SPECIES_DATA) as (keyof typeof FISH_SPECIES_DATA)[];
const GREENS = Object.keys(PLANT_SPECIES_DATA) as (keyof typeof PLANT_SPECIES_DATA)[];
const ALL: Species[] = [...FISH, ...COLONY_SPECIES, ...GREENS];

/** One of everything the engine has, in one tank. */
const ARK = labTankOf(
  tankOf(
    { tankCapacity: 600, filter: { enabled: true }, light: { enabled: true }, substrate: { type: 'aqua_soil' } },
    ...FISH.flatMap((species) => fishOf(2, species)),
    ...COLONY_SPECIES.map((species) => ({ type: 'addColony' as const, species, count: 8 })),
    ...GREENS.map((species) => ({ type: 'addPlant' as const, species, initialSize: 40 }))
  )
);
const LIVED = carried(ARK, carryOn(lifeOf(ARK), ARK.state.tick + 30));
const TANKS: LabTank[] = [ARK, LIVED, ...PRESETS.map(({ id }) => freshTank(id))];

/** So many grams of fish in a gut. */
const meal = (grams: number): Organics => ({ grams, carbon: (grams * FOOD_RECIPE.carbon) / worthInFish(FOOD_RECIPE), nutrients: mapNutrients(() => 0) });

const missing = (names: readonly string[], line: (name: string) => string): void => expect(names, names.map(line).join('\n')).toEqual([]);

const channels = (): { animals: VitalityResult[]; plants: VitalityResult[] } => {
  const { livestock, flora } = runHour(ARK.state);
  return { animals: [...livestock.fish.map(({ vitality }) => vitality), ...livestock.colonies.map(({ vitality }) => vitality)], plants: flora.plants.map(({ vitality }) => vitality) };
};
const keysOf = (results: readonly VitalityResult[], side: 'stressors' | 'benefits'): string[] => [...new Set(results.flatMap(({ breakdown }) => breakdown[side].map(({ key }) => key)))];

describe('a section for every species', () => {
  it('is on the page of every tank that has one, and Life opens on it', () => {
    for (const tank of TANKS) {
      const { places } = stretchesOf(tank).find(({ lens }) => lens === 'life')!;
      const [first] = speciesHeld(tank);
      if (first) expect(places[0]).toBe(first.species);
      for (const { species } of speciesHeld(tank)) {
        expect(places).toContain(species);
        expect(aboutSpecies(species, tank)).toMatch(/^[A-Z0-9].*\.$/);
        expect(bodyOf(tank, species)).not.toBeNull();
        expect(limitsOf(tank, species).length).toBeGreaterThan(3);
      }
    }
  });

  it('has a drawing and a Latin name for every species the engine has', () => {
    missing(
      ALL.filter((species) => !(species in ANIMALS) && !(species in PLANTS)),
      (species) => `The species '${species}' has no drawing: add it to ANIMALS or PLANTS in src/lab/draw/catalogue.ts, and an animal's insides to ANATOMY in src/lab/draw/anatomy.ts.`
    );
  });

  it('is told in no engine words', () => {
    const says = TANKS.flatMap((tank) => speciesHeld(tank).flatMap(({ species }) => [aboutSpecies(species, tank), ...bodyOf(tank, species)!.rows.flatMap(({ name, value }) => [name, value])]));
    expect(says.filter((text) => /undefined|NaN|_|\b(ticks?|structure|stock|offshoot|\d+ cm)\b/.test(text))).toEqual([]);
  });
});

describe('every channel the engine moves a condition by', () => {
  it('that harms has its words, and its place on the body it is charged to', () => {
    const { animals, plants } = channels();
    const [onAnimals, onPlants] = [keysOf(animals, 'stressors'), keysOf(plants, 'stressors')];
    expect(onAnimals).toEqual(expect.arrayContaining([...Object.keys(toxinEdges(0)), 'shell', 'age']));
    missing(
      [...new Set([...onAnimals, ...onPlants])].filter((harm) => !HARMS[harm]),
      (harm) => `The harm '${harm}' has no words: add \`${harm}: '…'\` to HARMS in src/lab/lenses/tolls.ts.`
    );
    missing(
      onAnimals.filter((harm) => harm !== 'age' && !HARM_AT[harm]?.organ),
      (harm) => `The harm '${harm}' has no place on an animal: add \`${harm}: { reading, organ }\` to HARM_AT in src/lab/lenses/harms.ts.`
    );
    missing(
      onPlants.filter((harm) => !HARM_AT[harm]?.leaf),
      (harm) => `The harm '${harm}' has no place on a plant: give its entry in HARM_AT, src/lab/lenses/harms.ts, a \`leaf\`.`
    );
  });

  it('that helps has its words', () => {
    const { animals, plants } = channels();
    missing(
      [...keysOf(animals, 'benefits'), ...keysOf(plants, 'benefits'), REPAIR].filter((help) => !HELPS[help]),
      (help) => `The benefit '${help}' has no words: add \`${help}: '…'\` to HELPS in src/lab/lenses/tolls.ts.`
    );
  });

  it('adds up to what the day did', () => {
    let told = 0;
    for (const tank of TANKS) {
      for (const { species } of speciesHeld(tank)) {
        const toll = tollOn(tank, species, memberOf(tank, species)!);
        if (!toll) continue;
        const pairs = (side: 'gains' | 'costs'): [string, number][] => toll[side].map(({ by, points }) => [by, points]);
        const sum = movedPoints(pairs('gains'), pairs('costs')).reduce((all, { amount }) => all + amount, 0);
        expect(Math.abs(sum - toll.net)).toBeLessThan(0.05);
        told++;
      }
    }
    expect(told).toBeGreaterThan(20);
  });
});

it('every store a plant keeps is told', () => {
  const { stores } = ARK.state.plants[0]!.budget;
  missing(
    Object.keys(stores).filter((store) => !(store in STORES)),
    (store) => `A plant's store '${store}' has no name: add it to STORES in src/lab/page/holds.ts.`
  );
});

describe('the cleared organism', () => {
  it('draws at every level, and with every stain', () => {
    const stains = [null, ...(Object.keys(ORGANS) as Organ[])];
    const drawn = [...stains.map((stain) => ({ level: 0.5, stain })), ...[0, 1, 1.4].map((level) => ({ level, stain: 'gills' as const }))];
    for (const species of Object.keys(ANIMALS) as AnimalSpecies[]) {
      for (const { level, stain } of drawn) {
        const { pen, marks } = testPen();
        drawCleared(pen, species, { gut: level, reserve: level, load: level, brood: level, stain });
        expect(marks()).toBeGreaterThan(20);
      }
    }
    for (const species of GREENS) {
      for (const stain of [null, ...(Object.keys(LEAF_PLACES) as LeafPlace[])]) {
        const { pen, marks } = testPen();
        drawClearedPlant(pen, species, 6, { seed: 5, fullness: 0.5, reserve: 0.5, roots: 0.5, offshoot: 0.5, stain });
        expect(marks()).toBeGreaterThan(20);
      }
    }
  });

  it('has a leader to its gut, its reserve and its gills, and to where it is stained', () => {
    for (const tank of TANKS) {
      for (const { species } of speciesHeld(tank)) {
        if (!isAnimal(species)) continue;
        const leaders = leadersOn(species, tank, bodyOf(tank, species)!);
        expect(Object.keys(leaders)).toEqual(expect.arrayContaining(['aside', 'gills', 'gut', 'reserve']));
        for (const { title, line } of Object.values(leaders)) expect(`${title} ${line}`).not.toMatch(/undefined|NaN/);
        expect(Object.values(leaders).some(({ isWrong }) => isWrong)).toBe(bodyOf(tank, species)!.levels.stain !== null || isOut(hungerOf(tank, species)));
      }
    }
  });

  it('is stained where its worst harm is done, and nowhere where nothing harms it', () => {
    const { state } = labTankOf(tankOf({}, ...fishOf(3, 'neon_tetra'), { type: 'addPlant', species: 'anubias', initialSize: 40 }));
    const stained = (harm: string, species: Species): unknown => bodyOf(labTankOf(state, { day: livedDay(state, () => ({ costs: { [harm]: 0.3, gh: 0.1 } })) }), species)!.levels.stain;
    expect(stained('nitrite', 'neon_tetra')).toBe('gills');
    expect(stained('temperature', 'neon_tetra')).toBe('body');
    expect(stained('light', 'anubias')).toBe('crown');
    expect(bodyOf(labTankOf(state, { day: livedDay(state, () => ({ costs: { age: 0.3 } })) }), 'neon_tetra')!.levels.stain).toBeNull();
    expect(bodyOf(labTankOf(state, { day: livedDay(state, () => ({ costs: { age: 0.3, nitrite: 0.1 } })) }), 'neon_tetra')!.levels.stain).toBe('gills');
    expect(bodyOf(labTankOf(state, { day: livedDay(state, () => ({ earned: 0.1 })) }), 'neon_tetra')!.levels.stain).toBeNull();
  });

  it('holds what the engine holds: more food in the gut draws a fuller one, of a fish and of a colony', () => {
    const { state } = ARK;
    const fuller = (grams: number): LabTank => labTankOf({ ...state, fish: state.fish.map((fish) => ({ ...fish, gut: meal(grams) })), colonies: state.colonies.map((colony) => ({ ...colony, gut: meal(grams) })) });
    for (const species of ['neon_tetra', 'cherry_shrimp'] as const) {
      const [some, more] = [1e-4, 2e-4].map((grams) => (bodyOf(fuller(grams), species)!.levels as { gut: number }).gut) as [number, number];
      expect(some).toBeGreaterThan(0);
      expect(more / some).toBeCloseTo(2, 6);
    }
  });
});

describe('what an organism holds', () => {
  const rowOf = (state: SimulationState, name: RegExp): string => bodyOf(labTankOf(state), 'angelfish')!.rows.find((row) => name.test(row.name))!.value;
  const { state } = labTankOf(tankOf({}, ...fishOf(1, 'angelfish')));
  const [fish] = state.fish;
  const holding = (times: number): SimulationState => ({ ...state, fish: [{ ...fish!, gut: meal(times * gutCapacity(fish!, fishPaceIn(fish!, state, tankConditions(state)))) }] });

  it('is a gut told as fuller than full where it holds more than it has room for', () => {
    expect(rowOf(holding(0.4), /Gut/)).toBe('40% full');
    expect(rowOf(holding(1), /Gut/)).toBe('100% full');
    expect(rowOf(holding(3), /Gut/)).toBe('3.0× its fill');
  });

  it('is what it has taken up as a share of what harms it, and past all of it where the engine charges it', () => {
    const { high } = limitsOf(labTankOf(state), 'angelfish').find(({ harm }) => harm === 'nitrite')!.harmed;
    for (const [share, isCharged] of [[0.5, false], [1.5, true]] as const) {
      const nitrite = share * high!;
      const loaded = { ...state, resources: { ...state.resources, nitrite: getMassFromPpm(nitrite, state.resources.water) }, fish: [{ ...fish!, load: { ...fish!.load, nitrite } }] };
      expect(rowOf(loaded, /Nitrite taken up, of what harms it/)).toBe(`${100 * share}%`);
      expect(runHour(loaded).livestock.fish[0]!.vitality.breakdown.stressors.find(({ key }) => key === 'nitrite')!.amount > 0).toBe(isCharged);
    }
  });
});

describe('what a species can stand', () => {
  it('is drawn on a scale its edges are on, and leads somewhere on the page', () => {
    for (const { species } of speciesHeld(ARK)) {
      for (const { harm, reading, scale: [least, most], harmed } of limitsOf(ARK, species)) {
        expect(HARM_AT[harm]).toBeDefined();
        expect(READING_LEADS).toContain(reading);
        for (const edge of [harmed.low, harmed.high]) if (edge !== undefined) expect(edge >= least && edge <= most).toBe(true);
      }
    }
  });

  /** One of a species alone in a lit tank, a room as warm as its water and nothing to stir it. */
  const alone = (species: Species): LabTank =>
    labTankOf(
      tankOf(
        { tankCapacity: 200, filter: { enabled: false }, light: { enabled: true }, heater: { enabled: false }, initialTemperature: 25, roomTemperature: 25 },
        ...(isColonySpecies(species)
          ? [{ type: 'addColony' as const, species, count: 4 }]
          : isAnimal(species)
            ? fishOf(1, species as FishSpecies)
            : [{ type: 'addPlant' as const, species: species as PlantSpecies, initialSize: 60 }])
      )
    );

  type Water = Partial<SimulationState['resources']>;
  const wet = (state: SimulationState, own: Water): SimulationState => ({ ...state, resources: { ...state.resources, ...own } });

  /** What of a tank is turned to bring each harm on, by how much of it there is, from the least to the most. */
  const KNOBS: Record<string, { from: number; to: number; at: (state: SimulationState, much: number) => SimulationState }> = {
    temperature: { from: 1, to: 45, at: (state, temperature) => ({ ...wet(state, { temperature }), environment: { ...state.environment, roomTemperature: temperature } }) },
    ph: { from: 0.01, to: 1e3, at: (state, hard) => wet(state, { co2: 40 / hard, kh: getKhMass(hard, state.resources.water) }) },
    gh: { from: 0.01, to: 1e6, at: (state, gh) => wet(state, { gh }) },
    shell: { from: 0.01, to: 1e6, at: (state, gh) => wet(state, { gh }) },
    oxygen: { from: 0.1, to: 20, at: (state, oxygen) => wet(state, { oxygen }) },
    ammonia: { from: 1e-3, to: 1e6, at: (state, ammonia) => wet(state, { ammonia }) },
    nitrite: { from: 1e-3, to: 1e6, at: (state, nitrite) => wet(state, { nitrite }) },
    nitrate: { from: 1e-3, to: 1e6, at: (state, nitrate) => wet(state, { nitrate }) },
    co2: { from: 1e-3, to: 1e3, at: (state, co2) => wet(state, { co2 }) },
    flow: { from: 1e-4, to: 1, at: (state, thin) => applyAction(wet(state, { water: 1 / thin }), { type: 'setDevice', device: 'powerhead', settings: { enabled: true, flowRateGPH: POWERHEAD_FLOW_RATES[0]! } }).state },
    waterLevel: { from: 1, to: 1000, at: (state, water) => wet(state, { water }) },
    light: { from: 1, to: 5000, at: (state, par) => ({ ...state, equipment: { ...state.equipment, light: { ...state.equipment.light, par: par as Light['par'] } } }) },
  };

  const limitIn = (state: SimulationState, species: Species, harm: string): Limit => limitsOf(labTankOf(state), species).find((limit) => limit.harm === harm && isEdged(limit))!;

  /** The tank with what one limit reads brought to a share of its edge, and the body in it carrying what that water leaves it with. The air moves oxygen within the hour, so that is brought to what the hour breathes. */
  function brought(species: Species, harm: string, side: Side, share: number): SimulationState {
    const { state } = alone(species);
    const { at, ...knob } = KNOBS[harm]!;
    let { from, to } = knob;
    const far = (much: number): number => {
      const there = at(state, much);
      const { stands, harmed } = limitIn(there, species, harm);
      return (harm === 'oxygen' ? runHour(there).oxygen : stands) / harmed[side]!;
    };
    for (let i = 0; i < 40; i++) {
      const middle = Math.sqrt(from * to);
      if (far(middle) < share) from = middle;
      else to = middle;
    }
    const there = at(state, to);
    expect(far(to), `${species} ${harm}`).toBeCloseTo(share, 2);
    const { stands, carried } = limitIn(there, species, harm);
    if (carried === undefined) return there;
    const loaded = <T extends { load: ToxinVector }>(one: T): T => ({ ...one, load: { ...one.load, [harm]: stands } });
    return { ...there, fish: there.fish.map(loaded), colonies: there.colonies.map(loaded) };
  }

  /** What the engine charges the one that lives there for a harm, in the hour that opens from a tank. */
  function charged(state: SimulationState, harm: string): number {
    const { livestock, flora } = runHour(state);
    const [one] = [...livestock.fish.map(({ vitality }) => vitality), ...livestock.colonies.map(({ vitality }) => vitality), ...flora.plants.map(({ vitality }) => vitality)];
    return one!.breakdown.stressors.find(({ key }) => key === harm)!.amount;
  }

  /** How near an edge the engine is run, of the edge. */
  const NEAR = 0.02;

  it.each(ALL)('has a harm the engine charges %s just past every edge, and none just within', (species) => {
    const edged = limitsOf(alone(species), species).filter(isEdged);
    expect(edged.length).toBeGreaterThan(3);
    for (const { harm, harmed } of edged) {
      for (const side of ['low', 'high'] as const) {
        if (harmed[side] === undefined) continue;
        const out = side === 'low' ? -1 : 1;
        const [within, past] = [-out, out].map((way) => charged(brought(species, harm, side, 1 + way * NEAR), harm)) as [number, number];
        expect([species, harm, side, within, past > 0]).toEqual([species, harm, side, 0, true]);
      }
    }
  });

  it('counts a harm the engine charges and no edge is drawn for as one of a reserve or of age', () => {
    const { animals, plants } = channels();
    const drawn = new Set(speciesHeld(ARK).flatMap(({ species }) => limitsOf(ARK, species).filter(isEdged).map(({ harm }) => harm)));
    expect([...new Set([...keysOf(animals, 'stressors'), ...keysOf(plants, 'stressors')])].filter((harm) => !drawn.has(harm)).sort()).toEqual(['age', 'nutrients', 'starvation']);
  });

  const READING_LEADS = stretchesOf(ARK).flatMap(({ places }) => places);

  it('is told a species by the reading it is of, and leads back to it', () => {
    const reached = reachesOf('no2', ARK).map(({ species }) => species);
    expect(reached).toEqual(speciesHeld(ARK).map(({ species }) => species).filter(isAnimal));
    expect(reachesOf('ph', ARK)).toHaveLength(speciesHeld(ARK).length);
    expect(reachesOf('mulm', ARK)).toEqual([]);
    expect(reachesOf('light', ARK).map(({ limit }) => limit.harm)).toEqual(GREENS.map(() => 'light'));
  });

  it('is less for a shrimp than for a hardy fish', () => {
    const edge = (species: Species): number => limitsOf(ARK, species).find(({ harm }) => harm === 'nitrite')!.harmed.high!;
    expect(COLONY_SPECIES_DATA.cherry_shrimp.toxinEdges!.nitrite).toBeDefined();
    expect(edge('cherry_shrimp')).toBeLessThan(edge('guppy'));
  });
});

it('the light on its way to a leaf ends at what the leaf stands in', () => {
  const { state } = ARK;
  state.plants.forEach(({ id }) => {
    const steps = lightSteps(state, id);
    const lamp = state.equipment.light.par;
    expect(steps[0]!.par).toBe(lamp);
    expect(Math.abs(steps.at(-1)!.par - lightOn(state, id).par)).toBeLessThan(lamp * 0.03);
  });
  expect(Object.keys(lightOn(state, state.plants[0]!.id).path.blooms).sort()).toEqual(Object.keys(ALGAE).sort());
});
