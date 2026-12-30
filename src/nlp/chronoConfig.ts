import * as chrono from 'chrono-node';

type TimeUnit =
  | 'year'
  | 'quarter'
  | 'month'
  | 'week'
  | 'day'
  | 'hour'
  | 'minute'
  | 'second'
  | 'millisecond';

type DurationMap = Partial<Record<TimeUnit, number>>;

const INTEGER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};

const TIME_UNITS: Record<string, TimeUnit> = {
  s: 'second',
  sec: 'second',
  second: 'second',
  seconds: 'second',
  m: 'minute',
  min: 'minute',
  mins: 'minute',
  minute: 'minute',
  minutes: 'minute',
  h: 'hour',
  hr: 'hour',
  hrs: 'hour',
  hour: 'hour',
  hours: 'hour',
  d: 'day',
  day: 'day',
  days: 'day',
  w: 'week',
  week: 'week',
  weeks: 'week',
  mo: 'month',
  mon: 'month',
  mos: 'month',
  month: 'month',
  months: 'month',
  qtr: 'quarter',
  quarter: 'quarter',
  quarters: 'quarter',
  y: 'year',
  yr: 'year',
  year: 'year',
  years: 'year',
};

const UNIT_PATTERN = Object.keys(TIME_UNITS)
  .sort((a, b) => b.length - a.length)
  .join('|');

const INTEGER_WORD_PATTERN = Object.keys(INTEGER_WORDS)
  .sort((a, b) => b.length - a.length)
  .join('|');

const NUMBER_PATTERN = `(?:${INTEGER_WORD_PATTERN}|[0-9]+\\.[0-9]+|[0-9]+|half(?:\\s{0,2}an?)?|a?\\s{0,2}couple\\s{0,2}(?:of)?|an?\\b(?:\\s{0,2}few)?|few|several|the)`;

const SINGLE_UNIT_REGEX = new RegExp(`^(${NUMBER_PATTERN})\\s{0,3}(${UNIT_PATTERN})(?=\\W|$)`, 'i');
const LEADING_APPROX_REGEX = /^(?:about|around)\s{0,3}/i;
const CONNECTOR_REGEX = /^\s{0,5},?(?:\s*and)?\s{0,5}(?:(?:about|around)\s{0,3})?/i;

const RELATIVE_SINGLE_UNIT_REGEX = new RegExp(
  `^(last|past|next|after\\s*this)\\s*(${UNIT_PATTERN})$`,
  'i'
);
const AGO_PHRASE_REGEX = /^(.+?)\s{0,5}(?:ago|before|earlier)$/i;
const LATER_PHRASE_REGEX = /^(.+?)\s{0,5}(?:later|after|from\s+now|henceforth|forward|out)$/i;
const WITHIN_PHRASE_REGEX =
  /^(?:within|in|for)\s*(?:(?:about|around|roughly|approximately|just)\s*(?:~\s*)?)?(.+)$/i;
const CASUAL_RELATIVE_REGEX = /^(this|last|past|next|after|\+|-)\s*(.+)$/i;

function parseNumber(raw: string): number {
  const normalized = raw.toLowerCase().trim();
  if (INTEGER_WORDS[normalized] !== undefined) {
    return INTEGER_WORDS[normalized];
  }
  if (normalized === 'a' || normalized === 'an' || normalized === 'the') {
    return 1;
  }
  if (normalized.includes('few')) {
    return 3;
  }
  if (normalized.includes('half')) {
    return 0.5;
  }
  if (normalized.includes('couple')) {
    return 2;
  }
  if (normalized.includes('several')) {
    return 7;
  }
  return parseFloat(normalized);
}

function parseDurationUnits(raw: string): DurationMap | null {
  let remaining = raw.trim().replace(LEADING_APPROX_REGEX, '');
  const duration: DurationMap = {};
  let matchedAny = false;

  while (remaining.length > 0) {
    const match = SINGLE_UNIT_REGEX.exec(remaining);
    if (!match || /^[a-zA-Z]+$/.test(match[0])) {
      return null;
    }

    const num = parseNumber(match[1]);
    const unit = TIME_UNITS[match[2].toLowerCase()];
    if (!Number.isFinite(num) || !unit) {
      return null;
    }

    duration[unit] = num;
    matchedAny = true;

    remaining = remaining.slice(match[0].length);
    if (remaining.length === 0) {
      break;
    }

    const connector = CONNECTOR_REGEX.exec(remaining);
    if (!connector || connector[0].length === 0) {
      return null;
    }
    remaining = remaining.slice(connector[0].length);
  }

  return matchedAny ? duration : null;
}

function negateDuration(duration: DurationMap): DurationMap {
  const negated: DurationMap = {};
  for (const key of Object.keys(duration) as TimeUnit[]) {
    const value = duration[key];
    if (value !== undefined) {
      negated[key] = -value;
    }
  }
  return negated;
}

