/** Hours between the samples a tank's history keeps: eight a day, 2 pm among them. */
export const SAMPLE_EVERY = 3;

/** Sixty days of them. */
export const KEPT_SAMPLES = (60 * 24) / SAMPLE_EVERY;
