import { describe, test, expect, beforeEach, afterEach, jest, setSystemTime } from 'bun:test';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { FuzzySuggestModal, Modal, Notice } from 'obsidian';
import { DEFAULT_JOURNALS, DEFAULT_SETTINGS } from '../../src/constants';
import { CalendarView, CALENDAR_VIEW_TYPE } from '../../src/calendar/CalendarView';
import { NavigationCommands } from '../../src/navigation/NavigationCommands';
import { PeriodicNoteManager } from '../../src/periodic/PeriodicNoteManager';
import { JournalResolver } from '../../src/identity/JournalResolver';
import { TemplateEngine } from '../../src/templates/TemplateEngine';
import { TemplaterBridge } from '../../src/templates/TemplaterBridge';
import type { DailyNotesNGSettings, JournalDefinition } from '../../src/settings/types';
import { FakeVault } from '../helpers/fakeVault';
import { installObsidianDom } from '../helpers/obsidianDom';

function cloneSettings(overrides?: Partial<DailyNotesNGSettings>): DailyNotesNGSettings {
  return {
    ...DEFAULT_SETTINGS,
    calendar: { ...DEFAULT_SETTINGS.calendar, ...overrides?.calendar },
    templates: { ...DEFAULT_SETTINGS.templates, ...overrides?.templates },
    rollover: { ...DEFAULT_SETTINGS.rollover, ...overrides?.rollover },
    frontmatter: { ...DEFAULT_SETTINGS.frontmatter, ...overrides?.frontmatter },
    nlp: { ...DEFAULT_SETTINGS.nlp, ...overrides?.nlp },
    navigation: { ...DEFAULT_SETTINGS.navigation, ...overrides?.navigation },
    folderNotes: {
      enabled: false,
      autoGenerateBaseMoc: false,
      baseMocTemplate: '',
      ...overrides?.folderNotes,
    },
    identity: {
      ...DEFAULT_SETTINGS.identity,
      noteUuidAutoGenerate: false,
      deviceUserMappings: [],
      typeConfig: { ...DEFAULT_SETTINGS.identity.typeConfig },
      ...overrides?.identity,
    },
    debug: { ...DEFAULT_SETTINGS.debug, categories: {} },
    journals: overrides?.journals ?? DEFAULT_JOURNALS.map((j) => ({ ...j })),
  };
}

function createCalendarHarness(settingsOverrides?: Partial<DailyNotesNGSettings>, refreshDelayMs = 15) {
  const vault = new FakeVault();
  const app = vault.createApp();
  let settings = cloneSettings(settingsOverrides);

  const userRegistry = {
    getCurrentUser: jest.fn().mockReturnValue(null),
    getCreatorValue: jest.fn().mockReturnValue(null),
  } as any;

  const personNoteService = {
    getPreferences: jest.fn().mockReturnValue({
      displayName: 'Alice',
      timezone: null,
      periodicOverrides: null,
    }),
  } as any;

  const groupRegistry = {
    resolveGroupToPersons: jest.fn().mockReturnValue([]),
  } as any;

  const noteUuidService = {
    generateUuid: jest.fn().mockReturnValue('uuid-1'),
  } as any;

  const debug = {
    log: jest.fn().mockResolvedValue(undefined),
    warn: jest.fn().mockResolvedValue(undefined),
    error: jest.fn().mockResolvedValue(undefined),
  } as any;

  const makeServices = (currentSettings: DailyNotesNGSettings) => {
    const journalResolver = new JournalResolver(
      app,
      currentSettings,
      userRegistry,
      personNoteService,
      groupRegistry,
      debug
    );
    const templateEngine = new TemplateEngine(app, currentSettings);
    const templaterBridge = new TemplaterBridge(app);
    const periodicManager = new PeriodicNoteManager(
      app,
      currentSettings,
      journalResolver,
      userRegistry,
      noteUuidService,
      templateEngine,
      templaterBridge,
      debug
    );
    return { journalResolver, templateEngine, templaterBridge, periodicManager };
  };

  let services = makeServices(settings);
  const settingsListeners = new Set<() => void>();
  const commands = new Map<string, { id: string; name: string; callback: () => void }>();

  const plugin: any = {
    app,
    get settings() {
      return settings;
    },
    get journalResolver() {
      return services.journalResolver;
    },
    get periodicManager() {
      return services.periodicManager;
    },
    userRegistry,
    debug,
    onSettingsChanged(listener: () => void) {
      settingsListeners.add(listener);
      return () => settingsListeners.delete(listener);
    },
    notifySettingsChanged() {
      for (const listener of settingsListeners) listener();
    },
    replaceSettingsExternally(nextSettings: DailyNotesNGSettings) {
      settings = nextSettings;
      services = makeServices(settings);
      for (const listener of settingsListeners) listener();
    },
    addCommand(cmd: { id: string; name: string; callback: () => void }) {
      commands.set(cmd.id, cmd);
    },
    activateCalendarView: jest.fn().mockResolvedValue(undefined),
  };

  const leaf = { app } as any;
  const view = new CalendarView(leaf, plugin, { refreshDelayMs });
  openViewsForCleanup.push(view);
  const nav = new NavigationCommands(plugin);
  nav.registerCommands();

  return {
    vault,
    app,
    plugin,
    view,
    commands,
    settingsListeners,
    get container(): HTMLElement {
      return view.containerEl.children[1] as HTMLElement;
    },
  };
}