function parseRelativePhrase(text: string): DurationMap | null {
  const trimmed = text.trim();

  const singleMatch = RELATIVE_SINGLE_UNIT_REGEX.exec(trimmed);
  if (singleMatch) {
    const modifier = singleMatch[1].toLowerCase();
    const unit = TIME_UNITS[singleMatch[2].toLowerCase()];
    const sign = modifier === 'last' || modifier === 'past' ? -1 : 1;
    return { [unit]: sign };
  }

  const agoMatch = AGO_PHRASE_REGEX.exec(trimmed);
  if (agoMatch) {
    const duration = parseDurationUnits(agoMatch[1]);
    return duration ? negateDuration(duration) : null;
  }

  const laterMatch = LATER_PHRASE_REGEX.exec(trimmed);
  if (laterMatch) {
    return parseDurationUnits(laterMatch[1]);
  }

  const withinMatch = WITHIN_PHRASE_REGEX.exec(trimmed);
  if (withinMatch) {
    return parseDurationUnits(withinMatch[1]);
  }

  const casualMatch = CASUAL_RELATIVE_REGEX.exec(trimmed);
  if (casualMatch) {
    const prefix = casualMatch[1].toLowerCase();
    const duration = parseDurationUnits(casualMatch[2]);
    if (!duration) {
      return null;
    }
    return prefix === 'last' || prefix === 'past' || prefix === '-'
      ? negateDuration(duration)
      : duration;
  }

  return null;
}

/**
 * Whether to recalculate this duration on the calendar. Fractions such as "half a month" and
 * plain times such as "in 2 hours" keep chrono's own result. Whole days and weeks are included
 * because chrono can land one day off near midnight when the clocks change in between.
 */
function shouldClampDuration(duration: DurationMap): boolean {
  const calendarUnits: TimeUnit[] = ['year', 'quarter', 'month'];
  const dayUnits: TimeUnit[] = ['week', 'day'];
  const timeUnits: TimeUnit[] = ['hour', 'minute', 'second', 'millisecond'];
  const has = (unit: TimeUnit) => duration[unit] !== undefined;
  const whole = (unit: TimeUnit) => !has(unit) || Number.isInteger(duration[unit]);

  if (calendarUnits.some(has)) return calendarUnits.every(whole);
  return dayUnits.some(has) && dayUnits.every(whole) && !timeUnits.some(has);
}

