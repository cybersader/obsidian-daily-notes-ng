import { DateParser } from '../../src/nlp/DateParser';
import { DateSuggest } from '../../src/nlp/DateSuggest';
import { DEFAULT_SETTINGS } from '../../src/constants';
import { describe, test, expect, afterEach, setSystemTime } from 'bun:test';
import type { DailyNotesNGSettings } from '../../src/settings/types';

function ymd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function makeEditor(lines: string[]) {
  const content = [...lines];
  return {
    lines: content,
    getLine: (line: number) => content[line] ?? '',
    replaceRange: (
      replacement: string,
      from: { line: number; ch: number },
      to: { line: number; ch: number }
    ) => {
      const line = content[from.line] ?? '';
      content[from.line] = line.slice(0, from.ch) + replacement + line.slice(to.ch);
    },
  } as any;
}

describe('DateParser', () => {
  const parser = new DateParser();

  test('parses "tomorrow" on Dec 31 to Jan 1 of the next year', () => {
    const ref = new Date(2025, 11, 31, 12, 0, 0);
    const result = parser.parse('tomorrow', ref);

    expect(result).not.toBeNull();
    expect(ymd(result!.date)).toBe('2026-01-01');
    expect(result!.text).toBe('tomorrow');
    expect(result!.index).toBe(0);
  });

  test('parses "next friday" relative to fixed reference dates', () => {
    // Monday 2026-03-23 -> next week's Friday is 2026-04-03
    const monday = new Date(2026, 2, 23, 12, 0, 0);
    const fromMonday = parser.parse('next friday', monday);
    expect(fromMonday).not.toBeNull();
    expect(ymd(fromMonday!.date)).toBe('2026-04-03');

    // Friday 2026-03-27 -> next Friday is 2026-04-03 (7 days later)
    const friday = new Date(2026, 2, 27, 12, 0, 0);
    const fromFriday = parser.parse('next friday', friday);
    expect(fromFriday).not.toBeNull();
    expect(ymd(fromFriday!.date)).toBe('2026-04-03');
  });

  test('parses "in 3 days" across year and leap-day boundaries', () => {
    const dec30 = new Date(2025, 11, 30, 12, 0, 0);
    expect(ymd(parser.parse('in 3 days', dec30)!.date)).toBe('2026-01-02');

    const feb27Leap = new Date(2024, 1, 27, 12, 0, 0);
    expect(ymd(parser.parse('in 3 days', feb27Leap)!.date)).toBe('2024-03-01');
  });

  test('parses "last month" on the 31st when the previous month also has 31 days', () => {
    // Jan 31 -> Dec 31 of the previous year; Aug 31 -> Jul 31
    // (Note: March 31 and May 31 overflow in upstream chrono-node — reported separately)
    const jan31 = new Date(2026, 0, 31, 12, 0, 0);
    expect(ymd(parser.parse('last month', jan31)!.date)).toBe('2025-12-31');

    const aug31 = new Date(2026, 7, 31, 12, 0, 0);
    expect(ymd(parser.parse('last month', aug31)!.date)).toBe('2026-07-31');
  });

  test('returns null when text contains no date', () => {
    const ref = new Date(2026, 2, 24, 12, 0, 0);
    expect(parser.parse('just a regular sentence', ref)).toBeNull();
    expect(parser.parse('', ref)).toBeNull();
    expect(parser.parseAll('nothing date-like here', ref)).toEqual([]);
  });

  test('parseAll extracts multiple separate date expressions with their indices', () => {
    const ref = new Date(2026, 2, 24, 12, 0, 0);
    const results = parser.parseAll('Draft yesterday; review tomorrow', ref);
    expect(results).toHaveLength(2);
    expect(ymd(results[0].date)).toBe('2026-03-23');
    expect(results[0].index).toBe(6);
    expect(ymd(results[1].date)).toBe('2026-03-25');
    expect(results[1].index).toBe(24);
  });
});

