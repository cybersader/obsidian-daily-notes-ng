import { describe, test, expect } from 'bun:test';
import {
  dateKey,
  getMonthRows,
  getMonthStart,
  type WeekStart,
} from '../../src/calendar/calendarUtils';

const currentTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
const isNewYork = currentTz === 'America/New_York';

describe('Calendar DST month grids (America/New_York)', () => {
  if (!isNewYork) {
    test('runs calendar DST month checks in a subprocess with TZ=America/New_York', () => {
      const proc = Bun.spawnSync(['bun', 'test', 'tests/calendar/calendarDst.test.ts'], {
        env: { ...process.env, TZ: 'America/New_York' },
        stdout: 'pipe',
        stderr: 'pipe',
      });
      const output = proc.stdout.toString() + proc.stderr.toString();
      if (proc.exitCode !== 0) {
        throw new Error(`TZ=America/New_York subprocess failed (exit ${proc.exitCode}):\n${output}`);
      }
      expect(proc.exitCode).toBe(0);
    });
    return;
  }

  test('confirms process timezone is America/New_York', () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('America/New_York');
  });

  test('March 2026 (spring forward on 2026-03-08) has no skipped or repeated days and stays at local noon', () => {
    const expectedBounds: Record<WeekStart, { rows: number; first: string; last: string }> = {
      0: { rows: 5, first: '2026-03-01', last: '2026-04-04' },
      1: { rows: 6, first: '2026-02-23', last: '2026-04-05' },
      6: { rows: 5, first: '2026-02-28', last: '2026-04-03' },
    };

    for (const weekStart of [0, 1, 6] as WeekStart[]) {
      const rows = getMonthRows(getMonthStart(2026, 2), weekStart);
      expect(rows).toHaveLength(expectedBounds[weekStart].rows);

      const flatDays = rows.flatMap((r) => r.days);
      const keys = flatDays.map(dateKey);

      expect(keys[0]).toBe(expectedBounds[weekStart].first);
      expect(keys[keys.length - 1]).toBe(expectedBounds[weekStart].last);
      // Every cell is unique — no duplicated day around DST
      expect(new Set(keys).size).toBe(keys.length);
      // Contains every day of March 2026
      for (let d = 1; d <= 31; d++) {
        expect(keys).toContain(`2026-03-${String(d).padStart(2, '0')}`);
      }

      // Every day is built at 12:00 local time
      for (const day of flatDays) {
        expect(day.hour()).toBe(12);
        expect(day.minute()).toBe(0);
      }

      const mar7 = flatDays.find((d) => dateKey(d) === '2026-03-07')!;
      const mar8 = flatDays.find((d) => dateKey(d) === '2026-03-08')!;
      const mar9 = flatDays.find((d) => dateKey(d) === '2026-03-09')!;
      expect(mar7.utcOffset()).toBe(-300); // EST
      expect(mar8.utcOffset()).toBe(-240); // EDT at noon after 02:00 spring forward
      expect(mar9.utcOffset()).toBe(-240); // EDT
    }
  });

  test('November 2026 (fall back on 2026-11-01) has no repeated or skipped days and stays at local noon', () => {
    const expectedBounds: Record<WeekStart, { rows: number; first: string; last: string }> = {
      0: { rows: 5, first: '2026-11-01', last: '2026-12-05' },
      1: { rows: 6, first: '2026-10-26', last: '2026-12-06' },
      6: { rows: 5, first: '2026-10-31', last: '2026-12-04' },
    };

    for (const weekStart of [0, 1, 6] as WeekStart[]) {
      const rows = getMonthRows(getMonthStart(2026, 10), weekStart);
      expect(rows).toHaveLength(expectedBounds[weekStart].rows);

      const flatDays = rows.flatMap((r) => r.days);
      const keys = flatDays.map(dateKey);

      expect(keys[0]).toBe(expectedBounds[weekStart].first);
      expect(keys[keys.length - 1]).toBe(expectedBounds[weekStart].last);
      expect(new Set(keys).size).toBe(keys.length);
      for (let d = 1; d <= 30; d++) {
        expect(keys).toContain(`2026-11-${String(d).padStart(2, '0')}`);
      }

      for (const day of flatDays) {
        expect(day.hour()).toBe(12);
        expect(day.minute()).toBe(0);
      }

      const nov1 = flatDays.find((d) => dateKey(d) === '2026-11-01')!;
      const nov2 = flatDays.find((d) => dateKey(d) === '2026-11-02')!;
      expect(nov1.utcOffset()).toBe(-300); // EST at noon after 02:00 fall back
      expect(nov2.utcOffset()).toBe(-300); // EST

      const oct31 = flatDays.find((d) => dateKey(d) === '2026-10-31');
      if (oct31) {
        expect(oct31.utcOffset()).toBe(-240); // EDT
      }
    }
  });
});
