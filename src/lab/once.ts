/** Works something out about a tank once for each thing it is asked of, for as long as the tank stands as it is. */
export function once<T extends object, V, K = void>(work: (of: T, key: K) => V): (of: T, key: K) => V {
  const known = new WeakMap<T, Map<K, V>>();
  return (of, key) => {
    const kept = known.get(of) ?? new Map<K, V>();
    known.set(of, kept);
    if (!kept.has(key)) kept.set(key, work(of, key));
    return kept.get(key)!;
  };
}
