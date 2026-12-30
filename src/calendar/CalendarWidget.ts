import { setIcon } from 'obsidian';
import type { moment } from 'obsidian';
import type { Periodicity } from '../periodic/periodicity';
import {
  dateKey,
  getMonthRows,
  getMonthStart,
  getQuarterNumber,
  getQuarterStart,
  getTodayNoon,
  getWeekdayHeaders,
  getYearStart,
  shiftMonth,
  type WeekStart,
} from './calendarUtils';
import { DayCell, bindCalendarClick } from './DayCell';

export interface CalendarRenderState {
  todayKey: string;
  weekStart: WeekStart;
  showWeekNumbers: boolean;
  showQuarterTarget: boolean;
  showYearTarget: boolean;
  showDots: boolean;
  existingDays: Set<string>;
  existingWeeks: Set<string>;
  hasMonthNote: boolean;
  hasQuarterNote: boolean;
  hasYearNote: boolean;
}

export interface CalendarWidgetCallbacks {
  onTargetClick: (date: moment.Moment, periodicity: Periodicity, newLeaf: boolean) => void;
  onMonthChange: (month: moment.Moment) => void;
}

/**
 * Pure DOM calendar widget that renders a month grid.
 * Uses Obsidian's DOM helpers and CSS variables with no framework dependency.
 */
export class CalendarWidget {
  private containerEl: HTMLElement;
  private currentMonth: moment.Moment;
  private callbacks: CalendarWidgetCallbacks;
  private cells: DayCell[] = [];

  constructor(
    containerEl: HTMLElement,
    initialMonth: moment.Moment,
    callbacks: CalendarWidgetCallbacks
  ) {
    this.containerEl = containerEl;
    this.currentMonth = getMonthStart(initialMonth.year(), initialMonth.month());
    this.callbacks = callbacks;
  }

  getDisplayedMonth(): moment.Moment {
    return this.currentMonth.clone();
  }

  setDisplayedMonth(month: moment.Moment): void {
    this.currentMonth = getMonthStart(month.year(), month.month());
  }

  /**
   * Navigate to the previous or next month.
   */
  navigate(direction: 1 | -1): void {
    this.currentMonth = shiftMonth(this.currentMonth, direction);
    this.callbacks.onMonthChange(this.getDisplayedMonth());
  }

  /**
   * Jump to the month containing today.
   */
  goToToday(now: Date = new Date()): void {
    const today = getTodayNoon(now);
    this.currentMonth = getMonthStart(today.year(), today.month());
    this.callbacks.onMonthChange(this.getDisplayedMonth());
  }

  /**
   * Render the full calendar widget for the given state snapshot.
   */
  render(state: CalendarRenderState): void {
    this.clearCells();
    this.containerEl.empty();

    const root = this.containerEl.createDiv('dnng-calendar-widget');
    this.renderHeader(root, state);
    if (state.showQuarterTarget) {
      this.renderPeriodBar(root, state);
    }
    this.renderGrid(root, state);
  }

  destroy(): void {
    this.clearCells();
    this.containerEl.empty();
  }

  private clearCells(): void {
    for (const cell of this.cells) {
      cell.destroy();
    }
    this.cells = [];
  }

  private renderHeader(root: HTMLElement, state: CalendarRenderState): void {
    const header = root.createDiv('dnng-calendar-header');
    const titleGroup = header.createDiv('dnng-calendar-title-group');

    const monthDate = this.getDisplayedMonth();
    const monthName = monthDate.format('MMMM');
    const yearLabel = monthDate.format('YYYY');

    const hasMonthDot = state.showDots && state.hasMonthNote;
    const monthBtn = titleGroup.createEl('button', {
      cls: [
        'dnng-calendar-title-btn',
        'dnng-calendar-month-btn',
        ...(hasMonthDot ? ['dnng-has-note'] : []),
      ].join(' '),
      attr: {
        type: 'button',
        'data-periodicity': 'monthly',
        'aria-label': `Open monthly note for ${monthName} ${yearLabel}`,
      },
    });
    monthBtn.createSpan({ cls: 'dnng-calendar-cell-label', text: monthName });
    if (hasMonthDot) {
      monthBtn.createSpan({
        cls: 'dnng-calendar-dot',
        attr: { 'aria-hidden': 'true' },
      });
    }
    bindCalendarClick(monthBtn, (newLeaf) => {
      this.callbacks.onTargetClick(monthDate, 'monthly', newLeaf);
    });

    if (state.showYearTarget) {
      const yearDate = getYearStart(monthDate);
      const hasYearDot = state.showDots && state.hasYearNote;
      const yearBtn = titleGroup.createEl('button', {
        cls: [
          'dnng-calendar-title-btn',
          'dnng-calendar-year-btn',
          ...(hasYearDot ? ['dnng-has-note'] : []),
        ].join(' '),
        attr: {
          type: 'button',
          'data-periodicity': 'yearly',
          'aria-label': `Open yearly note for ${yearLabel}`,
        },
      });
      yearBtn.createSpan({ cls: 'dnng-calendar-cell-label', text: yearLabel });
      if (hasYearDot) {
        yearBtn.createSpan({
          cls: 'dnng-calendar-dot',
          attr: { 'aria-hidden': 'true' },
        });
      }
      bindCalendarClick(yearBtn, (newLeaf) => {
        this.callbacks.onTargetClick(yearDate, 'yearly', newLeaf);
      });
    } else {
      titleGroup.createSpan({
        cls: 'dnng-calendar-year-label',
        text: yearLabel,
      });
    }

    const nav = header.createDiv('dnng-calendar-nav');

    const prevBtn = nav.createEl('button', {
      cls: 'dnng-calendar-nav-btn dnng-calendar-prev',
      attr: {
        type: 'button',
        'aria-label': 'Previous month',
      },
    });
    this.renderNavIcon(prevBtn, 'chevron-left', '\u2039');
    prevBtn.addEventListener('click', () => this.navigate(-1));

    const todayBtn = nav.createEl('button', {
      cls: 'dnng-calendar-nav-btn dnng-calendar-today-btn',
      text: 'Today',
      attr: {
        type: 'button',
        'aria-label': 'Go to today',
      },
    });
    todayBtn.addEventListener('click', () => this.goToToday());

    const nextBtn = nav.createEl('button', {
      cls: 'dnng-calendar-nav-btn dnng-calendar-next',
      attr: {
        type: 'button',
        'aria-label': 'Next month',
      },
    });
    this.renderNavIcon(nextBtn, 'chevron-right', '\u203A');
    nextBtn.addEventListener('click', () => this.navigate(1));
  }

