import { afterEach, expect, setSystemTime, test } from 'bun:test';
import { moment } from 'obsidian';
import DailyNotesNGPlugin from '../../src/main';
import { DEFAULT_SETTINGS } from '../../src/constants';
import { buildTemplateContext } from '../../src/templates/templateVariables';

afterEach(() => { setSystemTime(); });

test('{{time}} is the clock time, while {{date}} stays the date of the note', () => {
  setSystemTime(new Date(2026, 11, 30, 9, 42));
  const calendarDay = moment('2027-01-05 12:00', 'YYYY-MM-DD HH:mm', true);
  expect(buildTemplateContext('2027-01-05', calendarDay)).toMatchObject({ date: '2027-01-05', time: '09:42' });
});

test('the weekly name notice closes once no journal needs the corrected format', async () => {
  const plugin: any = new (DailyNotesNGPlugin as any)();
  plugin.saveData = async () => {};
  plugin.settings = structuredClone(DEFAULT_SETTINGS);
  const weekly = plugin.settings.journals.find((j: any) => j.periodicity === 'weekly');
  weekly.format = 'gggg-[W]WW';
  let hidden = 0;
  plugin.weeklyFormatNotice = { hide: () => { hidden++; } };
  await plugin.saveSettings();
  expect(hidden).toBe(0);
  weekly.format = 'GGGG-[W]WW';
  await plugin.saveSettings();
  await plugin.saveSettings();
  expect(hidden).toBe(1);
});
