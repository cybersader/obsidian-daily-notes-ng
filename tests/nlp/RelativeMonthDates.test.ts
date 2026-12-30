import { DateParser } from '../../src/nlp/DateParser';
import { DateSuggest } from '../../src/nlp/DateSuggest';
import { DEFAULT_SETTINGS } from '../../src/constants';
import { describe, test, expect, afterEach, setSystemTime } from 'bun:test';

function ymd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function calendarDaysInMonth(year: number, month1Based: number): number {
  const lengths = [0, 31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return lengths[month1Based];
}

function independentCalendarAdd(
  refY: number,
  refM: number,
  refD: number,
  delta: { years?: number; quarters?: number; months?: number; weeks?: number; days?: number }
): string {
  const totalMonths = (delta.years ?? 0) * 12 + (delta.quarters ?? 0) * 3 + (delta.months ?? 0);
  let y = refY;
  let m = refM;
  let d = refD;

  if (totalMonths !== 0) {
    const zeroBasedMonth = (refM - 1) + totalMonths;
    y = refY + Math.floor(zeroBasedMonth / 12);
    m = ((zeroBasedMonth % 12) + 12) % 12 + 1;
    const maxDay = calendarDaysInMonth(y, m);
    if (d > maxDay) d = maxDay;
  }

  let remainingDays = (delta.weeks ?? 0) * 7 + (delta.days ?? 0);
  while (remainingDays > 0) {
    const dim = calendarDaysInMonth(y, m);
    if (d + remainingDays <= dim) {
      d += remainingDays;
      remainingDays = 0;
    } else {
      remainingDays -= dim - d + 1;
      d = 1;
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
  }
  while (remainingDays < 0) {
    if (d + remainingDays >= 1) {
      d += remainingDays;
      remainingDays = 0;
    } else {
      remainingDays += d;
      m -= 1;
      if (m < 1) {
        m = 12;
        y -= 1;
      }
      d = calendarDaysInMonth(y, m);
    }
  }

  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

describe('Relative month, quarter, and year clamping', () => {
  const parser = new DateParser();

  afterEach(() => {
    setSystemTime();
  });

  test('clamps "last month" and "past month" at month ends, including Dec 31, 2026 and leap/non-leap Mar 31', () => {
    const dec31 = new Date(2026, 11, 31, 12, 0, 0);
    const dec31Last = parser.parse('last month', dec31);
    expect(dec31Last).not.toBeNull();
    expect(ymd(dec31Last!.date)).toBe('2026-11-30');
    expect(dec31Last!.text).toBe('last month');
    expect(dec31Last!.index).toBe(0);

    const mar31NonLeap = new Date(2026, 2, 31, 12, 0, 0);
    expect(ymd(parser.parse('last month', mar31NonLeap)!.date)).toBe('2026-02-28');
    expect(ymd(parser.parse('past month', mar31NonLeap)!.date)).toBe('2026-02-28');

    const mar31Leap = new Date(2028, 2, 31, 12, 0, 0);
    expect(ymd(parser.parse('last month', mar31Leap)!.date)).toBe('2028-02-29');

    const may31 = new Date(2026, 4, 31, 12, 0, 0);
    expect(ymd(parser.parse('last month', may31)!.date)).toBe('2026-04-30');
  });

  test('clamps "next month" and "after this month" at month ends', () => {
    const jan31NonLeap = new Date(2026, 0, 31, 12, 0, 0);
    const jan31Next = parser.parse('next month', jan31NonLeap);
    expect(jan31Next).not.toBeNull();
    expect(ymd(jan31Next!.date)).toBe('2026-02-28');
    expect(jan31Next!.text).toBe('next month');
    expect(jan31Next!.index).toBe(0);
    expect(ymd(parser.parse('after this month', jan31NonLeap)!.date)).toBe('2026-02-28');

    const jan31Leap = new Date(2028, 0, 31, 12, 0, 0);
    expect(ymd(parser.parse('next month', jan31Leap)!.date)).toBe('2028-02-29');

    const dec31 = new Date(2026, 11, 31, 12, 0, 0);
    expect(ymd(parser.parse('next month', dec31)!.date)).toBe('2027-01-31');

    const mar31 = new Date(2026, 2, 31, 12, 0, 0);
    expect(ymd(parser.parse('next month', mar31)!.date)).toBe('2026-04-30');
  });

  test('clamps month quantities written as digits, words, articles, and abbreviations', () => {
    const dec31 = new Date(2026, 11, 31, 12, 0, 0);
    expect(ymd(parser.parse('a month ago', dec31)!.date)).toBe('2026-11-30');
    expect(ymd(parser.parse('one month ago', dec31)!.date)).toBe('2026-11-30');
    expect(ymd(parser.parse('1 month ago', dec31)!.date)).toBe('2026-11-30');
    expect(ymd(parser.parse('1 mo ago', dec31)!.date)).toBe('2026-11-30');
    expect(ymd(parser.parse('in 2 months', dec31)!.date)).toBe('2027-02-28');
    expect(ymd(parser.parse('in two months', dec31)!.date)).toBe('2027-02-28');
    expect(ymd(parser.parse('2 months from now', dec31)!.date)).toBe('2027-02-28');
    expect(ymd(parser.parse('next 2 months', dec31)!.date)).toBe('2027-02-28');
    expect(ymd(parser.parse('+2 months', dec31)!.date)).toBe('2027-02-28');
    expect(ymd(parser.parse('in a couple months', dec31)!.date)).toBe('2027-02-28');
    expect(ymd(parser.parse('a few months ago', dec31)!.date)).toBe('2026-09-30');

    const jan31 = new Date(2026, 0, 31, 12, 0, 0);
    expect(ymd(parser.parse('in a month', jan31)!.date)).toBe('2026-02-28');
    expect(ymd(parser.parse('in 1 month', jan31)!.date)).toBe('2026-02-28');
    expect(ymd(parser.parse('in one month', jan31)!.date)).toBe('2026-02-28');
    expect(ymd(parser.parse('1 month later', jan31)!.date)).toBe('2026-02-28');
    expect(ymd(parser.parse('within 1 month', jan31)!.date)).toBe('2026-02-28');

    const may31 = new Date(2026, 4, 31, 12, 0, 0);
    expect(ymd(parser.parse('3 months ago', may31)!.date)).toBe('2026-02-28');
    expect(ymd(parser.parse('three months ago', may31)!.date)).toBe('2026-02-28');
    expect(ymd(parser.parse('last 3 months', may31)!.date)).toBe('2026-02-28');
    expect(ymd(parser.parse('-3 months', may31)!.date)).toBe('2026-02-28');
  });

  test('clamps quarter phrases at month ends and leap years', () => {
    const mar31 = new Date(2026, 2, 31, 12, 0, 0);
    expect(ymd(parser.parse('next quarter', mar31)!.date)).toBe('2026-06-30');
    expect(ymd(parser.parse('in 1 quarter', mar31)!.date)).toBe('2026-06-30');
    expect(ymd(parser.parse('in a quarter', mar31)!.date)).toBe('2026-06-30');

    const may31NonLeap = new Date(2026, 4, 31, 12, 0, 0);
    expect(ymd(parser.parse('last quarter', may31NonLeap)!.date)).toBe('2026-02-28');
    expect(ymd(parser.parse('a quarter ago', may31NonLeap)!.date)).toBe('2026-02-28');
    expect(ymd(parser.parse('last qtr', may31NonLeap)!.date)).toBe('2026-02-28');

    const may31Leap = new Date(2028, 4, 31, 12, 0, 0);
    expect(ymd(parser.parse('last quarter', may31Leap)!.date)).toBe('2028-02-29');

    const dec31 = new Date(2026, 11, 31, 12, 0, 0);
    expect(ymd(parser.parse('last quarter', dec31)!.date)).toBe('2026-09-30');
    expect(ymd(parser.parse('next quarter', dec31)!.date)).toBe('2027-03-31');
    expect(ymd(parser.parse('in 2 quarters', dec31)!.date)).toBe('2027-06-30');
    expect(ymd(parser.parse('2 quarters ago', dec31)!.date)).toBe('2026-06-30');

    const nov30 = new Date(2026, 10, 30, 12, 0, 0);
    expect(ymd(parser.parse('next quarter', nov30)!.date)).toBe('2027-02-28');
  });

  test('clamps year phrases across leap day Feb 29', () => {
    const feb29 = new Date(2028, 1, 29, 12, 0, 0);
    expect(ymd(parser.parse('next year', feb29)!.date)).toBe('2029-02-28');
    expect(ymd(parser.parse('last year', feb29)!.date)).toBe('2027-02-28');
    expect(ymd(parser.parse('a year ago', feb29)!.date)).toBe('2027-02-28');
    expect(ymd(parser.parse('in 2 years', feb29)!.date)).toBe('2030-02-28');
    expect(ymd(parser.parse('2 years ago', feb29)!.date)).toBe('2026-02-28');
    expect(ymd(parser.parse('in 4 years', feb29)!.date)).toBe('2032-02-29');

    const dec31 = new Date(2026, 11, 31, 12, 0, 0);
    expect(ymd(parser.parse('last year', dec31)!.date)).toBe('2025-12-31');
    expect(ymd(parser.parse('next year', dec31)!.date)).toBe('2027-12-31');
  });

  test('clamps mixed-unit phrases before adding weeks, days, or hours', () => {
    const jan31 = new Date(2026, 0, 31, 12, 0, 0);
    expect(ymd(parser.parse('in 1 month and 3 days', jan31)!.date)).toBe('2026-03-03');
    expect(ymd(parser.parse('in 1 quarter and 1 month', jan31)!.date)).toBe('2026-05-31');

    const monthPlusHours = parser.parse('in 1 month and 2 hours', jan31);
    expect(monthPlusHours).not.toBeNull();
    expect(ymd(monthPlusHours!.date)).toBe('2026-02-28');
    expect(monthPlusHours!.date.getHours()).toBe(14);

    const mar31 = new Date(2026, 2, 31, 12, 0, 0);
    expect(ymd(parser.parse('1 month 2 weeks ago', mar31)!.date)).toBe('2026-02-14');

    const dec31 = new Date(2026, 11, 31, 12, 0, 0);
    expect(ymd(parser.parse('1 month and 3 days ago', dec31)!.date)).toBe('2026-11-27');

    const feb29 = new Date(2028, 1, 29, 12, 0, 0);
    expect(ymd(parser.parse('in 1 year and 1 month', feb29)!.date)).toBe('2029-03-29');
  });

  test('clamps relative month offsets attached to explicit dates', () => {
    const ref = new Date(2026, 11, 31, 12, 0, 0);

    const afterMinus = parser.parse('March 31, 2026 -1 month', ref);
    expect(afterMinus).not.toBeNull();
    expect(ymd(afterMinus!.date)).toBe('2026-02-28');
    expect(afterMinus!.text).toBe('March 31, 2026 -1 month');
    expect(afterMinus!.index).toBe(0);

    const afterPlus = parser.parse('Jan 31, 2026 +1 month', ref);
    expect(afterPlus).not.toBeNull();
    expect(ymd(afterPlus!.date)).toBe('2026-02-28');
    expect(afterPlus!.text).toBe('Jan 31, 2026 +1 month');
    expect(afterPlus!.index).toBe(0);

    const beforeDate = parser.parse('1 month before March 31, 2026', ref);
    expect(beforeDate).not.toBeNull();
    expect(ymd(beforeDate!.date)).toBe('2026-02-28');
    expect(beforeDate!.text).toBe('1 month before March 31, 2026');
    expect(beforeDate!.index).toBe(0);

    const afterDate = parser.parse('1 month after Jan 31, 2026', ref);
    expect(afterDate).not.toBeNull();
    expect(ymd(afterDate!.date)).toBe('2026-02-28');
    expect(afterDate!.text).toBe('1 month after Jan 31, 2026');
    expect(afterDate!.index).toBe(0);
  });

  test('preserves local calendar day and explicit clock time across DST transitions', () => {
    // 00:30 on Mar 31 crosses US DST back into EST; must remain Feb 28 (not Feb 27 23:30)
    const mar31Early = new Date(2026, 2, 31, 0, 30, 0);
    expect(ymd(parser.parse('last month', mar31Early)!.date)).toBe('2026-02-28');

    // 23:30 on Apr 30 crosses NZ DST back into NZDT; must remain Mar 30 (not Mar 31 00:30)
    const apr30Late = new Date(2026, 3, 30, 23, 30, 0);
    expect(ymd(parser.parse('last month', apr30Late)!.date)).toBe('2026-03-30');

    // Explicit clock times keep both clamped date and 15:00 local time
    const jan31 = new Date(2026, 0, 31, 12, 0, 0);
    const jan31At3pm = parser.parse('next month at 3pm', jan31);
    expect(jan31At3pm).not.toBeNull();
    expect(ymd(jan31At3pm!.date)).toBe('2026-02-28');
    expect(jan31At3pm!.date.getHours()).toBe(15);
    expect(jan31At3pm!.text).toBe('next month at 3pm');
    expect(jan31At3pm!.index).toBe(0);

    const feb15 = new Date(2026, 1, 15, 12, 0, 0);
    const feb15At3pm = parser.parse('next month at 3pm', feb15);
    expect(ymd(feb15At3pm!.date)).toBe('2026-03-15');
    expect(feb15At3pm!.date.getHours()).toBe(15);

    const mar23 = new Date(2026, 2, 23, 12, 0, 0);
    const mar23At3pm = parser.parse('next month at 3pm', mar23);
    expect(ymd(mar23At3pm!.date)).toBe('2026-04-23');
    expect(mar23At3pm!.date.getHours()).toBe(15);

    const mar31 = new Date(2026, 2, 31, 12, 0, 0);
    const mar31At3pm = parser.parse('last month at 3pm', mar31);
    expect(ymd(mar31At3pm!.date)).toBe('2026-02-28');
    expect(mar31At3pm!.date.getHours()).toBe(15);
  });

  test('keeps weeks, days, weekdays, explicit dates, "this month", "end of month", and fractional phrases unaffected', () => {
    const dec31 = new Date(2026, 11, 31, 12, 0, 0);
    expect(ymd(parser.parse('this month', dec31)!.date)).toBe('2026-12-01');
    expect(ymd(parser.parse('this year', dec31)!.date)).toBe('2026-01-01');
    expect(ymd(parser.parse('may 5', dec31)!.date)).toBe('2027-05-05');
    expect(ymd(parser.parse('march 31', dec31)!.date)).toBe('2027-03-31');
    expect(parser.parse('feb 30', dec31)).toBeNull();
    expect(parser.parse('end of month', dec31)).toBeNull();

    const mar31 = new Date(2026, 2, 31, 12, 0, 0);
    expect(ymd(parser.parse('last week', mar31)!.date)).toBe('2026-03-24');
    expect(ymd(parser.parse('in 2 weeks', mar31)!.date)).toBe('2026-04-14');
    expect(ymd(parser.parse('in 3 days', mar31)!.date)).toBe('2026-04-03');
    expect(ymd(parser.parse('last mon', mar31)!.date)).toBe('2026-03-30');
    expect(ymd(parser.parse('in half a month', mar31)!.date)).toBe('2026-04-14');

    const mar23 = new Date(2026, 2, 23, 12, 0, 0);
    expect(ymd(parser.parse('next friday', mar23)!.date)).toBe('2026-04-03');
  });

  test('DateSuggest and parseAll preserve exact text and index on Dec 31, 2026 and Mar 31, 2026', () => {
    setSystemTime(new Date(2026, 11, 31, 12, 0, 0));
    const suggest = new DateSuggest({} as any, structuredClone(DEFAULT_SETTINGS));

    expect(suggest.getSuggestions({ query: 'last month' } as any)[0]?.formatted).toBe('2026-11-30');
    expect(suggest.getSuggestions({ query: 'in 2 months' } as any)[0]?.formatted).toBe('2027-02-28');
    expect(suggest.getSuggestions({ query: 'last month at 3pm' } as any)[0]?.formatted).toBe('2026-11-30');
    expect(suggest.getSuggestions({ query: 'bob went home last month' } as any)).toEqual([]);

    setSystemTime(new Date(2026, 2, 31, 12, 0, 0));
    expect(suggest.getSuggestions({ query: 'last month' } as any)[0]?.formatted).toBe('2026-02-28');
    expect(suggest.getSuggestions({ query: 'next month' } as any)[0]?.formatted).toBe('2026-04-30');
    expect(suggest.getSuggestions({ query: 'in 1 month and 3 days' } as any)[0]?.formatted).toBe('2026-05-03');

    const mar31 = new Date(2026, 2, 31, 12, 0, 0);
    const all = parser.parseAll('Draft last month; review next month', mar31);
    expect(all).toHaveLength(2);
    expect(ymd(all[0].date)).toBe('2026-02-28');
    expect(all[0].text).toBe('last month');
    expect(all[0].index).toBe(6);
    expect(ymd(all[1].date)).toBe('2026-04-30');
    expect(all[1].text).toBe('next month');
    expect(all[1].index).toBe(25);
  });

  test('matches independent calendar arithmetic on every day from 2026-01-01 to 2028-12-31', () => {
    const cases: Array<{
      phrase: string;
      delta: { years?: number; quarters?: number; months?: number; weeks?: number; days?: number };
    }> = [
      { phrase: 'last month', delta: { months: -1 } },
      { phrase: 'next month', delta: { months: 1 } },
      { phrase: 'a month ago', delta: { months: -1 } },
      { phrase: 'in 1 month', delta: { months: 1 } },
      { phrase: 'in 2 months', delta: { months: 2 } },
      { phrase: '3 months ago', delta: { months: -3 } },
      { phrase: 'last quarter', delta: { quarters: -1 } },
      { phrase: 'next quarter', delta: { quarters: 1 } },
      { phrase: 'last year', delta: { years: -1 } },
      { phrase: 'next year', delta: { years: 1 } },
      { phrase: 'in 2 years', delta: { years: 2 } },
      { phrase: 'in 1 month and 3 days', delta: { months: 1, days: 3 } },
      { phrase: '1 month 2 weeks ago', delta: { months: -1, weeks: -2 } },
    ];

    let dayCount = 0;
    for (let y = 2026; y <= 2028; y++) {
      for (let m = 1; m <= 12; m++) {
        const dim = calendarDaysInMonth(y, m);
        for (let d = 1; d <= dim; d++) {
          dayCount++;
          const ref = new Date(y, m - 1, d, 12, 0, 0);
          for (const { phrase, delta } of cases) {
            const result = parser.parse(phrase, ref);
            expect(result).not.toBeNull();
            expect(ymd(result!.date)).toBe(independentCalendarAdd(y, m, d, delta));
          }
        }
      }
    }
    expect(dayCount).toBe(1096);
  });
});
