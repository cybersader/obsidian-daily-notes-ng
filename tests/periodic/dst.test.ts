import { moment } from 'obsidian';
import { formatDate, navigatePeriod, parseDate } from '../../src/periodic/dateUtils';

/**
 * Clock-change (DST) tests.
 * Changing TZ mid-process is unreliable in JS runtimes, so:
 * 1. When this test file is executed directly with `TZ=America/New_York bun test`,
 *    all assertions run in-process under America/New_York.
 * 2. When executed under another timezone (e.g. plain `bun test` in UTC),
 *    the outer test spawns a fresh `bun test` child process with `TZ=America/New_York`
 *    so the exact same DST assertions always execute in a true America/New_York process.
 */
const currentTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
const isNewYork = currentTz === 'America/New_York';

describe('DST day navigation (America/New_York)', () => {
  if (!isNewYork) {
    test('runs DST navigation checks in a subprocess with TZ=America/New_York', () => {
      const proc = Bun.spawnSync(['bun', 'test', 'tests/periodic/dst.test.ts'], {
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

  test('navigates day by day across spring-forward DST change (2026-03-08) without skipping or repeating a day', () => {
    // 2026-03-08: clocks spring forward at 02:00 EST (-05:00) -> 03:00 EDT (-04:00) (23-hour day)
    const start = parseDate('2026-03-07', 'YYYY-MM-DD')!;
    expect(start.utcOffset()).toBe(-300); // EST

    const day1 = navigatePeriod(start, 'daily', 1);
    const day2 = navigatePeriod(day1, 'daily', 1);
    const day3 = navigatePeriod(day2, 'daily', 1);

    expect(formatDate(day1, 'YYYY-MM-DD')).toBe('2026-03-08');
    expect(day1.utcOffset()).toBe(-300); // 00:00 on Mar 8 is still EST
    expect(formatDate(day2, 'YYYY-MM-DD')).toBe('2026-03-09');
    expect(day2.utcOffset()).toBe(-240); // 00:00 on Mar 9 is EDT
    expect(formatDate(day3, 'YYYY-MM-DD')).toBe('2026-03-10');

    // Step backward across the same 23-hour day
    expect(formatDate(navigatePeriod(day3, 'daily', -1), 'YYYY-MM-DD')).toBe('2026-03-09');
    expect(formatDate(navigatePeriod(day2, 'daily', -1), 'YYYY-MM-DD')).toBe('2026-03-08');
    expect(formatDate(navigatePeriod(day1, 'daily', -1), 'YYYY-MM-DD')).toBe('2026-03-07');
  });

  test('navigates day by day across fall-back DST change (2026-11-01) without repeating or skipping a day', () => {
    // 2026-11-01: clocks fall back at 02:00 EDT (-04:00) -> 01:00 EST (-05:00) (25-hour day)
    const start = parseDate('2026-10-31', 'YYYY-MM-DD')!;
    expect(start.utcOffset()).toBe(-240); // EDT

    const day1 = navigatePeriod(start, 'daily', 1);
    const day2 = navigatePeriod(day1, 'daily', 1);
    const day3 = navigatePeriod(day2, 'daily', 1);

    expect(formatDate(day1, 'YYYY-MM-DD')).toBe('2026-11-01');
    expect(day1.utcOffset()).toBe(-240); // 00:00 on Nov 1 is still EDT
    expect(formatDate(day2, 'YYYY-MM-DD')).toBe('2026-11-02');
    expect(day2.utcOffset()).toBe(-300); // 00:00 on Nov 2 is EST
    expect(formatDate(day3, 'YYYY-MM-DD')).toBe('2026-11-03');

    // Step backward across the same 25-hour day
    expect(formatDate(navigatePeriod(day3, 'daily', -1), 'YYYY-MM-DD')).toBe('2026-11-02');
    expect(formatDate(navigatePeriod(day2, 'daily', -1), 'YYYY-MM-DD')).toBe('2026-11-01');
    expect(formatDate(navigatePeriod(day1, 'daily', -1), 'YYYY-MM-DD')).toBe('2026-10-31');
  });

  test('late-evening and early-morning timestamps stay on the right calendar day across DST transitions', () => {
    // 23:30 on Mar 7 + 1 day must be Mar 8 (not Mar 9)
    const lateBeforeSpring = moment('2026-03-07 23:30', 'YYYY-MM-DD HH:mm', true);
    expect(formatDate(navigatePeriod(lateBeforeSpring, 'daily', 1), 'YYYY-MM-DD')).toBe('2026-03-08');
    expect(formatDate(navigatePeriod(navigatePeriod(lateBeforeSpring, 'daily', 1), 'daily', 1), 'YYYY-MM-DD')).toBe('2026-03-09');

    // 00:30 on Nov 1 + 1 day must be Nov 2 (not Nov 1 repeated)
    const earlyFallBack = moment('2026-11-01 00:30', 'YYYY-MM-DD HH:mm', true);
    expect(formatDate(navigatePeriod(earlyFallBack, 'daily', 1), 'YYYY-MM-DD')).toBe('2026-11-02');
    expect(formatDate(navigatePeriod(earlyFallBack, 'daily', -1), 'YYYY-MM-DD')).toBe('2026-10-31');
  });
});
