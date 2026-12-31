import { describe, test, expect, beforeEach, afterEach, jest, setSystemTime } from 'bun:test';
import { FuzzySuggestModal, Modal, Platform, moment } from 'obsidian';
import { DEFAULT_JOURNALS, DEFAULT_SETTINGS } from '../../src/constants';
import DailyNotesNGPlugin from '../../src/main';
import { CalendarView } from '../../src/calendar/CalendarView';
import { NavigationCommands } from '../../src/navigation/NavigationCommands';
import { PeriodicNoteManager } from '../../src/periodic/PeriodicNoteManager';
import { JournalResolver } from '../../src/identity/JournalResolver';
import { TemplateEngine } from '../../src/templates/TemplateEngine';
import { TemplaterBridge } from '../../src/templates/TemplaterBridge';
import { DailyNotesNGSettingsTab } from '../../src/settings/SettingsTab';
import type { DailyNotesNGSettings, JournalDefinition } from '../../src/settings/types';
import { FakeVault, type FakeVaultOptions } from '../helpers/fakeVault';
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
      autoGenerateBaseMoc: true,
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
    ...overrides,
  };
}

function makeJournal(overrides?: Partial<JournalDefinition>): JournalDefinition {
  return {
    id: 'daily-1',
    name: 'Daily',
    periodicity: 'daily',
    folder: 'Journal/Daily',
    format: 'YYYY-MM-DD',
    templatePath: '',
    scope: 'global',
    enabled: true,
    ...overrides,
  };
}

function createHarness(
  settingsOverrides?: Partial<DailyNotesNGSettings>,
  vaultOptions?: FakeVaultOptions
) {
  const vault = new FakeVault(vaultOptions);
  const app = vault.createApp();
  const settings = cloneSettings(settingsOverrides);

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

  const journalResolver = new JournalResolver(
    app,
    settings,
    userRegistry,
    personNoteService,
    groupRegistry,
    debug
  );
  const templateEngine = new TemplateEngine(app, settings);
  const templaterBridge = new TemplaterBridge(app);
  const manager = new PeriodicNoteManager(
    app,
    settings,
    journalResolver,
    userRegistry,
    noteUuidService,
    templateEngine,
    templaterBridge,
    debug
  );

  const commands = new Map<string, { id: string; name: string; callback: () => void }>();
  const plugin: any = {
    app,
    settings,
    journalResolver,
    userRegistry,
    periodicManager: manager,
    debug,
    addCommand(cmd: { id: string; name: string; callback: () => void }) {
      commands.set(cmd.id, cmd);
    },
    onSettingsChanged: () => () => {},
    activateCalendarView: jest.fn().mockResolvedValue(undefined),
    saveSettings: jest.fn().mockResolvedValue(undefined),
  };

  const nav = new NavigationCommands(plugin);
  nav.registerCommands();

  return { vault, app, settings, manager, plugin, commands, journalResolver };
}

function getModalButtons(modal: any): { cancel: any; create: any; all: any[] } {
  const buttons: any[] = typeof modal.contentEl.findButtons === 'function'
    ? modal.contentEl.findButtons()
    : Array.from(modal.contentEl.querySelectorAll('button'));
  return {
    cancel: buttons.find((b) => b.textContent === 'Cancel'),
    create: buttons.find((b) => b.textContent === 'Create'),
    all: buttons,
  };
}

function getModalTitle(modal: any): string {
  return modal.titleEl?.textContent ?? modal.title ?? '';
}

function getModalMessage(modal: any): string {
  if (typeof modal.contentEl.getAllText === 'function') {
    const p = modal.contentEl.children.find((c: any) => c.tag === 'p');
    return p ? p.getAllText() : modal.contentEl.getAllText();
  }
  return modal.contentEl.querySelector('p')?.textContent ?? modal.contentEl.textContent ?? '';
}

async function waitMs(ms = 10): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

