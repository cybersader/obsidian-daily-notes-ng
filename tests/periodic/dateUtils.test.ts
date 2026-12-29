import { moment } from 'obsidian';
import { DEFAULT_JOURNALS } from '../../src/constants';
import {
  formatDate,
  parseDate,
  parseNotePath,
  navigatePeriod,
  periodicityToMomentUnit,
} from '../../src/periodic/dateUtils';
import type { Periodicity } from '../../src/periodic/periodicity';

function defaultFormat(periodicity: Periodicity): string {
  const journal = DEFAULT_JOURNALS.find((j) => j.periodicity === periodicity);
  if (!journal) throw new Error(`Missing default journal for ${periodicity}`);
  return journal.format;
}

describe('dateUtils', () => {
  afterEach(() => {
    moment.locale('en');
  });

  describe('month and year ends', () => {
    test('Jan 31 plus one month lands on Feb 28 in a non-leap year and Feb 29 in a leap year', () => {
      const jan31NonLeap = moment('2026-01-31', 'YYYY-MM-DD', true);
      expect(formatDate(navigatePeriod(jan31NonLeap, 'monthly', 1), 'YYYY-MM-DD')).toBe('2026-02-28');

      const jan31Leap = moment('2024-01-31', 'YYYY-MM-DD', true);
      expect(formatDate(navigatePeriod(jan31Leap, 'monthly', 1), 'YYYY-MM-DD')).toBe('2024-02-29');
    });

    test('Feb 29 navigates across leap day and leap year boundaries', () => {
      const leapDay = moment('2024-02-29', 'YYYY-MM-DD', true);
      expect(formatDate(navigatePeriod(leapDay, 'daily', 1), 'YYYY-MM-DD')).toBe('2024-03-01');
      expect(formatDate(navigatePeriod(leapDay, 'daily', -1), 'YYYY-MM-DD')).toBe('2024-02-28');
      expect(formatDate(navigatePeriod(leapDay, 'yearly', 1), 'YYYY-MM-DD')).toBe('2025-02-28');
      expect(formatDate(navigatePeriod(leapDay, 'yearly', -1), 'YYYY-MM-DD')).toBe('2023-02-28');
    });

    test('Dec 31 to Jan 1 and Jan 1 to Dec 31 across year boundaries', () => {
      const dec31 = moment('2025-12-31', 'YYYY-MM-DD', true);
      expect(formatDate(navigatePeriod(dec31, 'daily', 1), 'YYYY-MM-DD')).toBe('2026-01-01');

      const jan1 = moment('2026-01-01', 'YYYY-MM-DD', true);
      expect(formatDate(navigatePeriod(jan1, 'daily', -1), 'YYYY-MM-DD')).toBe('2025-12-31');
    });

    test('navigatePeriod does not mutate the input moment instance', () => {
      const original = moment('2026-03-24', 'YYYY-MM-DD', true);
      const next = navigatePeriod(original, 'daily', 1);
      expect(formatDate(original, 'YYYY-MM-DD')).toBe('2026-03-24');
      expect(formatDate(next, 'YYYY-MM-DD')).toBe('2026-03-25');
    });
  });

  describe('default weekly format around New Year, 53-week years, and locales', () => {
    const weeklyFormat = defaultFormat('weekly');

    test.each(['en', 'en-gb', 'de'])('formats 53-week year boundaries accurately in locale %s', (loc) => {
      moment.locale(loc);

      // 2020 has 53 ISO weeks: Mon 2020-12-28 through Sun 2021-01-03 is 2020-W53
      expect(formatDate(moment('2020-12-28', 'YYYY-MM-DD', true), weeklyFormat)).toBe('2020-W53');
      expect(formatDate(moment('2020-12-31', 'YYYY-MM-DD', true), weeklyFormat)).toBe('2020-W53');
      expect(formatDate(moment('2021-01-01', 'YYYY-MM-DD', true), weeklyFormat)).toBe('2020-W53');
      expect(formatDate(moment('2021-01-03', 'YYYY-MM-DD', true), weeklyFormat)).toBe('2020-W53');
      expect(formatDate(moment('2021-01-04', 'YYYY-MM-DD', true), weeklyFormat)).toBe('2021-W01');

      // 2026 has 53 ISO weeks: Mon 2026-12-28 through Sun 2027-01-03 is 2026-W53
      expect(formatDate(moment('2026-12-28', 'YYYY-MM-DD', true), weeklyFormat)).toBe('2026-W53');
      expect(formatDate(moment('2026-12-31', 'YYYY-MM-DD', true), weeklyFormat)).toBe('2026-W53');
      expect(formatDate(moment('2027-01-01', 'YYYY-MM-DD', true), weeklyFormat)).toBe('2026-W53');
      expect(formatDate(moment('2027-01-04', 'YYYY-MM-DD', true), weeklyFormat)).toBe('2027-W01');
    });

    test.each(['en', 'en-gb', 'de'])(
      'prevents filename collision between Jan 1 and Dec 26 of the same calendar year in locale %s',
      (loc) => {
        moment.locale(loc);

        // Sat 2022-01-01 belongs to 2021-W52, while Mon 2022-12-26 belongs to 2022-W52
        const jan1 = formatDate(moment('2022-01-01', 'YYYY-MM-DD', true), weeklyFormat);
        const dec26 = formatDate(moment('2022-12-26', 'YYYY-MM-DD', true), weeklyFormat);
        expect(jan1).toBe('2021-W52');
        expect(dec26).toBe('2022-W52');
        expect(jan1).not.toBe(dec26);

        // Sun 2023-01-01 belongs to 2022-W52, while Mon 2023-12-25 belongs to 2023-W52
        expect(formatDate(moment('2023-01-01', 'YYYY-MM-DD', true), weeklyFormat)).toBe('2022-W52');
        expect(formatDate(moment('2023-12-25', 'YYYY-MM-DD', true), weeklyFormat)).toBe('2023-W52');

        // Mon 2024-12-30 belongs to 2025-W01 (Jan 1 2025 is Wednesday)
        expect(formatDate(moment('2024-12-30', 'YYYY-MM-DD', true), weeklyFormat)).toBe('2025-W01');
      }
    );

    test.each(['en', 'en-gb', 'de'])(
      'weekly format-then-parse round trip preserves the exact year and week in locale %s',
      (loc) => {
        moment.locale(loc);

        const cases: [string, string, string][] = [
          ['2020-12-31', '2020-W53', '2020-12-28'],
          ['2021-01-04', '2021-W01', '2021-01-04'],
          ['2022-01-01', '2021-W52', '2021-12-27'],
          ['2024-12-30', '2025-W01', '2024-12-30'],
          ['2026-12-31', '2026-W53', '2026-12-28'],
        ];

        for (const [input, expectedFormatted, expectedMonday] of cases) {
          const formatted = formatDate(moment(input, 'YYYY-MM-DD', true), weeklyFormat);
          expect(formatted).toBe(expectedFormatted);

          const parsed = parseDate(formatted, weeklyFormat);
          expect(parsed).not.toBeNull();
          expect(formatDate(parsed!, 'YYYY-MM-DD')).toBe(expectedMonday);
          expect(formatDate(parsed!, weeklyFormat)).toBe(expectedFormatted);
        }
      }
    );
  });

  describe('quarter boundaries', () => {
    const quarterlyFormat = defaultFormat('quarterly');

    test('formats and navigates across all four quarter boundaries and year transitions', () => {
      const q1End = moment('2026-03-31', 'YYYY-MM-DD', true);
      expect(formatDate(q1End, quarterlyFormat)).toBe('2026-Q1');
      expect(formatDate(navigatePeriod(q1End, 'quarterly', 1), quarterlyFormat)).toBe('2026-Q2');

      const q2End = moment('2026-06-30', 'YYYY-MM-DD', true);
      expect(formatDate(q2End, quarterlyFormat)).toBe('2026-Q2');
      expect(formatDate(navigatePeriod(q2End, 'quarterly', 1), quarterlyFormat)).toBe('2026-Q3');

      const q4End = moment('2026-12-31', 'YYYY-MM-DD', true);
      expect(formatDate(q4End, quarterlyFormat)).toBe('2026-Q4');
      expect(formatDate(navigatePeriod(q4End, 'quarterly', 1), quarterlyFormat)).toBe('2027-Q1');

      const q1Start = moment('2026-01-01', 'YYYY-MM-DD', true);
      expect(formatDate(navigatePeriod(q1Start, 'quarterly', -1), quarterlyFormat)).toBe('2025-Q4');
    });
  });

  describe('format then parse round trips across all default formats', () => {
    test('daily, weekly, monthly, quarterly, and yearly round-trip cleanly', () => {
      const checks: { periodicity: Periodicity; input: string; expectedLabel: string; expectedNext: string; expectedPrev: string }[] = [
        { periodicity: 'daily', input: '2026-03-24', expectedLabel: '2026-03-24', expectedNext: '2026-03-25', expectedPrev: '2026-03-23' },
        { periodicity: 'weekly', input: '2021-01-04', expectedLabel: '2021-W01', expectedNext: '2021-W02', expectedPrev: '2020-W53' },
        { periodicity: 'monthly', input: '2026-01-01', expectedLabel: '2026-01', expectedNext: '2026-02', expectedPrev: '2025-12' },
        { periodicity: 'quarterly', input: '2026-01-01', expectedLabel: '2026-Q1', expectedNext: '2026-Q2', expectedPrev: '2025-Q4' },
        { periodicity: 'yearly', input: '2026-01-01', expectedLabel: '2026', expectedNext: '2027', expectedPrev: '2025' },
      ];

      for (const c of checks) {
        const fmt = defaultFormat(c.periodicity);
        const formatted = formatDate(moment(c.input, 'YYYY-MM-DD', true), fmt);
        expect(formatted).toBe(c.expectedLabel);

        const parsed = parseDate(formatted, fmt);
        expect(parsed).not.toBeNull();
        expect(formatDate(parsed!, fmt)).toBe(c.expectedLabel);
        expect(formatDate(navigatePeriod(parsed!, c.periodicity, 1), fmt)).toBe(c.expectedNext);
        expect(formatDate(navigatePeriod(parsed!, c.periodicity, -1), fmt)).toBe(c.expectedPrev);
      }
    });

    test('parseDate uses strict parsing and returns null for malformed filenames', () => {
      expect(parseDate('not-a-date', 'YYYY-MM-DD')).toBeNull();
      expect(parseDate('2026-02-30', 'YYYY-MM-DD')).toBeNull();
      expect(parseDate('2026-3-4', 'YYYY-MM-DD')).toBeNull();
      expect(parseDate('2026-03-24-extra', 'YYYY-MM-DD')).toBeNull();
    });

    test('periodicityToMomentUnit maps every periodicity', () => {
      expect(periodicityToMomentUnit('daily')).toBe('day');
      expect(periodicityToMomentUnit('weekly')).toBe('week');
      expect(periodicityToMomentUnit('monthly')).toBe('month');
      expect(periodicityToMomentUnit('quarterly')).toBe('quarter');
      expect(periodicityToMomentUnit('yearly')).toBe('year');
    });
  });

  describe('parseNotePath', () => {
    test('parses flat and folder-note paths with and without subfolders', () => {
      expect(
        parseNotePath('Journal/Daily/2026-12-29.md', 'Journal/Daily', 'YYYY-MM-DD')?.format('YYYY-MM-DD')
      ).toBe('2026-12-29');
      expect(
        parseNotePath('Journal/Daily/2026-12-29/2026-12-29.md', 'Journal/Daily', 'YYYY-MM-DD')?.format('YYYY-MM-DD')
      ).toBe('2026-12-29');
      expect(
        parseNotePath('Journal/2026/12/2026-12-29.md', 'Journal', 'YYYY/MM/YYYY-MM-DD')?.format('YYYY-MM-DD')
      ).toBe('2026-12-29');
      expect(
        parseNotePath('Journal/2026/12/2026-12-29/2026-12-29.md', 'Journal', 'YYYY/MM/YYYY-MM-DD')?.format('YYYY-MM-DD')
      ).toBe('2026-12-29');
    });

    test('preserves year from folder path for YYYY/[M]MM and supports bracketed slash literals', () => {
      expect(
        parseNotePath('Journal/Monthly/2024/M03.md', 'Journal/Monthly', 'YYYY/[M]MM')?.format('YYYY-MM')
      ).toBe('2024-03');
      expect(
        parseNotePath('Journal/Monthly/2026/M03/M03.md', 'Journal/Monthly', 'YYYY/[M]MM')?.format('YYYY-MM')
      ).toBe('2026-03');
      expect(
        parseNotePath('Journal/2026/archive/daily/2026-12-29.md', 'Journal', 'YYYY/[archive/daily]/YYYY-MM-DD')?.format('YYYY-MM-DD')
      ).toBe('2026-12-29');
      expect(
        parseNotePath('2026/12/2026-12-29.md', '', 'YYYY/MM/YYYY-MM-DD')?.format('YYYY-MM-DD')
      ).toBe('2026-12-29');
    });

    test('rejects unrelated notes, non-markdown attachments, sibling folders, and mismatched parent dates', () => {
      expect(parseNotePath('Journal/2026/12/meeting-notes.md', 'Journal', 'YYYY/MM/YYYY-MM-DD')).toBeNull();
      expect(parseNotePath('Journal/2026/12/photo.png', 'Journal', 'YYYY/MM/YYYY-MM-DD')).toBeNull();
      expect(parseNotePath('Journal/2026/12/2026-12-29/attachment.md', 'Journal', 'YYYY/MM/YYYY-MM-DD')).toBeNull();
      expect(parseNotePath('Journal-Archive/2026/12/2026-12-29.md', 'Journal', 'YYYY/MM/YYYY-MM-DD')).toBeNull();
      expect(parseNotePath('Journal/2025/01/2026-12-29.md', 'Journal', 'YYYY/MM/YYYY-MM-DD')).toBeNull();
    });
  });
});
