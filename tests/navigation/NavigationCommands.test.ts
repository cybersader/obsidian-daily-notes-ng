import { describe, test, expect, beforeEach, afterEach, jest, setSystemTime } from 'bun:test';
import { FuzzySuggestModal, Notice } from 'obsidian';
import { DEFAULT_JOURNALS, DEFAULT_SETTINGS } from '../../src/constants';
import { NavigationCommands } from '../../src/navigation/NavigationCommands';
import { PeriodicNoteManager } from '../../src/periodic/PeriodicNoteManager';
import { JournalResolver } from '../../src/identity/JournalResolver';
import { TemplateEngine } from '../../src/templates/TemplateEngine';
import { TemplaterBridge } from '../../src/templates/TemplaterBridge';
import type { DailyNotesNGSettings, JournalDefinition } from '../../src/settings/types';
import { FakeVault } from '../helpers/fakeVault';

interface RegisteredCommand {
  id: string;
  name: string;
  callback: () => void;
}

function createNavHarness(journals: JournalDefinition[]) {
  const vault = new FakeVault();
  const app = vault.createApp();
  const settings: DailyNotesNGSettings = {
    ...DEFAULT_SETTINGS,
    folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
    identity: { ...DEFAULT_SETTINGS.identity, noteUuidAutoGenerate: false },
    journals,
  };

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
  const periodicManager = new PeriodicNoteManager(
    app,
    settings,
    journalResolver,
    userRegistry,
    noteUuidService,
    templateEngine,
    templaterBridge,
    debug
  );

  const commands = new Map<string, RegisteredCommand>();
  const plugin = {
    app,
    settings,
    journalResolver,
    userRegistry,
    periodicManager,
    debug,
    addCommand: (cmd: RegisteredCommand) => {
      commands.set(cmd.id, cmd);
    },
  } as any;

  const nav = new NavigationCommands(plugin);
  nav.registerCommands();

  return { vault, app, settings, commands, periodicManager, journalResolver };
}

async function flushAsync() {
  await new Promise((resolve) => setTimeout(resolve, 10));
}

