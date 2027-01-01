/** The nitrifiers: the kinds there are, where they live, and the stock each keeps there. */

import { sum } from '../core/sum.js';

/** The nitrifiers by the work they do: ammonia-oxidising and nitrite-oxidising bacteria. */
export const GUILDS = ['aob', 'nob'] as const;
export type Guild = (typeof GUILDS)[number];

/** The kinds of ammonia oxidiser: the fast one that hands its nitrite on, and the thrifty one that finishes its own. */
export const AMMONIA_OXIDISERS = ['nitrosomonas', 'comammox'] as const;
export type AmmoniaOxidiser = (typeof AMMONIA_OXIDISERS)[number];

/** Every kind of nitrifier, each a population of its own. */
export const NITRIFIERS = [...AMMONIA_OXIDISERS, 'nob'] as const;
export type Nitrifier = (typeof NITRIFIERS)[number];

/** The kinds that make up each guild. */
export const KINDS: Record<Guild, readonly Nitrifier[]> = { aob: AMMONIA_OXIDISERS, nob: ['nob'] };

/** Where nitrifiers live: on the surfaces open to the water, in the bed, and on the filter media. */
export const HABITATS = ['surface', 'bed', 'media'] as const;
export type Habitat = (typeof HABITATS)[number];

/** The stock each kind keeps in each habitat, in units of 10⁶ cells. */
export const COLONY_KEYS = {
  surface: { nitrosomonas: 'surfaceNitrosomonas', comammox: 'surfaceComammox', nob: 'surfaceNob' },
  bed: { nitrosomonas: 'bedNitrosomonas', comammox: 'bedComammox', nob: 'bedNob' },
  media: { nitrosomonas: 'mediaNitrosomonas', comammox: 'mediaComammox', nob: 'mediaNob' },
} as const satisfies Record<Habitat, Record<Nitrifier, string>>;
export type ColonyKey = (typeof COLONY_KEYS)[Habitat][Nitrifier];
export type Colonies = Record<ColonyKey, number>;

export const mapHabitats = <T>(value: (habitat: Habitat) => T): Record<Habitat, T> => ({
  surface: value('surface'),
  bed: value('bed'),
  media: value('media'),
});

export const mapNitrifiers = <T>(value: (kind: Nitrifier) => T): Record<Nitrifier, T> => ({
  nitrosomonas: value('nitrosomonas'),
  comammox: value('comammox'),
  nob: value('nob'),
});

export const mapOxidisers = <T>(value: (kind: AmmoniaOxidiser) => T): Record<AmmoniaOxidiser, T> => ({
  nitrosomonas: value('nitrosomonas'),
  comammox: value('comammox'),
});

/** One kind's whole population, every habitat together. */
export const kindPopulation = (colonies: Colonies, kind: Nitrifier): number =>
  sum(HABITATS.map((habitat) => colonies[COLONY_KEYS[habitat][kind]]));

/** A guild's population in one habitat, every kind together. */
export const guildIn = (colonies: Colonies, guild: Guild, habitat: Habitat): number =>
  sum(KINDS[guild].map((kind) => colonies[COLONY_KEYS[habitat][kind]]));

/** A guild's whole population, every kind and habitat together. */
export const guildPopulation = (colonies: Colonies, guild: Guild): number =>
  sum(HABITATS.map((habitat) => guildIn(colonies, guild, habitat)));
