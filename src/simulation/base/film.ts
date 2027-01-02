/** Diffusivity of ammonia, nitrite and oxygen alike in water, cm²/h: 2×10⁻⁵ cm²/s. */
export const SOLUTE_DIFFUSIVITY = 2e-5 * 3600;

export const CM3_PER_LITER = 1000;

/** The boundary layer of water a solute diffuses across at a surface. */
export interface Film {
  /** Its thickness in still water, cm */
  stillFilm: number;
  /** The same at `briskTurnover`, cm */
  briskFilm: number;
  /** Tank turnovers an hour that thin it to `briskFilm` */
  briskTurnover: number;
}

/**
 * cm/h a solute crosses to a surface at, glass or open air: by diffusion over
 * the film still water leaves there, and faster as a current thins it, by the
 * square root both a laminar boundary layer and surface renewal follow.
 */
export function filmVelocity(turnover: number, { stillFilm, briskFilm, briskTurnover }: Film): number {
  const still = SOLUTE_DIFFUSIVITY / stillFilm;
  const brisk = SOLUTE_DIFFUSIVITY / briskFilm;
  return still + (brisk - still) * Math.sqrt(turnover / briskTurnover);
}
