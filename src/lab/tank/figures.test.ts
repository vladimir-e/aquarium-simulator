import { expect, it } from 'vitest';
import { age, gallons } from './figures.js';

it('says how old a tank is the way a keeper would', () => {
  expect([0, 1, 14, 21, 150, 210, 800].map((days) => age(days * 24))).toEqual(['new', '1 day', '2 weeks', '3 weeks', '5 months', '7 months', '2 years']);
});

it('reads liters in gallons', () => {
  expect(gallons(285)).toBe('75 gal');
});