describe('DateSuggest', () => {
  function makeSettings(nlpOverrides?: Partial<DailyNotesNGSettings['nlp']>): DailyNotesNGSettings {
    return {
      ...DEFAULT_SETTINGS,
      nlp: { ...DEFAULT_SETTINGS.nlp, ...nlpOverrides },
    };
  }

  afterEach(() => {
    setSystemTime();
  });

  test('does not trigger inside an email address', () => {
    const suggest = new DateSuggest({} as any, makeSettings());

    const editor1 = makeEditor(['alice@example.com']);
    expect(suggest.onTrigger({ line: 0, ch: 17 }, editor1, null)).toBeNull();

    const editor2 = makeEditor(['contact alice@friday.com']);
    expect(suggest.onTrigger({ line: 0, ch: 24 }, editor2, null)).toBeNull();

    const editor3 = makeEditor(['email alice@example.com by tomorrow']);
    expect(suggest.onTrigger({ line: 0, ch: 35 }, editor3, null)).toBeNull();

    const editor4 = makeEditor(['alice.smith+tag@friday.com']);
    expect(suggest.onTrigger({ line: 0, ch: 26 }, editor4, null)).toBeNull();
  });

  test('triggers after spaces or opening punctuation with preceding text', () => {
    const suggest = new DateSuggest({} as any, makeSettings());

    const editor1 = makeEditor(['Deadline is @tomorrow']);
    expect(suggest.onTrigger({ line: 0, ch: 21 }, editor1, null)).toEqual({
      start: { line: 0, ch: 12 },
      end: { line: 0, ch: 21 },
      query: 'tomorrow',
    });

    const editor2 = makeEditor(['(@tomorrow']);
    expect(suggest.onTrigger({ line: 0, ch: 10 }, editor2, null)).toEqual({
      start: { line: 0, ch: 1 },
      end: { line: 0, ch: 10 },
      query: 'tomorrow',
    });
  });

  test('does not trigger when cursor is at column 0 even with a multi-char trigger', () => {
    const suggest = new DateSuggest({} as any, makeSettings({ triggerChar: '@@' }));
    const editor = makeEditor(['@@tomorrow']);
    expect(suggest.onTrigger({ line: 0, ch: 0 }, editor, null)).toBeNull();
  });

  test('triggers after an email address when a later standalone @ trigger appears on the same line', () => {
    setSystemTime(new Date(2026, 2, 24, 12, 0, 0));
    const suggest = new DateSuggest({} as any, makeSettings({ insertAsLink: true }));
    const line = 'Email alice@example.com on @tomorrow';
    const editor = makeEditor([line]);

    const info = suggest.onTrigger({ line: 0, ch: line.length }, editor, null);
    expect(info).toEqual({
      start: { line: 0, ch: 27 },
      end: { line: 0, ch: line.length },
      query: 'tomorrow',
    });

    const suggestions = suggest.getSuggestions({ ...info!, editor } as any);
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0].formatted).toBe('2026-03-25');

    suggest.context = { ...info!, editor } as any;
    suggest.selectSuggestion(suggestions[0], {} as any);
    expect(editor.getLine(0)).toBe('Email alice@example.com on [[2026-03-25]]');
  });

  test('handles several triggers on one line without clobbering earlier triggers', () => {
    setSystemTime(new Date(2026, 2, 24, 12, 0, 0));
    const suggest = new DateSuggest({} as any, makeSettings({ insertAsLink: false }));
    const line = 'Meet @today and @tomorrow';
    const editor = makeEditor([line]);

    // Cursor at end of line targets only the second trigger (@tomorrow)
    const secondInfo = suggest.onTrigger({ line: 0, ch: line.length }, editor, null);
    expect(secondInfo).toEqual({
      start: { line: 0, ch: 16 },
      end: { line: 0, ch: line.length },
      query: 'tomorrow',
    });

    const secondSuggestions = suggest.getSuggestions({ ...secondInfo!, editor } as any);
    suggest.context = { ...secondInfo!, editor } as any;
    suggest.selectSuggestion(secondSuggestions[0], {} as any);
    expect(editor.getLine(0)).toBe('Meet @today and 2026-03-25');

    // Cursor right after the first trigger (@today) targets only the first trigger
    const firstInfo = suggest.onTrigger({ line: 0, ch: 11 }, editor, null);
    expect(firstInfo).toEqual({
      start: { line: 0, ch: 5 },
      end: { line: 0, ch: 11 },
      query: 'today',
    });

    const firstSuggestions = suggest.getSuggestions({ ...firstInfo!, editor } as any);
    suggest.context = { ...firstInfo!, editor } as any;
    suggest.selectSuggestion(firstSuggestions[0], {} as any);
    expect(editor.getLine(0)).toBe('Meet 2026-03-24 and 2026-03-25');
  });

  test('requires at least 2 characters after the trigger', () => {
    const suggest = new DateSuggest({} as any, makeSettings());
    const editor = makeEditor(['@t']);
    expect(suggest.onTrigger({ line: 0, ch: 2 }, editor, null)).toBeNull();
  });
});