describe('NavigationCommands', () => {
  beforeEach(() => {
    (Notice as any).history = [];
    (FuzzySuggestModal as any).lastOpened = null;
  });

  afterEach(() => {
    setSystemTime();
  });

  test('registers open-today plus prev/next commands for all five periodicities', () => {
    const { commands } = createNavHarness(DEFAULT_JOURNALS.map((j) => ({ ...j })));

    expect(commands.has('open-today')).toBe(true);
    for (const p of ['daily', 'weekly', 'monthly', 'quarterly', 'yearly']) {
      expect(commands.has(`open-prev-${p}`)).toBe(true);
      expect(commands.has(`open-next-${p}`)).toBe(true);
    }
  });

  test('navigates to previous and next daily note relative to the active note across year end', async () => {
    const dailyJournal = { ...DEFAULT_JOURNALS.find((j) => j.periodicity === 'daily')!, enabled: true };
    const { vault, commands } = createNavHarness([dailyJournal]);

    const dec31 = vault.seedFile('Journal/Daily/2025-12-31.md', 'Year end note');
    const jan1 = vault.seedFile('Journal/Daily/2026-01-01.md', 'New year note');
    vault.setActiveFile(dec31);

    commands.get('open-next-daily')!.callback();
    await flushAsync();
    expect(vault.openedFiles.at(-1)?.path).toBe('Journal/Daily/2026-01-01.md');
    expect(vault.getContent('Journal/Daily/2026-01-01.md')).toBe('New year note');

    // Active file is now Jan 1; navigating previous returns to Dec 31 without overwriting it
    expect(vault.openedFiles.at(-1)).toBe(jan1);
    commands.get('open-prev-daily')!.callback();
    await flushAsync();
    expect(vault.openedFiles.at(-1)?.path).toBe('Journal/Daily/2025-12-31.md');
    expect(vault.getContent('Journal/Daily/2025-12-31.md')).toBe('Year end note');
  });

  test('navigates to previous/next weekly note from a historical weekly note without jumping to current year', async () => {
    setSystemTime(new Date(2026, 2, 24, 12, 0, 0));
    const weeklyJournal = { ...DEFAULT_JOURNALS.find((j) => j.periodicity === 'weekly')!, enabled: true };
    const { vault, commands } = createNavHarness([weeklyJournal]);

    const weekFile = vault.seedFile('Journal/Weekly/2021-W01.md', 'First week of 2021');
    vault.setActiveFile(weekFile);

    commands.get('open-prev-weekly')!.callback();
    await flushAsync();
    expect(vault.openedFiles.at(-1)?.path).toBe('Journal/Weekly/2020-W53.md');

    vault.setActiveFile(weekFile);
    commands.get('open-next-weekly')!.callback();
    await flushAsync();
    expect(vault.openedFiles.at(-1)?.path).toBe('Journal/Weekly/2021-W02.md');
  });

  test('navigates within a folder-note journal using the active note basename', async () => {
    const dailyJournal = {
      ...DEFAULT_JOURNALS.find((j) => j.periodicity === 'daily')!,
      enabled: true,
      folderNoteMode: true,
    };
    const { vault, commands } = createNavHarness([dailyJournal]);

    const active = vault.seedFile('Journal/Daily/2024-02-28/2024-02-28.md', 'Before leap day');
    vault.setActiveFile(active);

    commands.get('open-next-daily')!.callback();
    await flushAsync();
    expect(vault.openedFiles.at(-1)?.path).toBe('Journal/Daily/2024-02-29/2024-02-29.md');
  });

  test('falls back to today when active file is outside any matching journal', async () => {
    setSystemTime(new Date(2026, 2, 24, 12, 0, 0));
    const dailyJournal = { ...DEFAULT_JOURNALS.find((j) => j.periodicity === 'daily')!, enabled: true };
    const { vault, commands } = createNavHarness([dailyJournal]);

    const randomNote = vault.seedFile('Notes/Scratch.md', 'Not a daily note');
    vault.setActiveFile(randomNote);

    commands.get('open-prev-daily')!.callback();
    await flushAsync();
    expect(vault.openedFiles.at(-1)?.path).toBe('Journal/Daily/2026-03-23.md');
  });

  test('opens journal picker when multiple journals match the periodicity', async () => {
    setSystemTime(new Date(2026, 2, 24, 12, 0, 0));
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
    const { vault, commands } = createNavHarness([j1, j2]);

    commands.get('open-today')!.callback();
    await flushAsync();

    const modal = (FuzzySuggestModal as any).lastOpened;
    expect(modal).not.toBeNull();
    expect(modal.getItems()).toEqual([j1, j2]);

    modal.onChooseItem(j2);
    await flushAsync();
    expect(vault.openedFiles.at(-1)?.path).toBe('Journal/Work/2026-03-24.md');
    expect(vault.getContent('Journal/Personal/2026-03-24.md')).toBeUndefined();
  });

  test('shows a Notice and creates no files when all journals for a periodicity are disabled', async () => {
    const disabledDaily = {
      ...DEFAULT_JOURNALS.find((j) => j.periodicity === 'daily')!,
      enabled: false,
    };
    const { vault, commands } = createNavHarness([disabledDaily]);

    commands.get('open-today')!.callback();
    await flushAsync();

    expect(vault.createCalls).toHaveLength(0);
    expect((Notice as any).history).toHaveLength(1);
    expect((Notice as any).history[0].message).toContain('disabled');
  });

  describe('subfolder date formats', () => {
    test('navigates next and previous across Dec 31 to Jan 1 in flat mode', async () => {
      setSystemTime(new Date(2026, 5, 15, 12, 0, 0));
      const dailyJournal: JournalDefinition = {
        ...DEFAULT_JOURNALS.find((j) => j.periodicity === 'daily')!,
        folder: 'Journal/Daily',
        format: 'YYYY/MM/YYYY-MM-DD',
        folderNoteMode: false,
        enabled: true,
      };
      const { vault, commands } = createNavHarness([dailyJournal]);

      const dec31 = vault.seedFile('Journal/Daily/2025/12/2025-12-31.md', 'Year end flat');
      vault.setActiveFile(dec31);

      commands.get('open-next-daily')!.callback();
      await flushAsync();
      expect(vault.openedFiles.at(-1)?.path).toBe('Journal/Daily/2026/01/2026-01-01.md');

      commands.get('open-prev-daily')!.callback();
      await flushAsync();
      expect(vault.openedFiles.at(-1)?.path).toBe('Journal/Daily/2025/12/2025-12-31.md');
      expect(vault.getContent('Journal/Daily/2025/12/2025-12-31.md')).toBe('Year end flat');
    });

    test('navigates next and previous across Dec 31 to Jan 1 in folder-note mode', async () => {
      setSystemTime(new Date(2026, 5, 15, 12, 0, 0));
      const dailyJournal: JournalDefinition = {
        ...DEFAULT_JOURNALS.find((j) => j.periodicity === 'daily')!,
        folder: 'Journal/Daily',
        format: 'YYYY/MM/YYYY-MM-DD',
        folderNoteMode: true,
        enabled: true,
      };
      const { vault, commands } = createNavHarness([dailyJournal]);

      const dec31 = vault.seedFile(
        'Journal/Daily/2025/12/2025-12-31/2025-12-31.md',
        'Year end folder-note'
      );
      vault.setActiveFile(dec31);

      commands.get('open-next-daily')!.callback();
      await flushAsync();
      expect(vault.openedFiles.at(-1)?.path).toBe('Journal/Daily/2026/01/2026-01-01/2026-01-01.md');

      commands.get('open-prev-daily')!.callback();
      await flushAsync();
      expect(vault.openedFiles.at(-1)?.path).toBe('Journal/Daily/2025/12/2025-12-31/2025-12-31.md');
      expect(vault.getContent('Journal/Daily/2025/12/2025-12-31/2025-12-31.md')).toBe(
        'Year end folder-note'
      );
    });

    test('preserves the year when navigating YYYY/[M]MM across the same month in two years', async () => {
      setSystemTime(new Date(2026, 7, 15, 12, 0, 0));
      const monthlyJournal: JournalDefinition = {
        ...DEFAULT_JOURNALS.find((j) => j.periodicity === 'monthly')!,
        folder: 'Journal/Monthly',
        format: 'YYYY/[M]MM',
        folderNoteMode: false,
        enabled: true,
      };
      const { vault, commands } = createNavHarness([monthlyJournal]);

      const mar2024 = vault.seedFile('Journal/Monthly/2024/M03.md', 'March 2024');
      vault.seedFile('Journal/Monthly/2026/M03.md', 'March 2026');
      vault.setActiveFile(mar2024);

      commands.get('open-next-monthly')!.callback();
      await flushAsync();
      expect(vault.openedFiles.at(-1)?.path).toBe('Journal/Monthly/2024/M04.md');

      vault.setActiveFile(mar2024);
      commands.get('open-prev-monthly')!.callback();
      await flushAsync();
      expect(vault.openedFiles.at(-1)?.path).toBe('Journal/Monthly/2024/M02.md');
    });

    test('navigates formats with bracketed literal text containing a slash', async () => {
      setSystemTime(new Date(2026, 5, 15, 12, 0, 0));
      const dailyJournal: JournalDefinition = {
        ...DEFAULT_JOURNALS.find((j) => j.periodicity === 'daily')!,
        folder: 'Journal',
        format: 'YYYY/[archive/daily]/YYYY-MM-DD',
        folderNoteMode: false,
        enabled: true,
      };
      const { vault, commands } = createNavHarness([dailyJournal]);

      const dec31 = vault.seedFile('Journal/2025/archive/daily/2025-12-31.md', 'Archived day');
      vault.setActiveFile(dec31);

      commands.get('open-next-daily')!.callback();
      await flushAsync();
      expect(vault.openedFiles.at(-1)?.path).toBe('Journal/2026/archive/daily/2026-01-01.md');
    });

    test('treats an unrelated note inside a month folder as non-periodic and falls back to today', async () => {
      setSystemTime(new Date(2026, 5, 15, 12, 0, 0));
      const dailyJournal: JournalDefinition = {
        ...DEFAULT_JOURNALS.find((j) => j.periodicity === 'daily')!,
        folder: 'Journal/Daily',
        format: 'YYYY/MM/YYYY-MM-DD',
        folderNoteMode: false,
        enabled: true,
      };
      const { vault, commands } = createNavHarness([dailyJournal]);

      const unrelated = vault.seedFile('Journal/Daily/2025/12/meeting-notes.md', 'Not periodic');
      vault.setActiveFile(unrelated);

      commands.get('open-prev-daily')!.callback();
      await flushAsync();
      expect(vault.openedFiles.at(-1)?.path).toBe('Journal/Daily/2026/06/2026-06-14.md');
    });
  });
});
