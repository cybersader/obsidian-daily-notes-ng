import type { moment } from 'obsidian';
import { dateKey } from './calendarUtils';

export interface DayCellOptions {
  date: moment.Moment;
  isCurrentMonth: boolean;
  isToday: boolean;
  hasNote: boolean;
  onActivate: (date: moment.Moment, newLeaf: boolean) => void;
}

/**
 * Attach left-click, Ctrl/Cmd-click, and middle-click handlers to a calendar button.
 */
export function bindCalendarClick(
  el: HTMLButtonElement,
  onActivate: (newLeaf: boolean) => void
): void {
  el.addEventListener('click', (evt: MouseEvent) => {
    const newLeaf = evt.ctrlKey || evt.metaKey;
    onActivate(newLeaf);
  });
  el.addEventListener('mousedown', (evt: MouseEvent) => {
    if (evt.button === 1) {
      evt.preventDefault();
    }
  });
  el.addEventListener('auxclick', (evt: MouseEvent) => {
    if (evt.button === 1) {
      evt.preventDefault();
      onActivate(true);
    }
  });
}

/**
 * Renders a single day button cell in the calendar grid.
 */
export class DayCell {
  readonly el: HTMLButtonElement;

  constructor(parent: HTMLElement, options: DayCellOptions) {
    const { date, isCurrentMonth, isToday, hasNote, onActivate } = options;
    const classes = ['dnng-calendar-day'];
    if (!isCurrentMonth) classes.push('dnng-other-month');
    if (isToday) classes.push('dnng-today');
    if (hasNote) classes.push('dnng-has-note');

    const attr: Record<string, string> = {
      type: 'button',
      'data-date': dateKey(date),
      'aria-label': `Open daily note for ${date.format('MMMM D, YYYY')}`,
    };
    if (isToday) {
      attr['aria-current'] = 'date';
    }

    this.el = parent.createEl('button', {
      cls: classes.join(' '),
      attr,
    });

    this.el.createSpan({
      cls: 'dnng-calendar-cell-label',
      text: date.format('D'),
    });

    if (hasNote) {
      this.el.createSpan({
        cls: 'dnng-calendar-dot',
        attr: { 'aria-hidden': 'true' },
      });
    }

    bindCalendarClick(this.el, (newLeaf) => onActivate(date, newLeaf));
  }

  destroy(): void {
    this.el.remove();
  }
}
