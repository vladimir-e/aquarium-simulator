declare module 'virtual:grown' {
  /** Every preset's tank, by its id. */
  export const states: unknown;
  /** What loads the rest of its `GrownTank`. */
  export const records: Record<string, () => Promise<{ default: unknown }>>;
}
