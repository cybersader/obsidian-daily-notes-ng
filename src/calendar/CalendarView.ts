import { EventRef, ItemView, TAbstractFile, TFile, WorkspaceLeaf } from 'obsidian';
import type { moment } from 'obsidian';
import type DailyNotesNGPlugin from '../main';
import type { Periodicity } from '../periodic/periodicity';
import type { JournalDefinition } from '../settings/types';
import { JournalPickerModal, showNoJournalsNotice } from '../navigation/NavigationCommands';
import {
  dateKey,
  getMonthRows,
  getMonthStart,
  getQuarterStart,
  getTodayNoon,
  getYearStart,
  msUntilNextMidnight,
} from './calendarUtils';
import { CalendarWidget, type CalendarRenderState } from './CalendarWidget';
import { ConfirmCreateModal } from './ConfirmCreateModal';

export const CALENDAR_VIEW_TYPE = 'daily-notes-ng-calendar';

export interface CalendarViewOptions {
  /** Debounce delay (ms) for batching vault and settings refreshes. */
  refreshDelayMs?: number;
}

/**
 * Sidebar calendar view showing a month grid with dot indicators
 * for periodic notes, confirmation before creation, and batched live updates.
 */
export class CalendarView extends ItemView {
  private plugin: DailyNotesNGPlugin;
  private widget: CalendarWidget | null = null;
  private vaultEventRefs: EventRef[] = [];
  private unsubscribeSettings: (() => void) | null = null;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;
  private midnightTimer: ReturnType<typeof setTimeout> | null = null;
  private visibilityHandler: (() => void) | null = null;
  private lastTodayKey = '';
  private isClosed = false;
  private refreshDelayMs: number;

  constructor(
    leaf: WorkspaceLeaf,
    plugin: DailyNotesNGPlugin,
    options: CalendarViewOptions = {}
  ) {
    super(leaf);
    this.plugin = plugin;
    this.refreshDelayMs = options.refreshDelayMs ?? 120;
  }

  getViewType(): string {
    return CALENDAR_VIEW_TYPE;
  }

  getDisplayText(): string {
    return 'Calendar';
  }

  getIcon(): string {
    return 'calendar';
  }

  async onOpen(): Promise<void> {
    this.isClosed = false;
    const container = this.containerEl.children[1] as HTMLElement;
    container.empty();
    container.addClass('dnng-calendar-container');

    const initialToday = getTodayNoon();
    this.lastTodayKey = dateKey(initialToday);

    this.widget = new CalendarWidget(container, initialToday, {
      onTargetClick: (date, periodicity, newLeaf) => {
        void this.handleTargetClick(date, periodicity, newLeaf);
      },
      onMonthChange: () => {
        this.renderCalendar();
      },
    });

    this.renderCalendar();
    this.registerListeners();
    this.scheduleMidnightCheck();
  }

  async onClose(): Promise<void> {
    this.isClosed = true;

    if (this.refreshTimer !== null) {
      clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }

    if (this.midnightTimer !== null) {
      clearTimeout(this.midnightTimer);
      this.midnightTimer = null;
    }

    for (const ref of this.vaultEventRefs) {
      this.app.vault.offref(ref);
    }
    this.vaultEventRefs = [];

    if (this.unsubscribeSettings) {
      this.unsubscribeSettings();
      this.unsubscribeSettings = null;
    }

    if (this.visibilityHandler && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = null;
    }

    if (this.widget) {
      this.widget.destroy();
      this.widget = null;
    }
  }

