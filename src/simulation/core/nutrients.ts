/** What a feeder lives on besides light and carbon: the nutrients, and the forms it takes them up in. */

export const NUTRIENTS = ['nitrate', 'phosphate', 'potassium', 'iron'] as const;

export type Nutrient = (typeof NUTRIENTS)[number];

export type NutrientVector = Record<Nutrient, number>;

export function mapNutrients<T>(value: (n: Nutrient) => T): Record<Nutrient, T> {
  return {
    nitrate: value('nitrate'),
    phosphate: value('phosphate'),
    potassium: value('potassium'),
    iron: value('iron'),
  };
}

/** The least of a figure read for each nutrient. */
export const leastNutrient = (value: (n: Nutrient) => number): number =>
  Math.min(value('nitrate'), value('phosphate'), value('potassium'), value('iron'));

export const ZERO_NUTRIENTS: Readonly<NutrientVector> = Object.freeze(mapNutrients(() => 0));

/** What a feeder takes up: every nutrient, and ammonia as the other form of nitrogen. */
export const NUTRIENT_FORMS = ['ammonia', ...NUTRIENTS] as const;

export type NutrientForm = (typeof NUTRIENT_FORMS)[number];

export type FormVector = Record<NutrientForm, number>;

/** The nutrient each form feeds: ammonia's nitrogen counts toward nitrate's need. */
export const NUTRIENT_OF: Readonly<Record<NutrientForm, Nutrient>> = {
  ammonia: 'nitrate',
  nitrate: 'nitrate',
  phosphate: 'phosphate',
  potassium: 'potassium',
  iron: 'iron',
};

/** The forms each nutrient is taken in, preferred first: nitrogen as ammonia, then as nitrate. */
export const FORMS_OF: Readonly<Record<Nutrient, readonly NutrientForm[]>> = {
  nitrate: ['ammonia', 'nitrate'],
  phosphate: ['phosphate'],
  potassium: ['potassium'],
  iron: ['iron'],
};

export function mapForms(value: (f: NutrientForm) => number): FormVector {
  return { ammonia: value('ammonia'), ...mapNutrients(value) };
}

export const ZERO_FORMS: Readonly<FormVector> = Object.freeze(mapForms(() => 0));

export const WASTE_NUTRIENTS = ['phosphate', 'potassium', 'iron'] as const;

export type WasteNutrient = (typeof WASTE_NUTRIENTS)[number];

export type MineralVector = Record<WasteNutrient, number>;
