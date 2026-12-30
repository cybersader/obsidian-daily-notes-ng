import { describe, test, expect, afterEach, spyOn } from 'bun:test';
import { moment } from 'obsidian';
import {
  createLocalNoon,
  dateKey,
  getMonthGrid,
  getMonthRows,
  getMonthStart,
  getWeekdayHeaders,
  shiftMonth,
  type WeekStart,
} from '../../src/calendar/calendarUtils';

function gridKeys(year: number, monthIndex: number, weekStart: WeekStart): string[][] {
  return getMonthGrid(getMonthStart(year, monthIndex), weekStart).map((row) =>
    row.map((day) => dateKey(day))
  );
}

describe('calendarUtils', () => {
  afterEach(() => {
    moment.locale('en');
  });

  describe('February 2026 (non-leap, starts Sunday Feb 1, ends Saturday Feb 28)', () => {
    test('Sunday week start produces exactly 4 rows from 2026-02-01 to 2026-02-28', () => {
      const rows = gridKeys(2026, 1, 0);
      expect(rows).toEqual([
        ['2026-02-01', '2026-02-02', '2026-02-03', '2026-02-04', '2026-02-05', '2026-02-06', '2026-02-07'],
        ['2026-02-08', '2026-02-09', '2026-02-10', '2026-02-11', '2026-02-12', '2026-02-13', '2026-02-14'],
        ['2026-02-15', '2026-02-16', '2026-02-17', '2026-02-18', '2026-02-19', '2026-02-20', '2026-02-21'],
        ['2026-02-22', '2026-02-23', '2026-02-24', '2026-02-25', '2026-02-26', '2026-02-27', '2026-02-28'],
      ]);
    });

    test('Monday week start produces 5 rows from 2026-01-26 to 2026-03-01', () => {
      const rows = gridKeys(2026, 1, 1);
      expect(rows).toHaveLength(5);
      expect(rows[0]).toEqual([
        '2026-01-26', '2026-01-27', '2026-01-28', '2026-01-29', '2026-01-30', '2026-01-31', '2026-02-01',
      ]);
      expect(rows[4]).toEqual([
        '2026-02-23', '2026-02-24', '2026-02-25', '2026-02-26', '2026-02-27', '2026-02-28', '2026-03-01',
      ]);
    });

    test('Saturday week start produces 5 rows from 2026-01-31 to 2026-03-06', () => {
      const rows = gridKeys(2026, 1, 6);
      expect(rows).toHaveLength(5);
      expect(rows[0]).toEqual([
        '2026-01-31', '2026-02-01', '2026-02-02', '2026-02-03', '2026-02-04', '2026-02-05', '2026-02-06',
      ]);
      expect(rows[4]).toEqual([
        '2026-02-28', '2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06',
      ]);
    });
  });

  describe('Leap February 2028 (starts Tuesday Feb 1, includes Tuesday Feb 29)', () => {
    test('Sunday, Monday, and Saturday starts include 2028-02-29 in the exact column', () => {
      const sunRows = gridKeys(2028, 1, 0);
      expect(sunRows).toHaveLength(5);
      expect(sunRows[0][0]).toBe('2028-01-30');
      expect(sunRows[0][2]).toBe('2028-02-01');
      expect(sunRows[4]).toEqual([
        '2028-02-27', '2028-02-28', '2028-02-29', '2028-03-01', '2028-03-02', '2028-03-03', '2028-03-04',
      ]);

      const monRows = gridKeys(2028, 1, 1);
      expect(monRows).toHaveLength(5);
      expect(monRows[0][0]).toBe('2028-01-31');
      expect(monRows[0][1]).toBe('2028-02-01');
      expect(monRows[4]).toEqual([
        '2028-02-28', '2028-02-29', '2028-03-01', '2028-03-02', '2028-03-03', '2028-03-04', '2028-03-05',
      ]);

      const satRows = gridKeys(2028, 1, 6);
      expect(satRows).toHaveLength(5);
      expect(satRows[0][0]).toBe('2028-01-29');
      expect(satRows[0][3]).toBe('2028-02-01');
      expect(satRows[4]).toEqual([
        '2028-02-26', '2028-02-27', '2028-02-28', '2028-02-29', '2028-03-01', '2028-03-02', '2028-03-03',
      ]);
    });
  });

  describe('Six-row months across each week start', () => {
    test('August 2026 requires 6 rows for Sunday and Monday starts, 5 rows for Saturday start', () => {
      const sunRows = gridKeys(2026, 7, 0);
      expect(sunRows).toHaveLength(6);
      expect(sunRows[0][0]).toBe('2026-07-26');
      expect(sunRows[0][6]).toBe('2026-08-01');
      expect(sunRows[5][1]).toBe('2026-08-31');
      expect(sunRows[5][6]).toBe('2026-09-05');

      const monRows = gridKeys(2026, 7, 1);
      expect(monRows).toHaveLength(6);
      expect(monRows[0][0]).toBe('2026-07-27');
      expect(monRows[0][5]).toBe('2026-08-01');
      expect(monRows[5][0]).toBe('2026-08-31');
      expect(monRows[5][6]).toBe('2026-09-06');

      const satRows = gridKeys(2026, 7, 6);
      expect(satRows).toHaveLength(5);
      expect(satRows[0][0]).toBe('2026-08-01');
      expect(satRows[4][6]).toBe('2026-09-04');
    });

    test('March 2026 requires 6 rows for Monday start and May 2026 requires 6 rows for Saturday start', () => {
      const marMon = gridKeys(2026, 2, 1);
      expect(marMon).toHaveLength(6);
      expect(marMon[0][0]).toBe('2026-02-23');
      expect(marMon[5][6]).toBe('2026-04-05');

      const maySat = gridKeys(2026, 4, 6);
      expect(maySat).toHaveLength(6);
      expect(maySat[0][0]).toBe('2026-04-25');
      expect(maySat[0][6]).toBe('2026-05-01');
      expect(maySat[5][1]).toBe('2026-05-31');
      expect(maySat[5][6]).toBe('2026-06-05');
    });
  });

  describe('Year ends and 53-week year 2026 (Thursday ISO week rule)', () => {
    test('December 2025 into January 2026 assigns 2026-W01 via Thursday 2026-01-01 for all week starts', () => {
      for (const weekStart of [0, 1, 6] as WeekStart[]) {
        const decRows = getMonthRows(getMonthStart(2025, 11), weekStart);
        const lastRow = decRows[decRows.length - 1];
        expect(dateKey(lastRow.thursday)).toBe('2026-01-01');
        expect(lastRow.isoWeek).toBe(1);
        expect(lastRow.isoWeekYear).toBe(2026);
        expect(lastRow.weekKey).toBe('2026-W01');
      }
    });

    test('December 2026 uses Thursday 2026-12-31 for 2026-W53 even when Sunday or Saturday start spans ISO weeks 52 and 53', () => {
      const sunRows = getMonthRows(getMonthStart(2026, 11), 0);
      const sunLast = sunRows[sunRows.length - 1];
      expect(sunLast.days.map(dateKey)).toEqual([
        '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02',
      ]);
      expect(dateKey(sunLast.thursday)).toBe('2026-12-31');
      expect(sunLast.isoWeek).toBe(53);
      expect(sunLast.isoWeekYear).toBe(2026);
      expect(sunLast.weekKey).toBe('2026-W53');

      const monRows = getMonthRows(getMonthStart(2026, 11), 1);
      const monLast = monRows[monRows.length - 1];
      expect(monLast.days.map(dateKey)).toEqual([
        '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03',
      ]);
      expect(dateKey(monLast.thursday)).toBe('2026-12-31');
      expect(monLast.weekKey).toBe('2026-W53');

      const satRows = getMonthRows(getMonthStart(2026, 11), 6);
      const satLast = satRows[satRows.length - 1];
      expect(satLast.days.map(dateKey)).toEqual([
        '2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01',
      ]);
      expect(dateKey(satLast.thursday)).toBe('2026-12-31');
      expect(satLast.weekKey).toBe('2026-W53');
    });

    test('January 2027 transitions cleanly from 2026-W53 to 2027-W01 for all week starts', () => {
      for (const weekStart of [0, 1, 6] as WeekStart[]) {
        const janRows = getMonthRows(getMonthStart(2027, 0), weekStart);
        expect(janRows[0].weekKey).toBe('2026-W53');
        expect(dateKey(janRows[0].thursday)).toBe('2026-12-31');
        expect(janRows[1].weekKey).toBe('2027-W01');
        expect(dateKey(janRows[1].thursday)).toBe('2027-01-07');
      }
    });
  });

  describe('Locale safety, weekday headers, and noon construction', () => {
    test('never calls moment.updateLocale or changes global moment locale', () => {
      const updateSpy = spyOn(moment, 'updateLocale');
      moment.locale('de');

      for (const weekStart of [0, 1, 6] as WeekStart[]) {
        getMonthRows(getMonthStart(2026, 11), weekStart);
        getWeekdayHeaders(weekStart);
      }

      expect(updateSpy).not.toHaveBeenCalled();
      expect(moment.locale()).toBe('de');
      updateSpy.mockRestore();
    });

    test('orders weekday headers according to weekStart', () => {
      expect(getWeekdayHeaders(0).map((h) => h.shortLabel)).toEqual(['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']);
      expect(getWeekdayHeaders(1).map((h) => h.shortLabel)).toEqual(['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sat'.slice(0, 2), 'Su']);
      expect(getWeekdayHeaders(6).map((h) => h.shortLabel)).toEqual(['Sa', 'Su', 'Mo', 'Tu', 'We', 'Th', 'Fr']);
    });

    test('builds every cell at local noon (12:00:00) and shifts months across year ends', () => {
      const grid = getMonthGrid(createLocalNoon(2026, 11, 31), 1);
      for (const week of grid) {
        for (const day of week) {
          expect(day.hour()).toBe(12);
          expect(day.minute()).toBe(0);
          expect(day.second()).toBe(0);
        }
      }

      const dec2026 = getMonthStart(2026, 11);
      expect(dateKey(shiftMonth(dec2026, 1))).toBe('2027-01-01');
      expect(dateKey(shiftMonth(getMonthStart(2026, 0), -1))).toBe('2025-12-01');
    });
  });
});