function daysInMonth(year: number, month1Based: number): number {
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const lengths = [0, 31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return lengths[month1Based];
}

function addClampedDuration(ref: Date, duration: DurationMap): Date {
  const totalMonths =
    (duration.year ?? 0) * 12 +
    (duration.quarter ?? 0) * 3 +
    (duration.month ?? 0);

  const zeroBasedMonth = ref.getMonth() + totalMonths;
  const targetYear = ref.getFullYear() + Math.floor(zeroBasedMonth / 12);
  const targetMonth = ((zeroBasedMonth % 12) + 12) % 12 + 1;
  const targetDay = Math.min(ref.getDate(), daysInMonth(targetYear, targetMonth));

  const date = new Date(
    targetYear,
    targetMonth - 1,
    targetDay,
    ref.getHours(),
    ref.getMinutes(),
    ref.getSeconds(),
    ref.getMilliseconds()
  );
  date.setFullYear(targetYear, targetMonth - 1, targetDay);

  const week = duration.week ?? 0;
  let day = duration.day ?? 0;
  let hour = duration.hour ?? 0;
  let minute = duration.minute ?? 0;
  let second = duration.second ?? 0;
  let millisecond = duration.millisecond ?? 0;

  if ('week' in duration) {
    const floor = Math.floor(week);
    date.setDate(date.getDate() + floor * 7);
    const frac = week - floor;
    if (frac > 0) {
      day += Math.round(frac * 7);
    }
  }

  if ('day' in duration || day !== 0) {
    const floor = Math.floor(day);
    date.setDate(date.getDate() + floor);
    const frac = day - floor;
    if (frac > 0) {
      hour += Math.round(frac * 24);
    }
  }

  if ('hour' in duration || hour !== 0) {
    const floor = Math.floor(hour);
    date.setHours(date.getHours() + floor);
    const frac = hour - floor;
    if (frac > 0) {
      minute += Math.round(frac * 60);
    }
  }

  if ('minute' in duration || minute !== 0) {
    const floor = Math.floor(minute);
    date.setMinutes(date.getMinutes() + floor);
    const frac = minute - floor;
    if (frac > 0) {
      second += Math.round(frac * 60);
    }
  }

  if ('second' in duration || second !== 0) {
    const floor = Math.floor(second);
    date.setSeconds(date.getSeconds() + floor);
    const frac = second - floor;
    if (frac > 0) {
      millisecond += Math.round(frac * 1000);
    }
  }

  if ('millisecond' in duration || millisecond !== 0) {
    const floor = Math.floor(millisecond);
    date.setMilliseconds(date.getMilliseconds() + floor);
  }

  return date;
}

function createClampedRelativeComponents(
  reference: chrono.ReferenceWithTimezone,
  duration: DurationMap
): chrono.ParsingComponents {
  const date = addClampedDuration(reference.getDateWithAdjustedTimezone(), duration);
  const components = new chrono.ParsingComponents(reference);
  components.addTag('result/relativeDate');

  const hasTimeUnit =
    'hour' in duration ||
    'minute' in duration ||
    'second' in duration ||
    'millisecond' in duration;

  if (hasTimeUnit) {
    components.addTag('result/relativeDateAndTime');
    components.assign('hour', date.getHours());
    components.assign('minute', date.getMinutes());
    components.assign('second', date.getSeconds());
    components.assign('millisecond', date.getMilliseconds());
    components.assign('meridiem', date.getHours() < 12 ? chrono.Meridiem.AM : chrono.Meridiem.PM);
    components.assign('day', date.getDate());
    components.assign('month', date.getMonth() + 1);
    components.assign('year', date.getFullYear());
    if (reference.timezoneOffset != null) {
      components.assign('timezoneOffset', reference.timezoneOffset);
    }
  } else {
    components.imply('hour', date.getHours());
    components.imply('minute', date.getMinutes());
    components.imply('second', date.getSeconds());
    components.imply('millisecond', date.getMilliseconds());
    components.imply('meridiem', date.getHours() < 12 ? chrono.Meridiem.AM : chrono.Meridiem.PM);
    if (reference.timezoneOffset != null) {
      components.imply('timezoneOffset', reference.timezoneOffset);
    }

    if ('day' in duration) {
      components.assign('day', date.getDate());
      components.assign('month', date.getMonth() + 1);
      components.assign('year', date.getFullYear());
      components.assign('weekday', date.getDay());
    } else if ('week' in duration) {
      components.assign('day', date.getDate());
      components.assign('month', date.getMonth() + 1);
      components.assign('year', date.getFullYear());
      components.imply('weekday', date.getDay());
    } else {
      components.imply('day', date.getDate());
      if ('month' in duration || 'quarter' in duration) {
        components.assign('month', date.getMonth() + 1);
        components.assign('year', date.getFullYear());
      } else {
        components.imply('month', date.getMonth() + 1);
        if ('year' in duration) {
          components.assign('year', date.getFullYear());
        } else {
          components.imply('year', date.getFullYear());
        }
      }
    }
  }

  return components;
}

/**
 * Refiner that clamps relative month, quarter, and year offsets to the last valid
 * day of the target month instead of letting JavaScript Date.setMonth/setFullYear overflow.
 */
class RelativeCalendarClampRefiner implements chrono.Refiner {
  refine(context: chrono.ParsingContext, results: chrono.ParsingResult[]): chrono.ParsingResult[] {
    for (const result of results) {
      if (!result.start.tags().has('result/relativeDate')) {
        continue;
      }
      const duration = parseRelativePhrase(result.text);
      if (!duration || !shouldClampDuration(duration)) {
        continue;
      }
      result.start = createClampedRelativeComponents(result.reference, duration);
    }

    const merged: chrono.ParsingResult[] = [];
    let i = 0;
    while (i < results.length) {
      const current = results[i];
      const next = results[i + 1];

      if (next) {
        const textBetween = context.text.slice(current.index + current.text.length, next.index);
        if (/^\s*$/.test(textBetween)) {
          if (next.start.tags().has('result/relativeDate') && /^[+-]/.test(next.text)) {
            const duration = parseRelativePhrase(next.text);
            if (duration && shouldClampDuration(duration)) {
              const components = createClampedRelativeComponents(
                chrono.ReferenceWithTimezone.fromDate(current.start.date()),
                duration
              );
              merged.push(
                new chrono.ParsingResult(
                  current.reference,
                  current.index,
                  `${current.text}${textBetween}${next.text}`,
                  components
                )
              );
              i += 2;
              continue;
            }
          }

          const followMatch = current.text.match(/^(.+?)\s+(before|from|after|since)$/i);
          if (
            followMatch &&
            current.start.tags().has('result/relativeDate') &&
            next.start.get('day') &&
            next.start.get('month') &&
            next.start.get('year')
          ) {
            const rawDuration = parseDurationUnits(followMatch[1]);
            if (rawDuration) {
              const direction = followMatch[2].toLowerCase();
              const duration =
                direction === 'before' || direction === 'from'
                  ? negateDuration(rawDuration)
                  : rawDuration;
              if (shouldClampDuration(duration)) {
                const components = createClampedRelativeComponents(
                  chrono.ReferenceWithTimezone.fromDate(next.start.date()),
                  duration
                );
                merged.push(
                  new chrono.ParsingResult(
                    next.reference,
                    current.index,
                    `${current.text}${textBetween}${next.text}`,
                    components
                  )
                );
                i += 2;
                continue;
              }
            }
          }
        }
      }

      merged.push(current);
      i += 1;
    }

    return merged;
  }
}

/**
 * Build the plugin's chrono-node parser with month-end clamping enabled.
 * Placed right after the initial overlap-removal refiner so standalone and
 * date-attached relative expressions are clamped before date/time merging.
 */
export function createChronoParser(): chrono.Chrono {
  const parser = chrono.casual.clone();
  parser.refiners.splice(1, 0, new RelativeCalendarClampRefiner());
  return parser;
}
