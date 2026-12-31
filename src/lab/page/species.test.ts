import { describe, expect, it } from 'vitest';
import { ALGAE, COLONY_SPECIES, COLONY_SPECIES_DATA, DEFAULT_CONFIG, FISH_SPECIES_DATA, PLANT_SPECIES_DATA, TOXINS, runHour, type VitalityResult } from '../../index.js';
import { PRESETS } from '../../presets/index.js';
import { drawCleared, type Organ } from '../draw/anatomy.js';
import { ANIMALS, PLANTS, isAnimal, type AnimalSpecies, type Species } from '../draw/catalogue.js';
import { drawClearedPlant, type LeafPlace } from '../draw/foliage.js';
import { freshTank } from '../grow/fresh.js';
import { carryOn, lifeOf } from '../hands/keeping.js';
import { memberOf, tollOn } from '../lenses/condition.js';
import { HARM_AT, LEAF_PLACES, ORGANS } from '../lenses/harms.js';
import { limitsOf, passedTo, lightOf } from '../lenses/limits.js';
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
import { lightSteps } from './Organism.js';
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

const missing = (names: readonly string[], line: (name: string) => string): void => expect(names, names.map(line).join('\n')).toEqual([]);

const channels = (): { animals: VitalityResult[]; plants: VitalityResult[] } => {
  const { livestock, flora } = runHour(ARK.state, DEFAULT_CONFIG);
  return { animals: [...livestock.vitalities, ...livestock.colonies.map(({ vitality }) => vitality)], plants: flora.vitalities };
};
const keysOf = (results: readonly VitalityResult[], side: 'stressors' | 'benefits'): string[] => [...new Set(results.flatMap(({ breakdown }) => breakdown[side].map(({ key }) => key)))];

describe('a section for every species', () => {
  it('is on the page of every tank that has one, after how the fish are', () => {
    for (const tank of TANKS) {
      const { places } = stretchesOf(tank).find(({ lens }) => lens === 'life')!;
      for (const { species } of speciesHeld(tank)) {
        expect(places).toContain(species);
        expect(aboutSpecies(species, tank.state)).toMatch(/^[A-Z0-9].*\.$/);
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
    const says = TANKS.flatMap((tank) => speciesHeld(tank).flatMap(({ species }) => [aboutSpecies(species, tank.state), ...bodyOf(tank, species)!.rows.flatMap(({ name, value }) => [name, value])]));
    expect(says.filter((text) => /undefined|NaN|_|\b(ticks?|structure|stock|offshoot|\d+ cm)\b/.test(text))).toEqual([]);
  });
});

describe('every channel the engine moves a condition by', () => {
  it('that harms has its words, and its place on the body it is charged to', () => {
    const { animals, plants } = channels();
    const [onAnimals, onPlants] = [keysOf(animals, 'stressors'), keysOf(plants, 'stressors')];
    expect(onAnimals).toEqual(expect.arrayContaining([...TOXINS, 'shell', 'age']));
    missing(
      [...new Set([...onAnimals, ...onPlants])].filter((harm) => !HARMS[harm]),
      (harm) => `The harm '${harm}' has no words: add \`${harm}: '…'\` to HARMS in src/lab/lenses/tolls.ts.`
    );
    missing(
      onAnimals.filter((harm) => !HARM_AT[harm]?.organ),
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
  it('draws at every level, with every stain', () => {
    for (const species of Object.keys(ANIMALS) as AnimalSpecies[]) {
      for (const stain of [null, ...(Object.keys(ORGANS) as Organ[])]) {
        for (const level of [0, 0.5, 1, 1.4]) {
          const { pen, marks } = testPen();
          drawCleared(pen, species, { gut: level, reserve: level, load: level, brood: level, stain });
          expect(marks()).toBeGreaterThan(20);
        }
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

  it('is stained where its worst harm is done, and nowhere where nothing harms it', () => {
    const { state } = labTankOf(tankOf({}, ...fishOf(3, 'neon_tetra'), { type: 'addPlant', species: 'anubias', initialSize: 40 }));
    const stained = (harm: string, species: Species): unknown => bodyOf(labTankOf(state, { day: livedDay(state, () => ({ costs: { [harm]: 0.3, gh: 0.1 } })) }), species)!.levels.stain;
    expect(stained('nitrite', 'neon_tetra')).toBe('gills');
    expect(stained('temperature', 'neon_tetra')).toBe('body');
    expect(stained('light', 'anubias')).toBe('crown');
    expect(bodyOf(labTankOf(state, { day: livedDay(state, () => ({ earned: 0.1 })) }), 'neon_tetra')!.levels.stain).toBeNull();
  });

  it('holds what the engine holds: more food in the gut draws a fuller one, of a fish and of a colony', () => {
    const { state } = ARK;
    const fuller = (grams: number): LabTank => labTankOf({ ...state, fish: state.fish.map((fish) => ({ ...fish, gut: { ...fish.gut, grams } })), colonies: state.colonies.map((colony) => ({ ...colony, gut: { ...colony.gut, grams } })) });
    for (const species of ['neon_tetra', 'cherry_shrimp'] as const) {
      const [some, more] = [1e-4, 2e-4].map((grams) => (bodyOf(fuller(grams), species)!.levels as { gut: number }).gut) as [number, number];
      expect(some).toBeGreaterThan(0);
      expect(more / some).toBeCloseTo(2, 6);
    }
  });
});

describe('what a species can stand', () => {
  it('has a harm the engine charges past every edge, and none within', () => {
    for (const { species } of speciesHeld(ARK)) {
      for (const { harm, reading, scale: [least, most], harmed } of limitsOf(ARK, species)) {
        expect(HARM_AT[harm]).toBeDefined();
        expect(READING_LEADS).toContain(reading);
        for (const edge of [harmed.low, harmed.high]) if (edge !== undefined) expect(edge >= least && edge <= most).toBe(true);
      }
    }
  });

  const READING_LEADS = stretchesOf(ARK).flatMap(({ places }) => places);

  it('is told a species by the reading it is of, and leads back to it', () => {
    const reached = reachesOf('no2', ARK).map(({ species }) => species);
    expect(reached).toEqual(speciesHeld(ARK).map(({ species }) => species).filter(isAnimal));
    expect(reachesOf('ph', ARK)).toHaveLength(speciesHeld(ARK).length);
    expect(reachesOf('mulm', ARK)).toEqual([]);
  });

  it('is less for a shrimp than for a hardy fish', () => {
    const edge = (species: Species): number => limitsOf(ARK, species).find(({ harm }) => harm === 'nitrite')!.harmed.high!;
    expect(COLONY_SPECIES_DATA.cherry_shrimp.toxinEdges!.nitrite).toBeDefined();
    expect(edge('cherry_shrimp')).toBeLessThan(edge('guppy'));
  });
});

it('the light on its way to a leaf ends at what the leaf stands in', () => {
  const { state } = ARK;
  state.plants.forEach((_, at) => {
    const steps = lightSteps(state, at);
    const lamp = state.equipment.light.par;
    expect(steps[0]!.par).toBe(lamp);
    expect(Math.abs(steps.at(-1)!.par - lamp * passedTo(lightOf(state)[at]!))).toBeLessThan(lamp * 0.03);
  });
  expect(Object.keys(lightOf(state)[0]!.path.blooms).sort()).toEqual(Object.keys(ALGAE).sort());
});