async function waitMs(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

const openViewsForCleanup: CalendarView[] = [];

describe('CalendarView', () => {
  let domEnv: ReturnType<typeof installObsidianDom>;

  beforeEach(() => {
    domEnv = installObsidianDom();
    setSystemTime(new Date(2026, 11, 29, 12, 0, 0)); // Tuesday, Dec 29, 2026
    (Notice as any).history = [];
    (FuzzySuggestModal as any).lastOpened = null;
    (Modal as any).lastOpened = null;
    (Modal as any).openCount = 0;
  });

  afterEach(async () => {
    while (openViewsForCleanup.length > 0) {
      await openViewsForCleanup.pop()!.onClose();
    }
    setSystemTime();
    domEnv.teardown();
  });

  test('renders month grid with prev/next/today controls, today aria-current, and dimmed outside-month days', async () => {
    const { view, container } = createCalendarHarness();
    await view.onOpen();

    expect(container.querySelector('.dnng-calendar-month-btn')?.textContent).toBe('December');
    expect(container.querySelector('.dnng-calendar-year-label')?.textContent).toBe('2026');

    const todayBtn = container.querySelector('button[data-date="2026-12-29"]') as HTMLButtonElement;
    expect(todayBtn).not.toBeNull();
    expect(todayBtn.classList.contains('dnng-today')).toBe(true);
    expect(todayBtn.getAttribute('aria-current')).toBe('date');

    const otherMonthBtn = container.querySelector('button[data-date="2026-11-30"]') as HTMLButtonElement;
    expect(otherMonthBtn).not.toBeNull();
    expect(otherMonthBtn.classList.contains('dnng-other-month')).toBe(true);

    // Navigate next month -> January 2027
    (container.querySelector('.dnng-calendar-next') as HTMLButtonElement).click();
    expect(container.querySelector('.dnng-calendar-month-btn')?.textContent).toBe('January');
    expect(container.querySelector('.dnng-calendar-year-label')?.textContent).toBe('2027');

    // Navigate previous twice -> November 2026
    (container.querySelector('.dnng-calendar-prev') as HTMLButtonElement).click();
    (container.querySelector('.dnng-calendar-prev') as HTMLButtonElement).click();
    expect(container.querySelector('.dnng-calendar-month-btn')?.textContent).toBe('November');
    expect(container.querySelector('.dnng-calendar-year-label')?.textContent).toBe('2026');

    // Click Today -> returns to December 2026
    (container.querySelector('.dnng-calendar-today-btn') as HTMLButtonElement).click();
    expect(container.querySelector('.dnng-calendar-month-btn')?.textContent).toBe('December');
    expect(container.querySelector('.dnng-calendar-year-label')?.textContent).toBe('2026');

    await view.onClose();
  });

  test('week numbers follow their setting; quarter and year targets need a matching journal', async () => {
    const baseJournals = DEFAULT_JOURNALS.map((j) => ({ ...j }));

    // Default: daily on, weekly/monthly/quarterly/yearly off, showWeekNumbers on
    const h1 = createCalendarHarness({ journals: baseJournals });
    await h1.view.onOpen();
    expect(h1.container.querySelectorAll('.dnng-calendar-week-num').length).toBe(5);
    expect(h1.container.querySelector('.dnng-calendar-quarter-btn')).toBeNull();
    expect(h1.container.querySelector('.dnng-calendar-year-btn')).toBeNull();
    expect(h1.container.querySelector('.dnng-calendar-year-label')?.textContent).toBe('2026');
    await h1.view.onClose();

    // showWeekNumbers off and weekly disabled -> week numbers hidden
    const h2 = createCalendarHarness({
      journals: baseJournals,
      calendar: { ...DEFAULT_SETTINGS.calendar, showWeekNumbers: false },
    });
    await h2.view.onOpen();
    expect(h2.container.querySelectorAll('.dnng-calendar-week-num').length).toBe(0);
    await h2.view.onClose();

    // showWeekNumbers off, weekly/quarterly/yearly enabled -> week numbers stay hidden, other targets appear
    const allEnabled = DEFAULT_JOURNALS.map((j) => ({ ...j, enabled: true }));
    const h3 = createCalendarHarness({
      journals: allEnabled,
      calendar: { ...DEFAULT_SETTINGS.calendar, showWeekNumbers: false },
    });
    await h3.view.onOpen();
    expect(h3.container.querySelectorAll('.dnng-calendar-week-num').length).toBe(0);
    expect(h3.container.querySelector('.dnng-calendar-quarter-btn')?.textContent).toBe('Q4');
    expect(h3.container.querySelector('.dnng-calendar-year-btn')?.textContent).toBe('2026');
    await h3.view.onClose();
  });

  test('asks which week an unclear older note is for, and never offers to create over it', async () => {
    const weekly: JournalDefinition = {
      ...DEFAULT_JOURNALS.find((j) => j.periodicity === 'weekly')!,
      enabled: true, format: 'GGGG-[W]WW', hasLegacyWeeklyNotes: true, legacyWeekLocale: 'en',
    };
    setSystemTime(new Date(2022, 0, 1, 12, 0, 0));
    const { vault, view, container } = createCalendarHarness({ journals: [weekly] });
    vault.seedFile('Journal/Weekly/2022-W52.md', 'last week of 2021');
    await view.onOpen();

    (container.querySelector('[data-week-key="2021-W52"]') as HTMLButtonElement).click();
    await waitMs(10);

    expect((Modal as any).lastOpened.title).toBe('Which week is this note for?');
    const choice = [...(Modal as any).lastOpened.contentEl.querySelectorAll('button')]
      .find((b: any) => b.textContent === 'Dec 27, 2021 to Jan 2, 2022') as HTMLButtonElement;
    choice.click();
    await waitMs(10);

    expect(vault.openedFiles.at(-1)?.path).toBe('Journal/Weekly/2022-W52.md');
    expect((Modal as any).openCount).toBe(1);
    expect(vault.createCalls).toHaveLength(0);
  });

  test('clicking a missing day twice asks once and creates one note', async () => {
    const { vault, view, container } = createCalendarHarness();
    await view.onOpen();
    const day = container.querySelector('button[data-date="2026-12-15"]') as HTMLButtonElement;
    day.click();
    day.click();
    await waitMs(10);
    expect((Modal as any).openCount).toBe(1);
    ((Modal as any).lastOpened.contentEl.querySelector('button.mod-cta') as HTMLButtonElement).click();
    await waitMs(10);
    expect(vault.createCalls.map((c) => c.path)).toEqual(['Journal/Daily/2026-12-15.md']);
  });

  test('renders dot indicators on days, weeks, month, quarter, and year when notes exist and respects dotIndicators setting', async () => {
    const allEnabled = DEFAULT_JOURNALS.map((j) => ({ ...j, enabled: true }));
    const { vault, view, plugin, container } = createCalendarHarness({
      journals: allEnabled,
      calendar: { ...DEFAULT_SETTINGS.calendar, weekStart: 0, dotIndicators: true },
    });

    vault.seedFile('Journal/Daily/2026-12-29.md', 'Daily');
    vault.seedFile('Journal/Weekly/2026-W53.md', 'Week 53');
    vault.seedFile('Journal/Monthly/2026-12.md', 'December');
    vault.seedFile('Journal/Quarterly/2026-Q4.md', 'Q4');
    vault.seedFile('Journal/Yearly/2026.md', 'Year 2026');

    await view.onOpen();

    expect(container.querySelector('button[data-date="2026-12-29"] .dnng-calendar-dot')).not.toBeNull();
    expect(container.querySelector('button[data-date="2026-12-30"] .dnng-calendar-dot')).toBeNull();
    // Week 53 row (Sunday start: Dec 27..Jan 2) uses Thursday Dec 31 -> 2026-W53
    expect(container.querySelector('button[data-week-key="2026-W53"] .dnng-calendar-dot')).not.toBeNull();
    expect(container.querySelector('button[data-week-key="2026-W52"] .dnng-calendar-dot')).toBeNull();
    expect(container.querySelector('.dnng-calendar-month-btn .dnng-calendar-dot')).not.toBeNull();
    expect(container.querySelector('.dnng-calendar-quarter-btn .dnng-calendar-dot')).not.toBeNull();
    expect(container.querySelector('.dnng-calendar-year-btn .dnng-calendar-dot')).not.toBeNull();

    // Turn dot indicators off -> no dots rendered
    plugin.settings.calendar.dotIndicators = false;
    view.renderCalendar();
    expect(container.querySelectorAll('.dnng-calendar-dot').length).toBe(0);

    await view.onClose();
  });

  test('asks confirmation before creating a missing note; cancel creates nothing, confirm creates it, existing never asks', async () => {
    const { vault, view, container } = createCalendarHarness();
    vault.seedFile('Journal/Daily/2026-12-28.md', 'Existing note');
    await view.onOpen();

    // 1. Clicking an existing note opens immediately without confirmation modal
    (container.querySelector('button[data-date="2026-12-28"]') as HTMLButtonElement).click();
    await waitMs(10);
    expect((Modal as any).openCount).toBe(0);
    expect(vault.openedFiles.at(-1)?.path).toBe('Journal/Daily/2026-12-28.md');

    // 2. Clicking a missing note opens confirmation modal; Cancel creates NOTHING
    (container.querySelector('button[data-date="2026-12-29"]') as HTMLButtonElement).click();
    await waitMs(10);
    const modal1 = (Modal as any).lastOpened;
    expect(modal1).not.toBeNull();
    expect((Modal as any).openCount).toBe(1);

    const cancelBtn = Array.from(modal1.contentEl.querySelectorAll('button')).find(
      (b: any) => b.textContent === 'Cancel'
    ) as HTMLButtonElement;
    cancelBtn.click();
    await waitMs(10);
    expect(vault.createCalls).toHaveLength(0);
    expect(vault.getContent('Journal/Daily/2026-12-29.md')).toBeUndefined();

    // 3. Clicking again and choosing Create creates and opens the note
    (container.querySelector('button[data-date="2026-12-29"]') as HTMLButtonElement).click();
    await waitMs(10);
    const modal2 = (Modal as any).lastOpened;
    const createBtn = Array.from(modal2.contentEl.querySelectorAll('button')).find(
      (b: any) => b.textContent === 'Create'
    ) as HTMLButtonElement;
    createBtn.click();
    await waitMs(10);
    expect(vault.createCalls.map((c) => c.path)).toEqual(['Journal/Daily/2026-12-29.md']);
    expect(vault.openedFiles.at(-1)?.path).toBe('Journal/Daily/2026-12-29.md');

    await view.onClose();
  });

  test('skips confirmation modal when confirmBeforeCreate setting is off', async () => {
    const { vault, view, container } = createCalendarHarness({
      calendar: { ...DEFAULT_SETTINGS.calendar, confirmBeforeCreate: false },
    });
    await view.onOpen();

    (container.querySelector('button[data-date="2026-12-29"]') as HTMLButtonElement).click();
    await waitMs(10);

    expect((Modal as any).openCount).toBe(0);
    expect(vault.openedFiles.at(-1)?.path).toBe('Journal/Daily/2026-12-29.md');
    await view.onClose();
  });

  test('reuses existing journal picker when multiple journals match and shows existing notice when none enabled', async () => {
    const personal: JournalDefinition = {
      id: 'personal',
      name: 'Personal',
      periodicity: 'daily',
      folder: 'Journal/Personal',
      format: 'YYYY-MM-DD',
      templatePath: '',
      scope: 'global',
      enabled: true,
    };
    const work: JournalDefinition = {
      id: 'work',
      name: 'Work',
      periodicity: 'daily',
      folder: 'Journal/Work',
      format: 'YYYY-MM-DD',
      templatePath: '',
      scope: 'global',
      enabled: true,
    };
    const disabledMonthly: JournalDefinition = {
      id: 'monthly',
      name: 'Monthly',
      periodicity: 'monthly',
      folder: 'Journal/Monthly',
      format: 'YYYY-MM',
      templatePath: '',
      scope: 'global',
      enabled: false,
    };

    const { vault, view, container } = createCalendarHarness({
      journals: [personal, work, disabledMonthly],
      calendar: { ...DEFAULT_SETTINGS.calendar, confirmBeforeCreate: false },
    });
    await view.onOpen();

    // Multiple daily journals -> opens FuzzySuggestModal (JournalPickerModal)
    (container.querySelector('button[data-date="2026-12-29"]') as HTMLButtonElement).click();
    await waitMs(10);

    const picker = (FuzzySuggestModal as any).lastOpened;
    expect(picker).not.toBeNull();
    expect(picker.getItems()).toEqual([personal, work]);

    picker.onChooseItem(work);
    await waitMs(10);
    expect(vault.openedFiles.at(-1)?.path).toBe('Journal/Work/2026-12-29.md');
    expect(vault.getContent('Journal/Personal/2026-12-29.md')).toBeUndefined();

    // Disabled monthly journal -> clicking month shows existing explanatory Notice and creates nothing
    (container.querySelector('.dnng-calendar-month-btn') as HTMLButtonElement).click();
    await waitMs(10);
    expect((Notice as any).history).toHaveLength(1);
    expect((Notice as any).history[0].message).toContain('disabled');

    await view.onClose();
  });

  test('Ctrl-click, Cmd-click, and middle-click open notes in a new tab; normal click uses active tab', async () => {
    const allEnabled = DEFAULT_JOURNALS.map((j) => ({ ...j, enabled: true }));
    const { vault, view, container } = createCalendarHarness({
      journals: allEnabled,
      calendar: { ...DEFAULT_SETTINGS.calendar, confirmBeforeCreate: false },
    });
    vault.seedFile('Journal/Daily/2026-12-29.md', 'Today');
    vault.seedFile('Journal/Weekly/2026-W53.md', 'Week 53');
    vault.seedFile('Journal/Monthly/2026-12.md', 'Dec');
    vault.seedFile('Journal/Quarterly/2026-Q4.md', 'Q4');
    vault.seedFile('Journal/Yearly/2026.md', '2026');
    await view.onOpen();

    const dayBtn = container.querySelector('button[data-date="2026-12-29"]') as HTMLButtonElement;
    const weekBtn = container.querySelector('button[data-week-key="2026-W53"]') as HTMLButtonElement;
    const monthBtn = container.querySelector('.dnng-calendar-month-btn') as HTMLButtonElement;
    const quarterBtn = container.querySelector('.dnng-calendar-quarter-btn') as HTMLButtonElement;
    const yearBtn = container.querySelector('.dnng-calendar-year-btn') as HTMLButtonElement;

    // Normal click -> current leaf (false)
    dayBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await waitMs(10);
    expect(vault.openedLeaves.at(-1)).toEqual({
      file: expect.objectContaining({ path: 'Journal/Daily/2026-12-29.md' }),
      newLeaf: false,
    });

    // Ctrl-click on week -> new tab ('tab')
    weekBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
    await waitMs(10);
    expect(vault.openedLeaves.at(-1)).toEqual({
      file: expect.objectContaining({ path: 'Journal/Weekly/2026-W53.md' }),
      newLeaf: 'tab',
    });

    // Meta/Cmd-click on month -> new tab ('tab')
    monthBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
    await waitMs(10);
    expect(vault.openedLeaves.at(-1)).toEqual({
      file: expect.objectContaining({ path: 'Journal/Monthly/2026-12.md' }),
      newLeaf: 'tab',
    });

    // Middle-click (auxclick button 1) on quarter -> new tab ('tab')
    quarterBtn.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, button: 1 }));
    await waitMs(10);
    expect(vault.openedLeaves.at(-1)).toEqual({
      file: expect.objectContaining({ path: 'Journal/Quarterly/2026-Q4.md' }),
      newLeaf: 'tab',
    });

    // Normal click on year -> opens yearly note in active tab
    yearBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await waitMs(10);
    expect(vault.openedLeaves.at(-1)).toEqual({
      file: expect.objectContaining({ path: 'Journal/Yearly/2026.md' }),
      newLeaf: false,
    });

    await view.onClose();
  });

  test('refreshes dots after vault create, rename, and delete, and batches rapid bursts', async () => {
    const { vault, app, view, container } = createCalendarHarness(undefined, 20);
    vault.seedFolder('Journal/Daily');
    await view.onOpen();

    expect(container.querySelector('button[data-date="2026-12-20"] .dnng-calendar-dot')).toBeNull();

    // Spy on renderCalendar to verify batching collapses multiple rapid events
    const renderSpy = jest.spyOn(view, 'renderCalendar');

    // Create 3 notes in rapid succession
    const f1 = await app.vault.create('Journal/Daily/2026-12-20.md', 'Day 20');
    await app.vault.create('Journal/Daily/2026-12-21.md', 'Day 21');
    await app.vault.create('Journal/Daily/2026-12-22.md', 'Day 22');

    await waitMs(50);
    expect(renderSpy).toHaveBeenCalledTimes(1);
    expect(container.querySelector('button[data-date="2026-12-20"] .dnng-calendar-dot')).not.toBeNull();
    expect(container.querySelector('button[data-date="2026-12-21"] .dnng-calendar-dot')).not.toBeNull();
    expect(container.querySelector('button[data-date="2026-12-22"] .dnng-calendar-dot')).not.toBeNull();

    // Rename 2026-12-20 -> 2026-12-23
    vault.renameFile('Journal/Daily/2026-12-20.md', 'Journal/Daily/2026-12-23.md');
    await waitMs(50);
    expect(container.querySelector('button[data-date="2026-12-20"] .dnng-calendar-dot')).toBeNull();
    expect(container.querySelector('button[data-date="2026-12-23"] .dnng-calendar-dot')).not.toBeNull();

    // Delete 2026-12-23 (f1 was renamed in place)
    await app.vault.delete(f1);
    await waitMs(50);
    expect(container.querySelector('button[data-date="2026-12-23"] .dnng-calendar-dot')).toBeNull();

    renderSpy.mockRestore();
    await view.onClose();
  });

  test('reads current settings and journals after external settings replacement and refreshes view', async () => {
    const { view, plugin, container } = createCalendarHarness(undefined, 10);
    await view.onOpen();

    // Starts on Monday (default)
    expect(container.querySelector('.dnng-calendar-weekday:nth-child(2)')?.textContent).toBe('Mo');
    expect(container.querySelector('.dnng-calendar-quarter-btn')).toBeNull();

    // Replace settings & journalResolver (like onExternalSettingsChange)
    const syncedSettings = cloneSettings({
      calendar: { ...DEFAULT_SETTINGS.calendar, weekStart: 0 },
      journals: DEFAULT_JOURNALS.map((j) =>
        j.periodicity === 'quarterly' ? { ...j, enabled: true } : { ...j }
      ),
    });
    plugin.replaceSettingsExternally(syncedSettings);
    await waitMs(35);

    expect(container.querySelector('.dnng-calendar-weekday:nth-child(2)')?.textContent).toBe('Su');
    expect(container.querySelector('.dnng-calendar-quarter-btn')?.textContent).toBe('Q4');

    await view.onClose();
  });

  test('updates today marker after midnight rollover', async () => {
    setSystemTime(new Date(2026, 11, 31, 23, 59, 59, 980));
    const { view, container } = createCalendarHarness(undefined, 10);
    await view.onOpen();

    expect(container.querySelector('button[data-date="2026-12-31"]')?.getAttribute('aria-current')).toBe('date');

    // Advance clock past midnight into Jan 1, 2027 and trigger visibility/midnight check
    setSystemTime(new Date(2027, 0, 1, 0, 0, 2));
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));

    expect(container.querySelector('.dnng-calendar-month-btn')?.textContent).toBe('January');
    expect(container.querySelector('button[data-date="2027-01-01"]')?.getAttribute('aria-current')).toBe('date');

    await view.onClose();
  });

  test('removes all vault listeners, settings listeners, and timers in onClose', async () => {
    const { vault, view, settingsListeners } = createCalendarHarness(undefined, 50);
    await view.onOpen();

    expect(vault.activeListenerCount).toBe(3); // create, delete, rename
    expect(settingsListeners.size).toBe(1);

    // Queue a pending debounced refresh right before closing
    const renderSpy = jest.spyOn(view, 'renderCalendar');
    view.scheduleRefresh();
    await view.onClose();

    expect(vault.activeListenerCount).toBe(0);
    expect(settingsListeners.size).toBe(0);

    // Wait past debounce delay and fire a vault event — nothing should render
    vault.triggerVaultEvent('create');
    await waitMs(80);
    expect(renderSpy).not.toHaveBeenCalled();

    renderSpy.mockRestore();
  });

  test('registers Open calendar command that invokes activateCalendarView', () => {
    const { commands, plugin } = createCalendarHarness();
    const openCal = commands.get('open-calendar');
    expect(openCal).toBeDefined();
    expect(openCal?.name).toBe('Open calendar');

    openCal?.callback();
    expect(plugin.activateCalendarView).toHaveBeenCalledTimes(1);
    expect(CALENDAR_VIEW_TYPE).toBe('daily-notes-ng-calendar');
  });

  test('preserves new-tab intent through journal picker and confirmation modal for missing notes', async () => {
    const j1: JournalDefinition = {
      id: 'personal',
      name: 'Personal',
      periodicity: 'daily',
      folder: 'Journal/Personal',
      format: 'YYYY-MM-DD',
      templatePath: '',
      scope: 'global',
      enabled: true,
    };
    const j2: JournalDefinition = {
      id: 'work',
      name: 'Work',
      periodicity: 'daily',
      folder: 'Journal/Work',
      format: 'YYYY-MM-DD',
      templatePath: '',
      scope: 'global',
      enabled: true,
    };

    const { vault, view, container } = createCalendarHarness({
      journals: [j1, j2],
      calendar: { ...DEFAULT_SETTINGS.calendar, confirmBeforeCreate: true },
    });
    await view.onOpen();

    // Ctrl-click missing day with multiple journals -> picker -> confirmation -> opens in new tab
    const dayBtn = container.querySelector('button[data-date="2026-12-29"]') as HTMLButtonElement;
    dayBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
    await waitMs(10);

    const picker = (FuzzySuggestModal as any).lastOpened;
    expect(picker).not.toBeNull();
    picker.onChooseItem(j2);
    await waitMs(10);

    const confirmModal = (Modal as any).lastOpened;
    expect(confirmModal).not.toBeNull();
    const createBtn = Array.from(confirmModal.contentEl.querySelectorAll('button')).find(
      (b: any) => b.textContent === 'Create'
    ) as HTMLButtonElement;
    createBtn.click();
    await waitMs(10);

    expect(vault.openedLeaves.at(-1)).toEqual({
      file: expect.objectContaining({ path: 'Journal/Work/2026-12-29.md' }),
      newLeaf: 'tab',
    });

    await view.onClose();
  });

  test('midnight timer fires after midnight without visibilitychange and updates today', async () => {
    setSystemTime(new Date(2026, 11, 31, 23, 59, 59, 990));
    const { view, container } = createCalendarHarness(undefined, 10);
    await view.onOpen();

    expect(container.querySelector('button[data-date="2026-12-31"]')?.getAttribute('aria-current')).toBe('date');

    // Advance system clock past midnight so the scheduled ~1010ms timer sees Jan 1, 2027 when it fires
    setSystemTime(new Date(2027, 0, 1, 0, 0, 2));
    await waitMs(1150);

    expect(container.querySelector('.dnng-calendar-month-btn')?.textContent).toBe('January');
    expect(container.querySelector('button[data-date="2027-01-01"]')?.getAttribute('aria-current')).toBe('date');

    await view.onClose();
  });

  test('activateCalendarView reveals existing leaf without opening a second copy', async () => {
    const DailyNotesNGPlugin = (await import('../../src/main')).default;
    const existingLeaf = { setViewState: jest.fn().mockResolvedValue(undefined) };
    const rightLeaf = { setViewState: jest.fn().mockResolvedValue(undefined) };
    const revealLeaf = jest.fn();
    let leaves: any[] = [];

    const fakePlugin: any = {
      calendarActivationPromise: null,
      app: {
        workspace: {
          getLeavesOfType: jest.fn(() => leaves),
          getRightLeaf: jest.fn(() => rightLeaf),
          revealLeaf,
        },
      },
    };

    // First call: no existing leaf -> creates in right sidebar
    await DailyNotesNGPlugin.prototype.activateCalendarView.call(fakePlugin);
    expect(rightLeaf.setViewState).toHaveBeenCalledWith({ type: CALENDAR_VIEW_TYPE, active: true });
    expect(revealLeaf).toHaveBeenCalledWith(rightLeaf);

    // Second call: existing leaf present -> reveals existing without calling getRightLeaf again
    leaves = [existingLeaf];
    await DailyNotesNGPlugin.prototype.activateCalendarView.call(fakePlugin);
    expect(fakePlugin.app.workspace.getRightLeaf).toHaveBeenCalledTimes(1);
    expect(revealLeaf).toHaveBeenLastCalledWith(existingLeaf);
  });

  test('adjacent-month day cells do not double-dim with extra opacity over --text-faint', () => {
    const css = readFileSync(resolve(__dirname, '../../src/styles.css'), 'utf8');
    const match = css.match(/\.dnng-calendar-container\s+\.dnng-calendar-day\.dnng-other-month\s*\{([^}]*)\}/);
    expect(match).not.toBeNull();
    const block = match![1];
    expect(block).toContain('color: var(--text-faint)');
    expect(block).not.toMatch(/\bopacity\s*:/);
  });
});
