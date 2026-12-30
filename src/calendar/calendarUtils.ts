import type { moment } from 'obsidian';

export type WeekStart = 0 | 1 | 6;

export interface WeekdayHeader {
  dayIndex: number;
  shortLabel: string;
  fullLabel: string;
}

export interface CalendarWeekRow {
  days: moment.Moment[];
  thursday: moment.Moment;
  isoWeek: number;
  isoWeekYear: number;
  weekKey: string;
}

const WEEKDAY_SHORT = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;
const WEEKDAY_FULL = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

/**
 * Create a Moment at local noon (12:00:00) for a given calendar date.
 * Using local noon with JS calendar-date arithmetic avoids DST 23h/25h
 * drift without ever modifying the global moment locale.
 */
export function createLocalNoon(
  year: number,
  monthIndex: number,
  day: number
): moment.Moment {
  return (window as any).moment(new Date(year, monthIndex, day, 12, 0, 0, 0));
}

/**
 * Return today's calendar date at local noon.
 */
export function getTodayNoon(now: Date = new Date()): moment.Moment {
  return createLocalNoon(now.getFullYear(), now.getMonth(), now.getDate());
}

/**
 * Return the first day of the specified month at local noon.
 */
export function getMonthStart(year: number, monthIndex: number): moment.Moment {
  return createLocalNoon(year, monthIndex, 1);
}

/**
 * Return the first day of the month shifted by `deltaMonths` at local noon.
 */
export function shiftMonth(month: moment.Moment, deltaMonths: number): moment.Moment {
  return createLocalNoon(month.year(), month.month() + deltaMonths, 1);
}

/**
 * Return the first day of the quarter containing `month` at local noon.
 */
export function getQuarterStart(month: moment.Moment): moment.Moment {
  const quarterFirstMonth = Math.floor(month.month() / 3) * 3;
  return createLocalNoon(month.year(), quarterFirstMonth, 1);
}

/**
 * Return January 1 of `month`'s year at local noon.
 */
export function getYearStart(month: moment.Moment): moment.Moment {
  return createLocalNoon(month.year(), 0, 1);
}

/**
 * Return the 1-based quarter number (1..4) for `month`.
 */
export function getQuarterNumber(month: moment.Moment): number {
  return Math.floor(month.month() / 3) + 1;
}

/**
 * Calculate the grid of days for a given month, including
 * leading/trailing days from adjacent months to fill complete 7-day rows.
 * Never mutates moment's global locale.
 */
export function getMonthGrid(
  month: moment.Moment,
  weekStart: WeekStart
): moment.Moment[][] {
  const year = month.year();
  const monthIndex = month.month();
  const firstOfMonth = new Date(year, monthIndex, 1, 12, 0, 0, 0);
  const firstDow = firstOfMonth.getDay();
  const leadingDays = (firstDow - weekStart + 7) % 7;
  const daysInMonth = new Date(year, monthIndex + 1, 0, 12, 0, 0, 0).getDate();
  const rowCount = Math.ceil((leadingDays + daysInMonth) / 7);

  const weeks: moment.Moment[][] = [];
  for (let row = 0; row < rowCount; row++) {
    const week: moment.Moment[] = [];
    for (let col = 0; col < 7; col++) {
      const dayOffset = 1 - leadingDays + row * 7 + col;
      week.push(createLocalNoon(year, monthIndex, dayOffset));
    }
    weeks.push(week);
  }
  return weeks;
}

/**
 * Return the Thursday of a 7-day calendar row.
 * ISO 8601 defines a week by its Thursday, so using the row's Thursday
 * yields a consistent ISO week number and weekly note regardless of weekStart.
 */
export function getRowThursday(week: moment.Moment[]): moment.Moment {
  const thursday = week.find((d) => d.isoWeekday() === 4);
  if (!thursday) {
    throw new Error('Calendar row must contain a Thursday');
  }
  return thursday;
}

/**
 * Format an ISO week key (e.g. "2026-W53") from a row's Thursday.
 */
export function formatIsoWeekKey(thursday: moment.Moment): string {
  const weekNum = String(thursday.isoWeek()).padStart(2, '0');
  return `${thursday.isoWeekYear()}-W${weekNum}`;
}

/**
 * Build week rows for a month, each paired with its Thursday ISO week metadata.
 */
export function getMonthRows(
  month: moment.Moment,
  weekStart: WeekStart
): CalendarWeekRow[] {
  return getMonthGrid(month, weekStart).map((days) => {
    const thursday = getRowThursday(days);
    return {
      days,
      thursday,
      isoWeek: thursday.isoWeek(),
      isoWeekYear: thursday.isoWeekYear(),
      weekKey: formatIsoWeekKey(thursday),
    };
  });
}

/**
 * Return the 7 weekday column headers starting on `weekStart`.
 */
export function getWeekdayHeaders(weekStart: WeekStart): WeekdayHeader[] {
  const headers: WeekdayHeader[] = [];
  for (let i = 0; i < 7; i++) {
    const dayIndex = (weekStart + i) % 7;
    headers.push({
      dayIndex,
      shortLabel: WEEKDAY_SHORT[dayIndex],
      fullLabel: WEEKDAY_FULL[dayIndex],
    });
  }
  return headers;
}

/**
 * Format a date as a locale- and offset-independent lookup key ("YYYY-MM-DD").
 */
export function dateKey(date: moment.Moment): string {
  return date.format('YYYY-MM-DD');
}

/**
 * Compute milliseconds until 00:00:01 local time the following day.
 */
export function msUntilNextMidnight(now: Date = new Date()): number {
  const nextMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    1,
    0
  );
  return Math.max(1000, nextMidnight.getTime() - now.getTime());
}
