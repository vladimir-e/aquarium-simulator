export const HOURS_PER_DAY = 24;

export function getHourOfDay(state: { tick: number }): number {
  return state.tick % HOURS_PER_DAY;
}
