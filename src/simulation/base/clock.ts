export const HOURS_PER_DAY = 24;

export function getHourOfDay({ tick }: { tick: number }): number {
  return tick % HOURS_PER_DAY;
}