  /**
   * Schedule a batched re-render. Rapid bursts of vault or settings events
   * collapse into a single render pass.
   */
  scheduleRefresh(): void {
    if (this.isClosed) return;
    if (this.refreshTimer !== null) {
      clearTimeout(this.refreshTimer);
    }
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = null;
      if (!this.isClosed) {
        this.renderCalendar();
      }
    }, this.refreshDelayMs);
  }

  /**
   * Re-read current settings, journals, and note existence, then re-render.
   */
  renderCalendar(): void {
    if (this.isClosed || !this.widget) return;

    const calendarSettings = this.plugin.settings.calendar;
    const resolver = this.plugin.journalResolver;
    const periodicManager = this.plugin.periodicManager;

    const dailyJournals = resolver.getJournalsForPeriodicity('daily');
    const weeklyJournals = resolver.getJournalsForPeriodicity('weekly');
    const monthlyJournals = resolver.getJournalsForPeriodicity('monthly');
    const quarterlyJournals = resolver.getJournalsForPeriodicity('quarterly');
    const yearlyJournals = resolver.getJournalsForPeriodicity('yearly');

    const today = getTodayNoon();
    const todayKey = dateKey(today);
    this.lastTodayKey = todayKey;

    const displayedMonth = this.widget.getDisplayedMonth();
    const weekStart = calendarSettings.weekStart;
    const showWeekNumbers = calendarSettings.showWeekNumbers || weeklyJournals.length > 0;
    const showQuarterTarget = quarterlyJournals.length > 0;
    const showYearTarget = yearlyJournals.length > 0;
    const showDots = calendarSettings.dotIndicators;

    const existingDays = new Set<string>();
    const existingWeeks = new Set<string>();
    let hasMonthNote = false;
    let hasQuarterNote = false;
    let hasYearNote = false;

    if (showDots) {
      const rows = getMonthRows(displayedMonth, weekStart);

      if (dailyJournals.length > 0) {
        for (const row of rows) {
          for (const day of row.days) {
            if (dailyJournals.some((j) => periodicManager.getExistingNote(day, j) !== null)) {
              existingDays.add(dateKey(day));
            }
          }
        }
      }

      if (showWeekNumbers && weeklyJournals.length > 0) {
        for (const row of rows) {
          if (weeklyJournals.some((j) => periodicManager.getExistingNote(row.thursday, j) !== null)) {
            existingWeeks.add(row.weekKey);
          }
        }
      }

      if (monthlyJournals.length > 0) {
        hasMonthNote = monthlyJournals.some(
          (j) => periodicManager.getExistingNote(displayedMonth, j) !== null
        );
      }

      if (showQuarterTarget) {
        const quarterDate = getQuarterStart(displayedMonth);
        hasQuarterNote = quarterlyJournals.some(
          (j) => periodicManager.getExistingNote(quarterDate, j) !== null
        );
      }

      if (showYearTarget) {
        const yearDate = getYearStart(displayedMonth);
        hasYearNote = yearlyJournals.some(
          (j) => periodicManager.getExistingNote(yearDate, j) !== null
        );
      }
    }

    const state: CalendarRenderState = {
      todayKey,
      weekStart,
      showWeekNumbers,
      showQuarterTarget,
      showYearTarget,
      showDots,
      existingDays,
      existingWeeks,
      hasMonthNote,
      hasQuarterNote,
      hasYearNote,
    };

    this.widget.render(state);
  }

  private registerListeners(): void {
    const onVaultChange = (file?: TAbstractFile) => {
      if ((this.app.workspace as any).layoutReady === false) return;
      if (file instanceof TFile && file.extension !== 'md') return;
      this.scheduleRefresh();
    };

    this.vaultEventRefs.push(
      this.app.vault.on('create', onVaultChange),
      this.app.vault.on('delete', onVaultChange),
      this.app.vault.on('rename', onVaultChange)
    );

    if (typeof this.plugin.onSettingsChanged === 'function') {
      this.unsubscribeSettings = this.plugin.onSettingsChanged(() => {
        this.scheduleRefresh();
      });
    }

    if (typeof document !== 'undefined') {
      this.visibilityHandler = () => {
        if (document.visibilityState === 'visible') {
          this.checkDayRollover();
        }
      };
      document.addEventListener('visibilitychange', this.visibilityHandler);
    }
  }

  private scheduleMidnightCheck(): void {
    if (this.isClosed) return;
    if (this.midnightTimer !== null) {
      clearTimeout(this.midnightTimer);
    }
    const delayMs = msUntilNextMidnight();
    this.midnightTimer = setTimeout(() => {
      this.midnightTimer = null;
      if (this.isClosed) return;
      this.checkDayRollover();
      this.scheduleMidnightCheck();
    }, delayMs);
  }

  private checkDayRollover(): void {
    if (this.isClosed || !this.widget) return;
    const nowToday = getTodayNoon();
    const newTodayKey = dateKey(nowToday);
    if (newTodayKey === this.lastTodayKey) return;

    const displayedMonthKey = this.widget.getDisplayedMonth().format('YYYY-MM');
    const previousTodayMonthKey = this.lastTodayKey.slice(0, 7);
    const newTodayMonthKey = newTodayKey.slice(0, 7);

    if (displayedMonthKey === previousTodayMonthKey && newTodayMonthKey !== previousTodayMonthKey) {
      this.widget.setDisplayedMonth(getMonthStart(nowToday.year(), nowToday.month()));
    }

    this.lastTodayKey = newTodayKey;
    this.renderCalendar();
  }

  private async handleTargetClick(
    date: moment.Moment,
    periodicity: Periodicity,
    newLeaf: boolean
  ): Promise<void> {
    const journals = this.plugin.journalResolver.getJournalsForPeriodicity(periodicity);

    if (journals.length === 0) {
      showNoJournalsNotice(this.plugin, periodicity);
      return;
    }

    if (journals.length === 1) {
      await this.openOrConfirmNote(date, journals[0], newLeaf);
      return;
    }

    const modal = new JournalPickerModal(this.plugin.app, journals, (journal) => {
      void this.openOrConfirmNote(date, journal, newLeaf);
    });
    modal.open();
  }

  private async openOrConfirmNote(
    date: moment.Moment,
    journal: JournalDefinition,
    newLeaf: boolean
  ): Promise<void> {
    const existing = this.plugin.periodicManager.getExistingNote(date, journal);
    if (existing) {
      await this.plugin.periodicManager.openPeriodicNote(date, journal, { newLeaf });
      return;
    }

    if (!this.plugin.settings.calendar.confirmBeforeCreate) {
      await this.plugin.periodicManager.openPeriodicNote(date, journal, { newLeaf });
      return;
    }

    const modal = new ConfirmCreateModal(this.plugin.app, date, journal, () => {
      void this.plugin.periodicManager.openPeriodicNote(date, journal, { newLeaf });
    });
    modal.open();
  }
}
