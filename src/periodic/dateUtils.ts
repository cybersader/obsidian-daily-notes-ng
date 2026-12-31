import { moment, normalizePath } from 'obsidian';
import type { Periodicity } from './periodicity';
import { NEW_WEEKLY_FORMAT, OLD_WEEKLY_FORMAT, resolveSafeLegacyWeeklyDate } from './legacyWeekly';

/**
 * Get the current date as a Moment object.
 */
export function today(): moment.Moment {
  return (window as any).moment();
}

/**
 * Format a date using the configured format string for a periodicity.
 */
export function formatDate(date: moment.Moment, format: string): string {
  return date.format(format);
}

/**
 * Parse a filename back to a date using a format string.
 */
export function parseDate(filename: string, format: string): moment.Moment | null {
  const parsed = (window as any).moment(filename, format, true);
  return parsed.isValid() ? parsed : null;
}

/**
 * Parse a note's vault path back to a date relative to its journal folder.
 * Supports flat (`<folder>/<formatted>.md`) and folder-note (`<folder>/<formatted>/<leaf>.md`)
 * layouts, including date formats that contain subfolders.
 */
export function parseNotePath(
  filePath: string,
  folder: string,
  format: string,
  legacyLocale: string | false = false
): moment.Moment | null {
  const normalizedFile = normalizePath(filePath);
  if (!normalizedFile.endsWith('.md')) return null;

  const normalizedFolder = normalizePath(folder);
  let relative: string;
  if (normalizedFolder) {
    if (!normalizedFile.startsWith(normalizedFolder + '/')) return null;
    relative = normalizedFile.slice(normalizedFolder.length + 1, -3);
  } else {
    relative = normalizedFile.slice(0, -3);
  }

  const direct = parseStrictRoundTrip(relative, format, legacyLocale);
  if (direct) return direct;

  const parts = relative.split('/');
  if (parts.length >= 2 && parts[parts.length - 1] === parts[parts.length - 2]) {
    return parseStrictRoundTrip(parts.slice(0, -1).join('/'), format, legacyLocale);
  }

  return null;
}

/**
 * Moment ignores the locale week-year (gggg) when the week number is ISO (WW), so
 * "2023-W30" in the older weekly format gggg-[W]WW is read as week 30 of the current year.
 * Read such names with the ISO week-year instead. Filenames are still written with the
 * journal's own format.
 */
function readableWeekFormat(format: string): string {
  const tokens = format.replace(/\[[^\]]*\]/g, '');
  if (!tokens.includes('gggg') || !tokens.includes('W') || tokens.includes('w')) return format;
  return format.replace(/\[[^\]]*\]|gggg/g, (part) => (part === 'gggg' ? 'GGGG' : part));
}

function parseStrictRoundTrip(candidate: string, format: string, legacyLocale: string | false): moment.Moment | null {
  const parsed = parseDate(candidate, readableWeekFormat(format));
  if (parsed && normalizePath(parsed.format(format)) === candidate) return parsed;
  if (format === OLD_WEEKLY_FORMAT) {
    return resolveSafeLegacyWeeklyDate(candidate, (window as any).moment.locale());
  }
  return legacyLocale && format === NEW_WEEKLY_FORMAT ? resolveSafeLegacyWeeklyDate(candidate, legacyLocale) : null;
}

/**
 * Navigate to the next/previous period from a given date.
 */
export function navigatePeriod(
  date: moment.Moment,
  periodicity: Periodicity,
  direction: 1 | -1
): moment.Moment {
  const unit = periodicityToMomentUnit(periodicity);
  return date.clone().add(direction, unit);
}

/**
 * Map periodicity to moment.js duration unit.
 */
export function periodicityToMomentUnit(
  periodicity: Periodicity
): moment.unitOfTime.DurationConstructor {
  switch (periodicity) {
    case 'daily': return 'day';
    case 'weekly': return 'week';
    case 'monthly': return 'month';
    case 'quarterly': return 'quarter';
    case 'yearly': return 'year';
  }
}