describe('Ask before creating today\'s note on phones', () => {
  beforeEach(() => {
    setSystemTime(new Date(2026, 11, 30, 14, 30, 0)); // 2026-12-30 14:30:00
    (Platform as any).isMobile = true;
    (Platform as any).isDesktop = false;
    (Modal as any).lastOpened = null;
    (Modal as any).openCount = 0;
    (FuzzySuggestModal as any).lastOpened = null;
  });

  afterEach(() => {
    setSystemTime();
    (Platform as any).isMobile = false;
    (Platform as any).isDesktop = true;
  });

  test('asks with exact title, message, and buttons on mobile; Cancel creates nothing (no note, folders, or .base) and cleans listeners', async () => {
    const { vault, manager } = createHarness();
    const journal = makeJournal();

    const opening = manager.openPeriodicNote(moment(), journal);
    await waitMs();

    const modal = (Modal as any).lastOpened;
    expect(modal).not.toBeNull();
    expect((Modal as any).openCount).toBe(1);
    expect(getModalTitle(modal)).toBe("Create today's note?");
    expect(getModalMessage(modal)).toBe(
      "Today's note isn't on this device yet. If you started it on another device, wait for it to sync."
    );
    const { cancel, create } = getModalButtons(modal);
    expect(cancel).toBeDefined();
    expect(create).toBeDefined();
    expect(vault.activeListenerCount).toBeGreaterThan(0);

    cancel.click();
    const result = await opening;

    expect(result).toBeNull();
    expect(vault.getFilePaths()).toEqual([]);
    expect(vault.getFolderPaths()).toEqual([]);
    expect(vault.createCalls).toHaveLength(0);
    expect(vault.createFolderCalls).toHaveLength(0);
    expect(vault.openedFiles).toHaveLength(0);
    expect(vault.activeListenerCount).toBe(0);
  });

  test('closing the modal directly acts as Cancel and creates nothing', async () => {
    const { vault, manager } = createHarness();
    const journal = makeJournal();

    const opening = manager.openPeriodicNote(moment(), journal);
    await waitMs();

    const modal = (Modal as any).lastOpened;
    expect(modal?.isOpen).toBe(true);
    modal.close();

    const result = await opening;
    expect(result).toBeNull();
    expect(vault.getFilePaths()).toEqual([]);
    expect(vault.getFolderPaths()).toEqual([]);
    expect(vault.activeListenerCount).toBe(0);
  });

  test('tapping Create creates and opens today\'s daily note and cleans up listeners', async () => {
    const { vault, manager } = createHarness();
    const journal = makeJournal();

    const opening = manager.openPeriodicNote(moment(), journal);
    await waitMs();

    const modal = (Modal as any).lastOpened;
    getModalButtons(modal).create.click();

    const result = await opening;
    expect(result?.path).toBe('Journal/Daily/2026-12-30.md');
    expect(vault.openedFiles.map((f) => f.path)).toEqual(['Journal/Daily/2026-12-30.md']);
    expect(vault.getFilePaths()).toContain('Journal/Daily/Daily.base');
    expect(vault.activeListenerCount).toBe(0);
  });

  test('opens an existing today\'s note on mobile straight away without asking', async () => {
    const { vault, manager } = createHarness();
    const existing = vault.seedFile('Journal/Daily/2026-12-30.md', 'Already synced');
    const journal = makeJournal();

    const result = await manager.openPeriodicNote(moment(), journal);
    expect(result).toBe(existing);
    expect((Modal as any).openCount).toBe(0);
    expect(vault.getContent('Journal/Daily/2026-12-30.md')).toBe('Already synced');
    expect(vault.openedFiles).toEqual([existing]);
  });

  test('closes the modal by itself and opens the synced note untouched when it arrives via create event while open', async () => {
    const { vault, app, manager } = createHarness({
      folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
      identity: { ...DEFAULT_SETTINGS.identity, noteUuidAutoGenerate: true },
    });
    vault.seedFolder('Journal/Daily');
    vault.seedFile('Templates/Daily.md', '# Template should not overwrite');
    const journal = makeJournal({ templatePath: 'Templates/Daily.md' });

    const opening = manager.openPeriodicNote(moment(), journal);
    await waitMs();

    const modal = (Modal as any).lastOpened;
    expect(modal.isOpen).toBe(true);

    // Sync delivers the note from another device while the dialog is open
    const syncedContent = '# Written on laptop\n\nKeep every word.\n';
    const synced = await app.vault.create('Journal/Daily/2026-12-30.md', syncedContent);

    const result = await opening;
    expect(modal.isOpen).toBe(false);
    expect(result).toBe(synced);
    expect(vault.openedFiles).toEqual([synced]);
    expect(vault.getContent('Journal/Daily/2026-12-30.md')).toBe(syncedContent);
    expect(vault.modifyCalls).toHaveLength(0);
    expect(vault.activeListenerCount).toBe(0);
  });

  test('closes the modal and opens the synced note when it arrives via atomic rename while open', async () => {
    const { vault, manager } = createHarness({
      folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
    });
    vault.seedFile('Journal/Daily/.tmp-sync-2026-12-30.md', 'Atomic synced text');
    const journal = makeJournal();

    const opening = manager.openPeriodicNote(moment(), journal);
    await waitMs();

    const modal = (Modal as any).lastOpened;
    expect(modal.isOpen).toBe(true);

    const renamed = vault.renameFile('Journal/Daily/.tmp-sync-2026-12-30.md', 'Journal/Daily/2026-12-30.md');
    const result = await opening;

    expect(modal.isOpen).toBe(false);
    expect(result).toBe(renamed);
    expect(vault.getContent('Journal/Daily/2026-12-30.md')).toBe('Atomic synced text');
    expect(vault.activeListenerCount).toBe(0);
  });

  test('detects a note that appears silently (without vault event) via fallback poll and cleans up the timer', async () => {
    const { vault, manager } = createHarness({
      folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
    });
    const journal = makeJournal();

    const clearIntervalSpy = jest.spyOn(globalThis, 'clearInterval');
    const opening = manager.openPeriodicNote(moment(), journal);
    await waitMs();

    const modal = (Modal as any).lastOpened;
    expect(modal.isOpen).toBe(true);

    // Seed file directly without emitting create/rename event
    const seeded = vault.seedFile('Journal/Daily/2026-12-30.md', 'Silently appeared');
    const result = await opening;

    expect(modal.isOpen).toBe(false);
    expect(result).toBe(seeded);
    expect(vault.getContent('Journal/Daily/2026-12-30.md')).toBe('Silently appeared');
    expect(vault.activeListenerCount).toBe(0);
    expect(clearIntervalSpy).toHaveBeenCalled();
    clearIntervalSpy.mockRestore();
  });

  test('opens the synced note untouched when it arrives just as Create is tapped', async () => {
    const { vault, app, manager } = createHarness({
      folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
      identity: { ...DEFAULT_SETTINGS.identity, noteUuidAutoGenerate: true },
    });
    vault.seedFile('Templates/Daily.md', '# Should not overwrite');
    const journal = makeJournal({ templatePath: 'Templates/Daily.md' });

    const opening = manager.openPeriodicNote(moment(), journal);
    await waitMs();

    const modal = (Modal as any).lastOpened;
    // Simulate arrival at the exact instant Create is tapped (before vault.create runs)
    const origCreate = app.vault.create.bind(app.vault);
    let racedFile: any = null;
    app.vault.create = async (path: string, content: string) => {
      if (path === 'Journal/Daily/2026-12-30.md') {
        racedFile = vault.seedFile(path, 'Arrived at tap time');
        throw new Error(`File already exists: ${path}`);
      }
      return origCreate(path, content);
    };

    getModalButtons(modal).create.click();
    const result = await opening;

    expect(result).toBe(racedFile);
    expect(vault.getContent('Journal/Daily/2026-12-30.md')).toBe('Arrived at tap time');
    expect(vault.openedFiles).toEqual([racedFile]);
    expect(vault.activeListenerCount).toBe(0);
  });

  test('does not ask on mobile when the setting is turned off', async () => {
    const { vault, manager } = createHarness({
      confirmCreateTodayOnMobile: false,
    });
    const journal = makeJournal();

    const result = await manager.openPeriodicNote(moment(), journal);
    expect((Modal as any).openCount).toBe(0);
    expect(result?.path).toBe('Journal/Daily/2026-12-30.md');
    expect(vault.openedFiles.map((f) => f.path)).toEqual(['Journal/Daily/2026-12-30.md']);
  });

  test('does not ask on desktop for Open today; computer works as before', async () => {
    (Platform as any).isMobile = false;
    (Platform as any).isDesktop = true;
    const { vault, manager } = createHarness({
      confirmCreateTodayOnMobile: true,
    });
    const journal = makeJournal();

    const result = await manager.openPeriodicNote(moment(), journal);
    expect((Modal as any).openCount).toBe(0);
    expect(result?.path).toBe('Journal/Daily/2026-12-30.md');
    expect(vault.openedFiles.map((f) => f.path)).toEqual(['Journal/Daily/2026-12-30.md']);
  });

  test('does not ask on mobile for other days or weekly, monthly, quarterly, and yearly notes', async () => {
    const { manager } = createHarness({
      folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
    });

    const daily = makeJournal();
    const weekly = makeJournal({ id: 'w', name: 'Weekly', periodicity: 'weekly', folder: 'Journal/Weekly', format: 'GGGG-[W]WW' });
    const monthly = makeJournal({ id: 'm', name: 'Monthly', periodicity: 'monthly', folder: 'Journal/Monthly', format: 'YYYY-MM' });
    const quarterly = makeJournal({ id: 'q', name: 'Quarterly', periodicity: 'quarterly', folder: 'Journal/Quarterly', format: 'YYYY-[Q]Q' });
    const yearly = makeJournal({ id: 'y', name: 'Yearly', periodicity: 'yearly', folder: 'Journal/Yearly', format: 'YYYY' });

    await manager.openPeriodicNote(moment('2026-12-29', 'YYYY-MM-DD', true), daily);
    await manager.openPeriodicNote(moment('2026-12-31', 'YYYY-MM-DD', true), daily);
    await manager.openPeriodicNote(moment(), weekly);
    await manager.openPeriodicNote(moment(), monthly);
    await manager.openPeriodicNote(moment(), quarterly);
    await manager.openPeriodicNote(moment(), yearly);

    expect((Modal as any).openCount).toBe(0);
  });

  test('covers ribbon button, open-today command, and prev/next commands landing on today', async () => {
    // 1. open-today command
    const h1 = createHarness();
    h1.commands.get('open-today')!.callback();
    await waitMs();
    expect((Modal as any).openCount).toBe(1);
    expect(getModalTitle((Modal as any).lastOpened)).toBe("Create today's note?");
    getModalButtons((Modal as any).lastOpened).cancel.click();
    await waitMs();
    expect(h1.vault.createCalls).toHaveLength(0);

    // 2. open-next-daily from yesterday lands on today -> asks
    (Modal as any).openCount = 0;
    const yesterday = h1.vault.seedFile('Journal/Daily/2026-12-29.md', 'Yesterday');
    h1.vault.setActiveFile(yesterday);
    h1.commands.get('open-next-daily')!.callback();
    await waitMs();
    expect((Modal as any).openCount).toBe(1);
    expect(getModalTitle((Modal as any).lastOpened)).toBe("Create today's note?");
    getModalButtons((Modal as any).lastOpened).cancel.click();
    await waitMs();

    // 3. open-prev-daily from tomorrow lands on today -> asks
    (Modal as any).openCount = 0;
    const tomorrow = h1.vault.seedFile('Journal/Daily/2026-12-31.md', 'Tomorrow');
    h1.vault.setActiveFile(tomorrow);
    h1.commands.get('open-prev-daily')!.callback();
    await waitMs();
    expect((Modal as any).openCount).toBe(1);
    expect(getModalTitle((Modal as any).lastOpened)).toBe("Create today's note?");
    getModalButtons((Modal as any).lastOpened).cancel.click();
    await waitMs();

    // 4. Ribbon button wired in DailyNotesNGPlugin.onload
    (Modal as any).openCount = 0;
    const vault = new FakeVault();
    const app = vault.createApp();
    app.workspace.onLayoutReady = (cb: () => void) => cb();
    let ribbonCb: (() => void) | null = null;
    const plugin: any = new (DailyNotesNGPlugin as any)();
    plugin.app = app;
    plugin.manifest = { id: 'daily-notes-ng', version: '0.2.1' };
    plugin.loadData = async () => ({});
    plugin.saveData = async () => {};
    plugin.registerView = () => {};
    plugin.addCommand = () => {};
    plugin.registerEditorSuggest = () => {};
    plugin.registerEvent = () => {};
    plugin.addSettingTab = () => {};
    plugin.addRibbonIcon = (_icon: string, _title: string, cb: () => void) => {
      ribbonCb = cb;
    };
    await plugin.onload();

    ribbonCb!();
    await waitMs();
    expect((Modal as any).openCount).toBe(1);
    expect(getModalTitle((Modal as any).lastOpened)).toBe("Create today's note?");
    getModalButtons((Modal as any).lastOpened).cancel.click();
    await waitMs();
    expect(vault.createCalls).toHaveLength(0);
  });

  test('calendar on mobile asks ONCE with the today question (even if calendar confirmBeforeCreate is on or off)', async () => {
    const domEnv = installObsidianDom();
    try {
      // Case A: calendar.confirmBeforeCreate = true -> asks ONCE with today's message, NOT calendar's
      const h1 = createHarness({
        calendar: { ...DEFAULT_SETTINGS.calendar, confirmBeforeCreate: true },
        confirmCreateTodayOnMobile: true,
      });
      const view1 = new CalendarView({ app: h1.app } as any, h1.plugin, { refreshDelayMs: 5 });
      await view1.onOpen();
      const container1 = view1.containerEl.children[1] as HTMLElement;
      (container1.querySelector('button[data-date="2026-12-30"]') as HTMLButtonElement).click();
      await waitMs();

      expect((Modal as any).openCount).toBe(1);
      expect(getModalTitle((Modal as any).lastOpened)).toBe("Create today's note?");
      expect(getModalMessage((Modal as any).lastOpened)).toContain("isn't on this device yet");
      getModalButtons((Modal as any).lastOpened).create.click();
      await waitMs();
      expect((Modal as any).openCount).toBe(1); // Never asked a second time!
      expect(h1.vault.openedFiles.at(-1)?.path).toBe('Journal/Daily/2026-12-30.md');
      await view1.onClose();

      // Case B: calendar.confirmBeforeCreate = false -> STILL asks with today's message
      (Modal as any).openCount = 0;
      const h2 = createHarness({
        calendar: { ...DEFAULT_SETTINGS.calendar, confirmBeforeCreate: false },
        confirmCreateTodayOnMobile: true,
      });
      const view2 = new CalendarView({ app: h2.app } as any, h2.plugin, { refreshDelayMs: 5 });
      await view2.onOpen();
      const container2 = view2.containerEl.children[1] as HTMLElement;
      (container2.querySelector('button[data-date="2026-12-30"]') as HTMLButtonElement).click();
      await waitMs();

      expect((Modal as any).openCount).toBe(1);
      expect(getModalTitle((Modal as any).lastOpened)).toBe("Create today's note?");
      getModalButtons((Modal as any).lastOpened).cancel.click();
      await waitMs();
      expect(h2.vault.createCalls).toHaveLength(0);
      await view2.onClose();

      // Case C: another day on mobile with calendar.confirmBeforeCreate = true -> still gets calendar's question
      (Modal as any).openCount = 0;
      const h3 = createHarness({
        calendar: { ...DEFAULT_SETTINGS.calendar, confirmBeforeCreate: true },
        confirmCreateTodayOnMobile: true,
      });
      const view3 = new CalendarView({ app: h3.app } as any, h3.plugin, { refreshDelayMs: 5 });
      await view3.onOpen();
      const container3 = view3.containerEl.children[1] as HTMLElement;
      (container3.querySelector('button[data-date="2026-12-25"]') as HTMLButtonElement).click();
      await waitMs();

      expect((Modal as any).openCount).toBe(1);
      expect(getModalTitle((Modal as any).lastOpened)).toBe('Create note');
      getModalButtons((Modal as any).lastOpened).cancel.click();
      await waitMs();
      await view3.onClose();

      // Case D: mobile today setting off, calendar confirmBeforeCreate on -> falls back to calendar's question
      (Modal as any).openCount = 0;
      const h4 = createHarness({
        calendar: { ...DEFAULT_SETTINGS.calendar, confirmBeforeCreate: true },
        confirmCreateTodayOnMobile: false,
      });
      const view4 = new CalendarView({ app: h4.app } as any, h4.plugin, { refreshDelayMs: 5 });
      await view4.onOpen();
      const container4 = view4.containerEl.children[1] as HTMLElement;
      (container4.querySelector('button[data-date="2026-12-30"]') as HTMLButtonElement).click();
      await waitMs();

      expect((Modal as any).openCount).toBe(1);
      expect(getModalTitle((Modal as any).lastOpened)).toBe('Create note');
      getModalButtons((Modal as any).lastOpened).cancel.click();
      await waitMs();
      await view4.onClose();
    } finally {
      domEnv.teardown();
    }
  });

  test('folder-note mode: Cancel creates nothing; Create creates folder note; arriving folder note or flat note auto-closes modal', async () => {
    const { vault, app, manager } = createHarness({
      folderNotes: { enabled: true, autoGenerateBaseMoc: true, baseMocTemplate: '' },
    });
    const journal = makeJournal({ folderNoteMode: true });

    // Cancel
    const cancelRun = manager.openPeriodicNote(moment(), journal);
    await waitMs();
    getModalButtons((Modal as any).lastOpened).cancel.click();
    expect(await cancelRun).toBeNull();
    expect(vault.getFolderPaths()).toEqual([]);
    expect(vault.getFilePaths()).toEqual([]);

    // Create -> creates folder note
    const createRun = manager.openPeriodicNote(moment(), journal);
    await waitMs();
    getModalButtons((Modal as any).lastOpened).create.click();
    const created = await createRun;
    expect(created?.path).toBe('Journal/Daily/2026-12-30/2026-12-30.md');
    expect(vault.getFilePaths()).toContain('Journal/Daily/Daily.base');

    // Arriving folder note while modal is open (fresh vault)
    const h2 = createHarness({
      folderNotes: { enabled: true, autoGenerateBaseMoc: false, baseMocTemplate: '' },
    });
    const arriveRun = h2.manager.openPeriodicNote(moment(), journal);
    await waitMs();
    const modal = (Modal as any).lastOpened;
    h2.vault.seedFolder('Journal/Daily/2026-12-30');
    const arrived = await h2.app.vault.create('Journal/Daily/2026-12-30/2026-12-30.md', 'Synced folder note');
    expect(await arriveRun).toBe(arrived);
    expect(modal.isOpen).toBe(false);
    expect(h2.vault.getContent('Journal/Daily/2026-12-30/2026-12-30.md')).toBe('Synced folder note');

    // Arriving flat note while folder-note mode is on -> still auto-closes and opens flat note untouched
    const h3 = createHarness({
      folderNotes: { enabled: true, autoGenerateBaseMoc: false, baseMocTemplate: '' },
    });
    const altArriveRun = h3.manager.openPeriodicNote(moment(), journal);
    await waitMs();
    const altModal = (Modal as any).lastOpened;
    h3.vault.seedFolder('Journal/Daily');
    const flatArrived = await h3.app.vault.create('Journal/Daily/2026-12-30.md', 'Synced flat note');
    expect(await altArriveRun).toBe(flatArrived);
    expect(altModal.isOpen).toBe(false);
    expect(h3.vault.getContent('Journal/Daily/2026-12-30.md')).toBe('Synced flat note');
  });

  test('subfolder date format: Cancel creates no subfolders or .base; Create creates nested note; arriving nested note auto-closes', async () => {
    const { vault, manager } = createHarness({
      folderNotes: { enabled: false, autoGenerateBaseMoc: true, baseMocTemplate: '' },
    });
    const journal = makeJournal({ format: 'YYYY/MM/YYYY-MM-DD' });

    // Cancel creates no subfolders at all
    const cancelRun = manager.openPeriodicNote(moment(), journal);
    await waitMs();
    getModalButtons((Modal as any).lastOpened).cancel.click();
    expect(await cancelRun).toBeNull();
    expect(vault.getFolderPaths()).toEqual([]);
    expect(vault.getFilePaths()).toEqual([]);

    // Create creates nested note and folders
    const createRun = manager.openPeriodicNote(moment(), journal);
    await waitMs();
    getModalButtons((Modal as any).lastOpened).create.click();
    const created = await createRun;
    expect(created?.path).toBe('Journal/Daily/2026/12/2026-12-30.md');
    expect(vault.getFilePaths()).toContain('Journal/Daily/Daily.base');

    // Arriving nested note auto-closes
    const h2 = createHarness({
      folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
    });
    const arriveRun = h2.manager.openPeriodicNote(moment(), journal);
    await waitMs();
    const modal = (Modal as any).lastOpened;
    h2.vault.seedFolder('Journal/Daily/2026/12');
    const arrived = await h2.app.vault.create('Journal/Daily/2026/12/2026-12-30.md', 'Synced nested note');
    expect(await arriveRun).toBe(arrived);
    expect(modal.isOpen).toBe(false);
    expect(h2.vault.getContent('Journal/Daily/2026/12/2026-12-30.md')).toBe('Synced nested note');
  });

  test('templates and Templater: Cancel and arriving note skip both; Create applies them cleanly', async () => {
    // Built-in template
    const h1 = createHarness({
      folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
    });
    h1.vault.seedFile('Templates/Daily.md', '# {{title}} ({{date}} {{time}})');
    const j1 = makeJournal({ templatePath: 'Templates/Daily.md' });

    const createRun = h1.manager.openPeriodicNote(moment(), j1);
    await waitMs();
    getModalButtons((Modal as any).lastOpened).create.click();
    const created = await createRun;
    expect(created?.path).toBe('Journal/Daily/2026-12-30.md');
    expect(h1.vault.getContent('Journal/Daily/2026-12-30.md')).toBe('# 2026-12-30 (2026-12-30 14:30)');

    // Templater
    const overwriteSpy = jest.fn(async () => {});
    const jumpSpy = jest.fn(async () => {});
    const templaterPlugin = {
      settings: { trigger_on_file_creation: true },
      templater: { overwrite_file_commands: overwriteSpy },
      editor_handler: { jump_to_next_cursor_location: jumpSpy },
    };
    const h2 = createHarness(
      { folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' } },
      { templaterPlugin }
    );
    h2.vault.seedFile('Templates/Daily.md', '<% tp.file.title %>');
    const j2 = makeJournal({ templatePath: 'Templates/Daily.md', useTemplater: true });

    // Cancel -> Templater NOT called
    const tpCancel = h2.manager.openPeriodicNote(moment(), j2);
    await waitMs();
    getModalButtons((Modal as any).lastOpened).cancel.click();
    expect(await tpCancel).toBeNull();
    expect(overwriteSpy).not.toHaveBeenCalled();

    // Arriving note while open -> Templater NOT called
    const tpArrive = h2.manager.openPeriodicNote(moment(), j2);
    await waitMs();
    h2.vault.seedFolder('Journal/Daily');
    const synced = await h2.app.vault.create('Journal/Daily/2026-12-30.md', 'Already written');
    expect(await tpArrive).toBe(synced);
    expect(overwriteSpy).not.toHaveBeenCalled();
    expect(jumpSpy).not.toHaveBeenCalled();

    // Create on fresh vault -> Templater IS called
    const h3 = createHarness(
      { folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' } },
      { templaterPlugin }
    );
    h3.vault.seedFile('Templates/Daily.md', '<% tp.file.title %>');
    const tpCreate = h3.manager.openPeriodicNote(moment(), j2);
    await waitMs();
    getModalButtons((Modal as any).lastOpened).create.click();
    await tpCreate;
    expect(overwriteSpy).toHaveBeenCalledTimes(1);
    expect(jumpSpy).toHaveBeenCalledTimes(1);
  });

  test('midnight boundary: question left open over midnight still targets the day when the action started', async () => {
    setSystemTime(new Date(2026, 11, 30, 23, 59, 55));
    const { vault, app, manager } = createHarness({
      folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
    });
    const journal = makeJournal();

    // Start at 23:59:55 on Dec 30
    const opening = manager.openPeriodicNote(moment(), journal);
    await waitMs();
    const modal = (Modal as any).lastOpened;
    expect((Modal as any).openCount).toBe(1);

    // Clock crosses midnight to Dec 31 00:00:05 while modal is still open
    setSystemTime(new Date(2026, 11, 31, 0, 0, 5));

    // Dec 31 arriving does NOT close Dec 30's modal
    vault.seedFolder('Journal/Daily');
    await app.vault.create('Journal/Daily/2026-12-31.md', 'New year eve');
    await waitMs();
    expect(modal.isOpen).toBe(true);

    // Tapping Create creates Dec 30 (the note the question started for) without asking again
    getModalButtons(modal).create.click();
    const created = await opening;
    expect(created?.path).toBe('Journal/Daily/2026-12-30.md');
    expect((Modal as any).openCount).toBe(1);

    // Also test Dec 30 arriving AFTER midnight while Dec 30's modal is still open
    setSystemTime(new Date(2026, 11, 30, 23, 59, 55));
    const h2 = createHarness({
      folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
    });
    const opening2 = h2.manager.openPeriodicNote(moment(), journal);
    await waitMs();
    const modal2 = (Modal as any).lastOpened;
    setSystemTime(new Date(2026, 11, 31, 0, 0, 5));
    h2.vault.seedFolder('Journal/Daily');
    const arrived30 = await h2.app.vault.create('Journal/Daily/2026-12-30.md', 'Late sync for Dec 30');
    expect(await opening2).toBe(arrived30);
    expect(modal2.isOpen).toBe(false);
  });

  test('two quick taps on mobile show only one question, create at most one note, and re-ask after cancel', async () => {
    const { vault, manager } = createHarness({
      folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
    });
    const journal = makeJournal();

    // Two quick taps -> Cancel
    const c1 = manager.openPeriodicNote(moment(), journal);
    const c2 = manager.openPeriodicNote(moment(), journal);
    await waitMs();
    expect((Modal as any).openCount).toBe(1);
    getModalButtons((Modal as any).lastOpened).cancel.click();
    expect(await Promise.all([c1, c2])).toEqual([null, null]);
    expect(vault.createCalls).toHaveLength(0);

    // Two quick taps after cancel -> asks once and creates one note
    const p1 = manager.openPeriodicNote(moment(), journal);
    const p2 = manager.openPeriodicNote(moment(), journal);
    await waitMs();
    expect((Modal as any).openCount).toBe(2);
    getModalButtons((Modal as any).lastOpened).create.click();

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1?.path).toBe('Journal/Daily/2026-12-30.md');
    expect(r2).toBe(r1);
    expect(vault.createCalls.filter((c) => c.path === 'Journal/Daily/2026-12-30.md')).toHaveLength(1);
  });

  test('two daily journals each follow the rule independently after the journal is picked', async () => {
    const personal = makeJournal({ id: 'personal', name: 'Personal', folder: 'Journal/Personal' });
    const work = makeJournal({ id: 'work', name: 'Work', folder: 'Journal/Work' });
    const { vault, commands } = createHarness({
      journals: [personal, work],
      folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
    });
    const existingPersonal = vault.seedFile('Journal/Personal/2026-12-30.md', 'Already synced personal');

    // Pick Personal (already exists) -> opens immediately without asking
    commands.get('open-today')!.callback();
    await waitMs();
    expect((Modal as any).openCount).toBe(0);
    const picker1 = (FuzzySuggestModal as any).lastOpened;
    expect(picker1).not.toBeNull();
    picker1.onChooseItem(personal);
    await waitMs();
    expect((Modal as any).openCount).toBe(0);
    expect(vault.openedFiles.at(-1)).toBe(existingPersonal);

    // Pick Work (missing) -> asks before creating
    commands.get('open-today')!.callback();
    await waitMs();
    const picker2 = (FuzzySuggestModal as any).lastOpened;
    picker2.onChooseItem(work);
    await waitMs();
    expect((Modal as any).openCount).toBe(1);
    expect(getModalTitle((Modal as any).lastOpened)).toBe("Create today's note?");
    getModalButtons((Modal as any).lastOpened).create.click();
    await waitMs();
    expect(vault.openedFiles.at(-1)?.path).toBe('Journal/Work/2026-12-30.md');
  });

  test('existing saved settings without the new key default to on, and SettingsTab shows the toggle', async () => {
    // 1. Saved data.json from 0.2.1 (missing confirmCreateTodayOnMobile) loads with it ON
    const vault = new FakeVault();
    const plugin: any = new (DailyNotesNGPlugin as any)();
    plugin.app = vault.createApp();
    plugin.loadData = async () => ({
      calendar: { confirmBeforeCreate: false },
      journals: [makeJournal()],
    });
    plugin.saveData = async () => {};
    await plugin.loadSettings();
    expect(plugin.settings.confirmCreateTodayOnMobile).toBe(true);

    // 2. SettingsTab renders the toggle with the exact name and saves changes
    const domEnv = installObsidianDom();
    try {
      const saveSpy = jest.fn().mockResolvedValue(undefined);
      const tabPlugin: any = {
        settings: cloneSettings(),
        journalResolver: { resolveFolder: (j: { folder: string }) => j.folder },
        saveSettings: saveSpy,
        debug: { setEnabled: () => {}, setConsoleOutput: () => {}, setCategories: () => {}, clear: async () => {} },
      };
      const tabApp: any = { vault: { getMarkdownFiles: () => [] } };
      const tab = new DailyNotesNGSettingsTab(tabApp, tabPlugin);
      tab.display();

      const items = Array.from(tab.containerEl.querySelectorAll('.setting-item'));
      const settingItem = items.find(
        (el: any) => el.querySelector('.setting-item-name')?.textContent?.trim() === "Ask before creating today's note on phones"
      ) as HTMLElement | undefined;
      expect(settingItem).toBeDefined();
      const desc = settingItem!.querySelector('.setting-item-description')?.textContent?.trim() ?? '';
      expect(desc.length).toBeGreaterThan(10);

      const toggle = settingItem!.querySelector('.checkbox-container') as HTMLElement;
      expect(toggle.classList.contains('is-enabled')).toBe(true);
      toggle.click();
      await waitMs();
      expect(tabPlugin.settings.confirmCreateTodayOnMobile).toBe(false);
      expect(saveSpy).toHaveBeenCalled();
    } finally {
      domEnv.teardown();
    }
  });
});
