import { DEFAULT_SETTINGS } from '../../src/constants';
import { DateSuggest } from '../../src/nlp/DateSuggest';

function suggestionsFor(query: string) {
  const suggest = new DateSuggest({} as any, structuredClone(DEFAULT_SETTINGS));
  return suggest.getSuggestions({ query } as any);
}

function triggerFor(line: string) {
  const suggest = new DateSuggest({} as any, structuredClone(DEFAULT_SETTINGS));
  return suggest.onTrigger({ line: 0, ch: line.length }, { getLine: () => line } as any, null);
}

describe('DateSuggest never offers to replace text that is not a date', () => {
  test.each([
    'bob went home tomorrow',
    'tomorrow I will call',
    'alice and bob, next friday',
  ])('no suggestion for "%s"', (query) => {
    expect(suggestionsFor(query)).toEqual([]);
  });

  test.each(['tomorrow', 'today ', 'in 3 days', 'the 5th of may', 'next friday at 3pm'])(
    'still suggests a date for "%s"',
    (query) => {
      expect(suggestionsFor(query)).toHaveLength(1);
    }
  );
});

describe('DateSuggest trigger position', () => {
  test.each(['**@today', '| @today', '|@today', '明日@today', '—@today'])('triggers in "%s"', (line) => {
    expect(triggerFor(line)?.query).toBe('today');
  });

  test.each(['alice@example', 'a.b-c+d@example', 'user_1@example'])('ignores the email "%s"', (line) => {
    expect(triggerFor(line)).toBeNull();
  });
});
