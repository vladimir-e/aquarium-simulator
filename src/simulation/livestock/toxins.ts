/** What a fish loads from the water: free NH₃, nitrite as NO₂⁻, nitrate as NO₃⁻ and dissolved CO₂. */
export const TOXINS = ['ammonia', 'nitrite', 'nitrate', 'co2'] as const;

export type Toxin = (typeof TOXINS)[number];

export const TOXIN_LABEL: Record<Toxin, string> = {
  ammonia: 'Free NH₃',
  nitrite: 'Nitrite',
  nitrate: 'Nitrate',
  co2: 'CO₂',
};

export type ToxinVector = Record<Toxin, number>;

export function mapToxins(value: (t: Toxin) => number): ToxinVector {
  return { ammonia: value('ammonia'), nitrite: value('nitrite'), nitrate: value('nitrate'), co2: value('co2') };
}

export const ZERO_TOXINS: Readonly<ToxinVector> = Object.freeze(mapToxins(() => 0));
