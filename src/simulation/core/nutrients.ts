/** What a feeder lives on besides light and carbon: the nutrients, the forms it takes them up in, and the fertilizer a keeper or a doser adds them by. */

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

/** Nutrients in 1 ml of all-in-one fertilizer, mg. */
// 5ml in 40L: NO3 6.25ppm, PO4 0.625ppm, K 5ppm, Fe 0.125ppm
export const FERTILIZER_FORMULA: Readonly<NutrientVector> = {
  nitrate: 50.0,
  phosphate: 5.0,
  potassium: 40.0,
  iron: 1.0,
};

/** mg of each nutrient in this many ml of fertilizer. */
export const calculateDoseNutrients = (amountMl: number): NutrientVector => mapNutrients((n) => amountMl * FERTILIZER_FORMULA[n]);

/** What a feeder takes up: every nutrient, and ammonia as the other form of nitrogen. */
export const NUTRIENT_FORMS = ['ammonia', ...NUTRIENTS] as const;

export type NutrientForm = (typeof NUTRIENT_FORMS)[number];

export type FormVector = Record<NutrientForm, number>;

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

export const WASTE_NUTRIENTS = ['phosphate', 'potassium', 'iron'] as const;

export type WasteNutrient = (typeof WASTE_NUTRIENTS)[number];

export type MineralVector = Record<WasteNutrient, number>;
