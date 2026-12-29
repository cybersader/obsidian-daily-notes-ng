import { moment } from 'obsidian';
import { navigatePeriod, parseNotePath } from '../../src/periodic/dateUtils';

const OLD = 'gggg-[W]WW';

describe('weekly notes saved with the older gggg-[W]WW format', () => {
  afterEach(() => { moment.locale('en'); });

  test.each(['en', 'en-gb'])('reads the year from the filename (%s)', (locale) => {
    moment.locale(locale);
    // ISO week 30 of 2023 starts on Monday, July 24
    expect(parseNotePath('Weekly/2023-W30.md', 'Weekly', OLD)?.format('YYYY-MM-DD')).toBe('2023-07-24');
    expect(parseNotePath('Weekly/2023-W30/2023-W30.md', 'Weekly', OLD)?.format('YYYY-MM-DD')).toBe('2023-07-24');
  });

  test('next and previous stay in the same year', () => {
    const date = parseNotePath('Weekly/2023-W30.md', 'Weekly', OLD)!;
    expect(navigatePeriod(date, 'weekly', 1).format(OLD)).toBe('2023-W31');
    expect(navigatePeriod(date, 'weekly', -1).format(OLD)).toBe('2023-W29');
  });

  test('leaves formats that use matching week and year systems alone', () => {
    // US week 1 of 2023 starts on Sunday, January 1; ISO week 1 starts on Monday, January 2
    expect(parseNotePath('W/2023-W01.md', 'W', 'gggg-[W]ww')?.format('YYYY-MM-DD')).toBe('2023-01-01');
    expect(parseNotePath('W/2023-W01.md', 'W', 'GGGG-[W]WW')?.format('YYYY-MM-DD')).toBe('2023-01-02');
  });

  test('keeps bracketed text that looks like a date token', () => {
    expect(parseNotePath('W/gggg 2023-W30.md', 'W', '[gggg] gggg-[W]WW')?.format('YYYY-MM-DD')).toBe('2023-07-24');
  });
});
