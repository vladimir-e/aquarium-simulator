/** A stream of numbers in [0, 1) that is the same every time for one seed (mulberry32). */
export function random(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A whole number standing for a name, the same every time (FNV-1a). */
export function seedOf(name: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) hash = Math.imul(hash ^ name.charCodeAt(i), 0x01000193);
  return hash >>> 0;
}

/** The nth point of a sequence that fills the unit square evenly, however many are taken. */
export const spread = (n: number): readonly [u: number, v: number] => [(n * 0.7548776662) % 1, (n * 0.5698402911) % 1];

/** The number a name ends on, or a small one standing for it where it ends on none. */
export const numberOf = (name: string): number => Number(/\d+$/.exec(name)?.[0] ?? seedOf(name) % 8);
