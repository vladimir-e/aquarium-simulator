import { describe, expect, it } from 'vitest';
import { filmVelocity, SOLUTE_DIFFUSIVITY, type Film } from './film.js';

describe('filmVelocity', () => {
  const film: Film = { stillFilm: 0.1, briskFilm: 0.01, briskTurnover: 10 };

  it('climbs with the current from a floor still water never falls under, by less for each turnover added', () => {
    const at = [0, 2, 4, 6, 8].map((turnover) => filmVelocity(turnover, film));
    const steps = at.slice(1).map((velocity, i) => velocity - at[i]!);
    expect(at[0]).toBeGreaterThan(0);
    expect(steps.every((step, i) => step > 0 && (i === 0 || step < steps[i - 1]!))).toBe(true);
  });

  it('is diffusion over the film at either end it is quoted at', () => {
    expect(filmVelocity(0, film) * film.stillFilm).toBeCloseTo(SOLUTE_DIFFUSIVITY, 12);
    expect(filmVelocity(film.briskTurnover, film) * film.briskFilm).toBeCloseTo(SOLUTE_DIFFUSIVITY, 12);
  });
});