  private renderPeriodBar(root: HTMLElement, state: CalendarRenderState): void {
    const bar = root.createDiv('dnng-calendar-periods');
    const monthDate = this.getDisplayedMonth();
    const quarterNum = getQuarterNumber(monthDate);
    const quarterDate = getQuarterStart(monthDate);
    const yearLabel = monthDate.format('YYYY');
    const hasQuarterDot = state.showDots && state.hasQuarterNote;

    const quarterBtn = bar.createEl('button', {
      cls: [
        'dnng-calendar-period-btn',
        'dnng-calendar-quarter-btn',
        ...(hasQuarterDot ? ['dnng-has-note'] : []),
      ].join(' '),
      attr: {
        type: 'button',
        'data-periodicity': 'quarterly',
        'aria-label': `Open quarterly note for Q${quarterNum} ${yearLabel}`,
      },
    });
    quarterBtn.createSpan({
      cls: 'dnng-calendar-cell-label',
      text: `Q${quarterNum}`,
    });
    if (hasQuarterDot) {
      quarterBtn.createSpan({
        cls: 'dnng-calendar-dot',
        attr: { 'aria-hidden': 'true' },
      });
    }
    bindCalendarClick(quarterBtn, (newLeaf) => {
      this.callbacks.onTargetClick(quarterDate, 'quarterly', newLeaf);
    });
  }

  private renderGrid(root: HTMLElement, state: CalendarRenderState): void {
    const gridClasses = ['dnng-calendar-grid'];
    if (state.showWeekNumbers) {
      gridClasses.push('dnng-has-week-numbers');
    }
    const grid = root.createDiv(gridClasses.join(' '));

    if (state.showWeekNumbers) {
      grid.createDiv({
        cls: 'dnng-calendar-weekday dnng-calendar-week-header',
        text: 'W',
        attr: { 'aria-hidden': 'true' },
      });
    }

    for (const weekday of getWeekdayHeaders(state.weekStart)) {
      grid.createDiv({
        cls: 'dnng-calendar-weekday',
        text: weekday.shortLabel,
        attr: { title: weekday.fullLabel },
      });
    }

    const displayedMonthIndex = this.currentMonth.month();
    const rows = getMonthRows(this.currentMonth, state.weekStart);

    for (const row of rows) {
      if (state.showWeekNumbers) {
        const hasWeekDot = state.showDots && state.existingWeeks.has(row.weekKey);
        const weekBtn = grid.createEl('button', {
          cls: [
            'dnng-calendar-week-num',
            ...(hasWeekDot ? ['dnng-has-note'] : []),
          ].join(' '),
          attr: {
            type: 'button',
            'data-periodicity': 'weekly',
            'data-week-key': row.weekKey,
            'aria-label': `Open weekly note for week ${row.isoWeek}, ${row.isoWeekYear}`,
          },
        });
        weekBtn.createSpan({
          cls: 'dnng-calendar-cell-label',
          text: String(row.isoWeek),
        });
        if (hasWeekDot) {
          weekBtn.createSpan({
            cls: 'dnng-calendar-dot',
            attr: { 'aria-hidden': 'true' },
          });
        }
        bindCalendarClick(weekBtn, (newLeaf) => {
          this.callbacks.onTargetClick(row.thursday, 'weekly', newLeaf);
        });
      }

      for (const day of row.days) {
        const key = dateKey(day);
        const cell = new DayCell(grid, {
          date: day,
          isCurrentMonth: day.month() === displayedMonthIndex,
          isToday: key === state.todayKey,
          hasNote: state.showDots && state.existingDays.has(key),
          onActivate: (targetDate, newLeaf) => {
            this.callbacks.onTargetClick(targetDate, 'daily', newLeaf);
          },
        });
        this.cells.push(cell);
      }
    }
  }

  private renderNavIcon(btn: HTMLElement, iconName: string, fallback: string): void {
    if (typeof setIcon === 'function') {
      setIcon(btn, iconName);
      if (btn.childNodes.length === 0) {
        btn.setText(fallback);
      }
    } else {
      btn.setText(fallback);
    }
  }
}
