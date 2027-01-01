/**
 * What each of these asks gets out of one solve over them all, looked up by the
 * ask itself. A solve takes its asks in a list and answers in the same order;
 * whoever asked keeps the ask, and never counts places in that list.
 */
export function answersTo<A extends object, B>(
  asks: readonly A[],
  solve: (asks: readonly A[]) => readonly B[]
): (ask: A) => B {
  const solved = solve(asks);
  const answers = new Map(asks.map((ask, i) => [ask, solved[i]!]));
  return (ask) => answers.get(ask)!;
}
