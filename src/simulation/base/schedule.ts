import { HOURS_PER_DAY } from './clock.js';

/**
 * Centralized scheduling system for time-based equipment.
 * Supports daily photoperiod schedules (start hour + duration).
 */

/**
 * Daily photoperiod schedule - repeats every 24 hours
 */
export interface DailySchedule {
  /** Hour of day when equipment activates (0-23) */
  startHour: number;
  /** How many hours equipment stays on */
  duration: number;
}

/**
 * Check if equipment should be active based on current hour and schedule.
 * Handles schedules that wrap around midnight.
 *
 * @param hourOfDay - Current hour (0-23)
 * @param schedule - Daily schedule configuration
 * @returns true if equipment should be on
 *
 * @example
 * // Daytime schedule (8am-6pm)
 * isScheduleActive(10, { startHour: 8, duration: 10 }) // true
 * isScheduleActive(20, { startHour: 8, duration: 10 }) // false
 *
 * @example
 * // Midnight wrap-around (10pm-6am)
 * isScheduleActive(23, { startHour: 22, duration: 8 }) // true
 * isScheduleActive(2, { startHour: 22, duration: 8 })  // true
 * isScheduleActive(10, { startHour: 22, duration: 8 }) // false
 */
export function isScheduleActive(
  hourOfDay: number,
  schedule: DailySchedule
): boolean {
  const { startHour, duration } = schedule;
  const endHour = (startHour + duration) % HOURS_PER_DAY;

  // Handle schedule that wraps around midnight
  if (endHour <= startHour) {
    // Wraps around: active from startHour to 23, then 0 to endHour
    return hourOfDay >= startHour || hourOfDay < endHour;
  } else {
    // Normal: active from startHour to endHour
    return hourOfDay >= startHour && hourOfDay < endHour;
  }
}

/**
 * Validate schedule parameters
 * @param schedule - Schedule to validate
 * @returns true if schedule is valid
 */
export function isValidSchedule(schedule: unknown): schedule is DailySchedule {
  if (typeof schedule !== 'object' || schedule === null) return false;
  const { startHour, duration } = schedule as Record<keyof DailySchedule, unknown>;
  return (
    typeof startHour === 'number' &&
    Number.isInteger(startHour) &&
    startHour >= 0 &&
    startHour <= 23 &&
    typeof duration === 'number' &&
    duration > 0 &&
    duration <= HOURS_PER_DAY
  );
}
