import { DAY } from '../figures.js';

/** Hours between the samples a tank's history keeps: eight a day, 2 pm among them. */
export const SAMPLE_EVERY = 3;

/** Days of its history a tank shows, and a grown one has. */
export const RECORDED_DAYS = 30;

/** Sixty days of samples. */
export const KEPT_SAMPLES = (60 * DAY) / SAMPLE_EVERY;
