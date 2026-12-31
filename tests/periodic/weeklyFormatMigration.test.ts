import { describe, test, expect, beforeEach, afterEach, jest, setSystemTime } from 'bun:test';
import { Modal, Notice, moment } from 'obsidian';
import { DEFAULT_JOURNALS, DEFAULT_SETTINGS, migratePeriodicToJournals } from '../../src/constants';
import { JournalResolver } from '../../src/identity/JournalResolver';
import { NavigationCommands } from '../../src/navigation/NavigationCommands';
import { PeriodicNoteManager, type PeriodicNoteManagerOptions } from '../../src/periodic/PeriodicNoteManager';
import {
  OLD_WEEKLY_FORMAT,
  NEW_WEEKLY_FORMAT,
  needsWeeklyFormatOffer,
  shouldShowWeeklyFormatNotice,
  acceptWeeklyFormatUpgrade,
  dismissWeeklyFormatNotice,
  usesLegacyWeeklyLookup,
  getLegacyWeeklyFilenames,
  getPossibleIsoWeeksForWeeklyFilename,
  formatIsoWeekRange,
  showWeeklyFormatOfferNotice,
} from '../../src/periodic/legacyWeekly';
import { TemplateEngine } from '../../src/templates/TemplateEngine';
import { TemplaterBridge } from '../../src/templates/TemplaterBridge';
import type { DailyNotesNGSettings, JournalDefinition } from '../../src/settings/types';
import { deepMerge } from '../../src/utils/deepMerge';
import { FakeVault, type FakeVaultOptions } from '../helpers/fakeVault';

function cloneSettings(overrides?: Partial<DailyNotesNGSettings>): DailyNotesNGSettings {
  return {
    ...DEFAULT_SETTINGS,
    calendar: { ...DEFAULT_SETTINGS.calendar },
    templates: { ...DEFAULT_SETTINGS.templates },
    rollover: { ...DEFAULT_SETTINGS.rollover },
    frontmatter: { ...DEFAULT_SETTINGS.frontmatter },
    nlp: { ...DEFAULT_SETTINGS.nlp },
    navigation: { ...DEFAULT_SETTINGS.navigation },
    folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
    identity: {
      ...DEFAULT_SETTINGS.identity,
      noteUuidAutoGenerate: false,
      deviceUserMappings: [...DEFAULT_SETTINGS.identity.deviceUserMappings],
      typeConfig: { ...DEFAULT_SETTINGS.identity.typeConfig },
    },
    debug: { ...DEFAULT_SETTINGS.debug, categories: { ...DEFAULT_SETTINGS.debug.categories } },
    journals: DEFAULT_JOURNALS.map((j) => ({ ...j })),
    ...overrides,
  };
}

function makeWeeklyJournal(overrides?: Partial<JournalDefinition>): JournalDefinition {
  return {
    id: 'weekly-1',
    name: 'Weekly',
    periodicity: 'weekly',
    folder: 'Journal/Weekly',
    format: NEW_WEEKLY_FORMAT,
    templatePath: '',
    scope: 'global',
    enabled: true,
    ...overrides,
  };
}

function snapshotFiles(vault: FakeVault): Map<string, string> {
  const snap = new Map<string, string>();
  for (const [path, entry] of vault.files.entries()) {
    snap.set(path, entry.content);
  }
  return snap;
}

function assertExistingFilesUntouched(vault: FakeVault, snapshot: Map<string, string>): void {
  for (const [path, content] of snapshot.entries()) {
    expect(vault.files.has(path)).toBe(true);
    expect(vault.getContent(path)).toBe(content);
  }
  expect(vault.modifyCalls).toHaveLength(0);
}

function createHarness(
  settingsOverrides?: Partial<DailyNotesNGSettings>,
  managerOptions?: PeriodicNoteManagerOptions,
  vaultOptions?: FakeVaultOptions,
  existingVault?: FakeVault
) {
  const vault = existingVault ?? new FakeVault(vaultOptions);
  const app = vault.createApp();
  const settings = cloneSettings(settingsOverrides);

  const userRegistry = {
    getCurrentUser: jest.fn().mockReturnValue(null),
    getCreatorValue: jest.fn().mockReturnValue(null),
  } as any;
  const personNoteService = {
    getPreferences: jest.fn().mockReturnValue({ displayName: 'Alice', timezone: null, periodicOverrides: null }),
  } as any;
  const groupRegistry = { resolveGroupToPersons: jest.fn().mockReturnValue([]) } as any;
  const noteUuidService = { generateUuid: jest.fn().mockReturnValue('uuid-1') } as any;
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

  let savedJson: string | null = null;
  const saveSettings = jest.fn(async () => {
    savedJson = JSON.stringify(settings);
  });

  const manager = new PeriodicNoteManager(
    app,
    settings,
    journalResolver,
    userRegistry,
    noteUuidService,
    templateEngine,
    templaterBridge,
    debug,
    { saveSettings, ...managerOptions }
  );

  return {
    vault,
    app,
    settings,
    manager,
    journalResolver,
    saveSettings,
    getSavedJson: () => savedJson,
    debug,
    userRegistry,
  };
}

function notePath(name: string, folderNoteMode: boolean): string {
  return folderNoteMode ? `Journal/Weekly/${name}/${name}.md` : `Journal/Weekly/${name}.md`;
}

describe('weekly format upgrade offer and legacy note handling', () => {
  beforeEach(() => {
    moment.locale('en');
    (Notice as any).history = [];
    (Modal as any).lastOpened = null;
  });

  afterEach(() => {
    moment.locale('en');
    setSystemTime();
  });

  describe('calendar facts and helpers', () => {
    test('detects legacy names across all seven days of an ISO week in en, and none in en-gb', () => {
      // Real calendar: Mon 2024-12-23 through Sun 2024-12-29 is ISO week 2024-W52.
      // In US English, Mon..Sat give 2024-W52 while Sun Dec 29 gives 2025-W52.
      moment.locale('en');
      expect(getLegacyWeeklyFilenames(moment('2024-12-23', 'YYYY-MM-DD', true))).toEqual(['2025-W52']);
      expect(getLegacyWeeklyFilenames(moment('2024-12-29', 'YYYY-MM-DD', true))).toEqual(['2025-W52']);
      // Real calendar: Mon 2026-12-28 through Sun 2027-01-03 is ISO week 2026-W53.
      expect(getLegacyWeeklyFilenames(moment('2026-12-28', 'YYYY-MM-DD', true))).toEqual(['2027-W53']);
      // Real calendar: Mon 2021-12-27 through Sun 2022-01-02 is ISO week 2021-W52.
      expect(getLegacyWeeklyFilenames(moment('2021-12-27', 'YYYY-MM-DD', true))).toEqual(['2022-W52']);

      // In en-gb (Monday-start), gggg === GGGG on every day.
      moment.locale('en-gb');
      expect(getLegacyWeeklyFilenames(moment('2024-12-23', 'YYYY-MM-DD', true))).toEqual([]);
      expect(getLegacyWeeklyFilenames(moment('2026-12-28', 'YYYY-MM-DD', true))).toEqual([]);
      expect(getLegacyWeeklyFilenames(moment('2021-12-27', 'YYYY-MM-DD', true))).toEqual([]);
    });

    test('distinguishes safe old names from ambiguous names in en vs en-gb', () => {
      moment.locale('en');
      // 2027 has 52 ISO weeks, so 2027-W53 can only mean 2026-W53 (week of Dec 28, 2026).
      expect(getPossibleIsoWeeksForWeeklyFilename('2027-W53')).toEqual(['2026-W53']);
      // 2022-W52 could be 2021-W52 (Dec 27, 2021) or 2022-W52 (Dec 26, 2022).
      expect(getPossibleIsoWeeksForWeeklyFilename('2022-W52')).toEqual(['2021-W52', '2022-W52']);
      // 2025-W52 could be 2024-W52 (Dec 23, 2024) or 2025-W52 (Dec 22, 2025).
      expect(getPossibleIsoWeeksForWeeklyFilename('2025-W52')).toEqual(['2024-W52', '2025-W52']);
      // Mid-year week is unambiguous.
      expect(getPossibleIsoWeeksForWeeklyFilename('2026-W30')).toEqual(['2026-W30']);

      moment.locale('en-gb');
      expect(getPossibleIsoWeeksForWeeklyFilename('2022-W52')).toEqual(['2022-W52']);
      expect(getPossibleIsoWeeksForWeeklyFilename('2025-W52')).toEqual(['2025-W52']);
      expect(getPossibleIsoWeeksForWeeklyFilename('2027-W53')).toEqual([]);
    });

    test('formats readable date ranges for ISO weeks without middle dots', () => {
      expect(formatIsoWeekRange('2021-W52')).toBe('Dec 27, 2021 to Jan 2, 2022');
      expect(formatIsoWeekRange('2022-W52')).toBe('Dec 26, 2022 to Jan 1, 2023');
      expect(formatIsoWeekRange('2024-W52')).toBe('Dec 23 to Dec 29, 2024');
      expect(formatIsoWeekRange('2026-W53')).toBe('Dec 28, 2026 to Jan 3, 2027');
    });
  });

  describe('offer eligibility, accept, dismiss, manual edits, and periodic migration', () => {
    test('offers the upgrade only for weekly journals whose saved format is exactly gggg-[W]WW', () => {
      expect(needsWeeklyFormatOffer(makeWeeklyJournal({ format: OLD_WEEKLY_FORMAT }))).toBe(true);
      expect(needsWeeklyFormatOffer(makeWeeklyJournal({ format: NEW_WEEKLY_FORMAT }))).toBe(false);
      expect(needsWeeklyFormatOffer(makeWeeklyJournal({ format: 'gggg-[W]ww' }))).toBe(false);
      expect(needsWeeklyFormatOffer(makeWeeklyJournal({ format: 'YYYY/gggg-[W]WW' }))).toBe(false);
      expect(
        needsWeeklyFormatOffer({
          ...makeWeeklyJournal({ format: OLD_WEEKLY_FORMAT }),
          periodicity: 'daily',
        })
      ).toBe(false);
      // Fresh default settings already use GGGG-[W]WW and never show the notice.
      expect(shouldShowWeeklyFormatNotice(cloneSettings())).toBe(false);
    });

    test('migratePeriodicToJournals keeps gggg-[W]WW so upgrading users get the offer without auto-changing anything', () => {
      const migrated = migratePeriodicToJournals(
        {
          daily: { enabled: true, folder: 'Journal/Daily', format: 'YYYY-MM-DD', templatePath: '' },
          weekly: { enabled: true, folder: 'Journal/Weekly', format: OLD_WEEKLY_FORMAT, templatePath: '' },
          monthly: { enabled: false, folder: 'Journal/Monthly', format: 'YYYY-MM', templatePath: '' },
          quarterly: { enabled: false, folder: 'Journal/Quarterly', format: 'YYYY-[Q]Q', templatePath: '' },
          yearly: { enabled: false, folder: 'Journal/Yearly', format: 'YYYY', templatePath: '' },
        },
        [
          {
            personNotePath: 'People/Alice.md',
            personDisplayName: 'Alice',
            overrides: {
              weekly: { folder: 'Journal/Alice/Weekly' },
            },
          },
        ]
      );

      const weeklyJournals = migrated.filter((j) => j.periodicity === 'weekly');
      expect(weeklyJournals).toHaveLength(2);
      for (const j of weeklyJournals) {
        expect(j.format).toBe(OLD_WEEKLY_FORMAT);
        expect(j.hasLegacyWeeklyNotes).toBeUndefined();
        expect(needsWeeklyFormatOffer(j)).toBe(true);
      }

      const settings = cloneSettings({ journals: migrated });
      expect(shouldShowWeeklyFormatNotice(settings)).toBe(true);
    });

    test('accepting saves GGGG-[W]WW and the legacy marker without touching any vault file', () => {
      const journal = makeWeeklyJournal({ format: OLD_WEEKLY_FORMAT });
      const { vault } = createHarness({ journals: [journal] });
      vault.seedFile('Journal/Weekly/2027-W53.md', 'Existing year-end notes');
      const snap = snapshotFiles(vault);

      expect(acceptWeeklyFormatUpgrade(journal)).toBe(true);
      expect(journal.format).toBe(NEW_WEEKLY_FORMAT);
      expect(journal.hasLegacyWeeklyNotes).toBe(true);
      expect(needsWeeklyFormatOffer(journal)).toBe(false);
      expect(usesLegacyWeeklyLookup(journal)).toBe(true);
      assertExistingFilesUntouched(vault, snap);
    });

    test('shows one dismissible notice and remembers dismissal across settings reload', async () => {
      const j1 = makeWeeklyJournal({ id: 'w1', format: OLD_WEEKLY_FORMAT });
      const j2 = makeWeeklyJournal({ id: 'w2', name: 'Work weekly', format: OLD_WEEKLY_FORMAT });
      const { settings, saveSettings, getSavedJson } = createHarness({ journals: [j1, j2] });

      let openedSettings = false;
      const notice = showWeeklyFormatOfferNotice(settings, saveSettings, () => {
        openedSettings = true;
      });
      expect(notice).not.toBeNull();
      expect((Notice as any).history).toHaveLength(1);
      expect((Notice as any).history[0].timeout).toBe(0);

      const frag = (Notice as any).history[0].message;
      const text = frag.getAllText();
      expect(text).not.toContain('\u00B7');
      expect(text.toLowerCase()).toContain('settings');

      const buttons = frag.findButtons();
      const openBtn = buttons.find((b: any) => b.textContent === 'Open settings');
      const dismissBtn = buttons.find((b: any) => b.textContent === 'Dismiss');
      expect(openBtn).toBeDefined();
      expect(dismissBtn).toBeDefined();

      // Open settings button calls callback and leaves format unchanged
      openBtn.click();
      expect(openedSettings).toBe(true);
      expect(j1.format).toBe(OLD_WEEKLY_FORMAT);
      expect(j2.format).toBe(OLD_WEEKLY_FORMAT);

      // Dismiss persists and hides the notice
      dismissBtn.click();
      await Promise.resolve();
      expect(settings.weeklyFormatNoticeDismissed).toBe(true);
      expect(saveSettings).toHaveBeenCalledTimes(1);
      expect((notice as any).hidden).toBe(true);

      // Reload settings from persisted JSON: notice does not show again, but card offer still applies
      const reloaded = deepMerge(DEFAULT_SETTINGS, JSON.parse(getSavedJson()!));
      expect(shouldShowWeeklyFormatNotice(reloaded)).toBe(false);
      expect(showWeeklyFormatOfferNotice(reloaded, saveSettings, () => {})).toBeNull();
      expect(needsWeeklyFormatOffer(reloaded.journals[0])).toBe(true);
    });

    test('manual format or periodicity edits disable legacy lookup and update offer eligibility', () => {
      const journal = makeWeeklyJournal({ format: OLD_WEEKLY_FORMAT });
      acceptWeeklyFormatUpgrade(journal);
      expect(usesLegacyWeeklyLookup(journal)).toBe(true);

      // Changing format by hand to US weeks disables legacy lookup
      journal.format = 'gggg-[W]ww';
      expect(usesLegacyWeeklyLookup(journal)).toBe(false);
      expect(needsWeeklyFormatOffer(journal)).toBe(false);

      // Changing back to gggg-[W]WW re-enables the offer and keeps legacy lookup off
      journal.format = OLD_WEEKLY_FORMAT;
      expect(usesLegacyWeeklyLookup(journal)).toBe(false);
      expect(needsWeeklyFormatOffer(journal)).toBe(true);

      // Changing periodicity away from weekly disables both
      journal.periodicity = 'monthly';
      expect(usesLegacyWeeklyLookup(journal)).toBe(false);
      expect(needsWeeklyFormatOffer(journal)).toBe(false);
    });
  });

  describe.each([
    { label: 'flat mode', folderNoteMode: false },
    { label: 'folder-note mode', folderNoteMode: true },
  ])('marked weekly journal lookup ($label)', ({ folderNoteMode }) => {
    test('opens safe old-named note 2027-W53 for week of Dec 28, 2026 in en without asking or creating a new file', async () => {
      moment.locale('en');
      const journal = makeWeeklyJournal({ hasLegacyWeeklyNotes: true });
      const askWeeklyNoteOwner = jest.fn();
      const { vault, manager } = createHarness(
        {
          journals: [journal],
          folderNotes: { enabled: folderNoteMode, autoGenerateBaseMoc: false, baseMocTemplate: '' },
        },
        { askWeeklyNoteOwner }
      );

      const oldPath = notePath('2027-W53', folderNoteMode);
      vault.seedFile(oldPath, 'Notes from week of Dec 28, 2026');
      const snap = snapshotFiles(vault);

      const dec29 = moment('2026-12-29', 'YYYY-MM-DD', true);
      expect(manager.getExistingNote(dec29, journal)?.path).toBe(oldPath);

      const opened = await manager.openPeriodicNote(dec29, journal);
      expect(opened?.path).toBe(oldPath);
      expect(askWeeklyNoteOwner).not.toHaveBeenCalled();
      expect(vault.createCalls).toHaveLength(0);
      assertExistingFilesUntouched(vault, snap);
    });

    test('still finds older notes after Obsidian changes language', async () => {
      moment.locale('en');
      const journal = makeWeeklyJournal({ format: OLD_WEEKLY_FORMAT });
      expect(acceptWeeklyFormatUpgrade(journal)).toBe(true);
      journal.legacyWeeklyResolutions = { '2022-W52': '2021-W52' };
      const ask = jest.fn();
      const { vault, manager } = createHarness({ journals: [journal] }, { askWeeklyNoteOwner: ask });
      vault.seedFile('Journal/Weekly/2027-W53.md', 'this week');
      vault.seedFile('Journal/Weekly/2022-W52.md', 'last week of 2021');
      const before = snapshotFiles(vault);

      moment.locale('en-gb');
      const safe = await manager.openPeriodicNote(moment('2026-12-29', 'YYYY-MM-DD', true), journal);
      const answered = await manager.openPeriodicNote(moment('2021-12-29', 'YYYY-MM-DD', true), journal);

      expect(safe?.path).toBe('Journal/Weekly/2027-W53.md');
      expect(answered?.path).toBe('Journal/Weekly/2022-W52.md');
      expect(ask).not.toHaveBeenCalled();
      expect(vault.createCalls).toHaveLength(0);
      assertExistingFilesUntouched(vault, before);
    });

    test('next and previous start from the week the person chose', () => {
      moment.locale('en');
      const journal = makeWeeklyJournal({
        hasLegacyWeeklyNotes: true,
        legacyWeekLocale: 'en',
        legacyWeeklyResolutions: { '2022-W52': '2021-W52' },
      });
      const { vault, app, settings, journalResolver, debug } = createHarness({ journals: [journal] });
      vault.activeFile = vault.seedFile('Journal/Weekly/2022-W52.md', 'last week of 2021');
      const openPeriodicNote = jest.fn();
      const nav = new NavigationCommands({ app, settings, journalResolver, debug, periodicManager: { openPeriodicNote } } as any);

      (nav as any).openRelative('weekly', 1);
      (nav as any).openRelative('weekly', -1);

      const opened = openPeriodicNote.mock.calls.map((c: any[]) => c[0].format('YYYY-MM-DD'));
      expect(opened).toEqual(['2022-01-03', '2021-12-20']);
    });

    test('next and previous from safe old-named note 2027-W53 navigate from Dec 28, 2026', async () => {
      moment.locale('en');
      setSystemTime(new Date(2025, 5, 15, 12, 0, 0));
      const journal = makeWeeklyJournal({ hasLegacyWeeklyNotes: true });
      const { vault, app, settings, manager, journalResolver, userRegistry, debug } = createHarness({
        journals: [journal],
        folderNotes: { enabled: folderNoteMode, autoGenerateBaseMoc: false, baseMocTemplate: '' },
      });

      const oldPath = notePath('2027-W53', folderNoteMode);
      const prevPath = notePath('2026-W52', folderNoteMode);
      const nextPath = notePath('2027-W01', folderNoteMode);
      const file2027 = vault.seedFile(oldPath, 'Week of Dec 28, 2026');
      vault.seedFile(prevPath, 'Week of Dec 21, 2026');
      vault.seedFile(nextPath, 'Week of Jan 4, 2027');
      const snap = snapshotFiles(vault);

      // Keep 2026-W52 unambiguously confirmed so opening previous does not prompt
      journal.legacyWeeklyResolutions = { '2026-W52': '2026-W52' };

      const commands = new Map<string, { callback: () => void }>();
      const plugin = {
        app,
        settings,
        journalResolver,
        userRegistry,
        periodicManager: manager,
        debug,
        addCommand: (cmd: any) => commands.set(cmd.id, cmd),
      } as any;
      new NavigationCommands(plugin).registerCommands();

      vault.setActiveFile(file2027);
      commands.get('open-next-weekly')!.callback();
      await new Promise((r) => setTimeout(r, 10));
      expect(vault.openedFiles.at(-1)?.path).toBe(nextPath);

      vault.setActiveFile(file2027);
      commands.get('open-prev-weekly')!.callback();
      await new Promise((r) => setTimeout(r, 10));
      expect(vault.openedFiles.at(-1)?.path).toBe(prevPath);

      expect(manager.getAllNotes(journal).map((f) => f.path)).toContain(oldPath);
      assertExistingFilesUntouched(vault, snap);
    });

    test('checks all seven days of a week: opening Mon Dec 23, 2024 finds Sun-named 2025-W52 and asks once', async () => {
      moment.locale('en');
      const journal = makeWeeklyJournal({ hasLegacyWeeklyNotes: true });
      const askWeeklyNoteOwner = jest.fn(async (req) => {
        expect(req.requestedWeek).toBe('2024-W52');
        expect(req.otherWeek).toBe('2025-W52');
        expect(req.requestedLabel).toBe('Dec 23 to Dec 29, 2024');
        expect(req.otherLabel).toBe('Dec 22 to Dec 28, 2025');
        return '2024-W52';
      });
      const { vault, manager } = createHarness(
        {
          journals: [journal],
          folderNotes: { enabled: folderNoteMode, autoGenerateBaseMoc: false, baseMocTemplate: '' },
        },
        { askWeeklyNoteOwner }
      );

      const dec29File = notePath('2025-W52', folderNoteMode);
      vault.seedFile(dec29File, 'Created on Sun Dec 29, 2024');
      const snap = snapshotFiles(vault);

      const monDec23 = moment('2024-12-23', 'YYYY-MM-DD', true);
      // Uncertain before user answers
      expect(manager.getExistingNote(monDec23, journal)).toBeNull();
      expect(askWeeklyNoteOwner).not.toHaveBeenCalled();

      const opened = await manager.openPeriodicNote(monDec23, journal);
      expect(opened?.path).toBe(dec29File);
      expect(askWeeklyNoteOwner).toHaveBeenCalledTimes(1);
      expect(manager.getExistingNote(monDec23, journal)?.path).toBe(dec29File);
      assertExistingFilesUntouched(vault, snap);
    });

    test('ambiguous old-name 2022-W52 when opening Dec 27, 2021: this week, other week, and cancel', async () => {
      moment.locale('en');
      const dec27_2021 = moment('2021-12-27', 'YYYY-MM-DD', true);
      const dec26_2022 = moment('2022-12-26', 'YYYY-MM-DD', true);

      // 1. Answer: belongs to this week (2021-W52)
      {
        const journal = makeWeeklyJournal({ hasLegacyWeeklyNotes: true });
        const ask = jest.fn(async () => '2021-W52');
        const { vault, manager, saveSettings } = createHarness(
          {
            journals: [journal],
            folderNotes: { enabled: folderNoteMode, autoGenerateBaseMoc: false, baseMocTemplate: '' },
          },
          { askWeeklyNoteOwner: ask }
        );
        const existingPath = notePath('2022-W52', folderNoteMode);
        vault.seedFile(existingPath, '2021 week 52 content');
        const snap = snapshotFiles(vault);

        expect(manager.getExistingNote(dec27_2021, journal)).toBeNull();
        const opened = await manager.openPeriodicNote(dec27_2021, journal);
        expect(opened?.path).toBe(existingPath);
        expect(ask).toHaveBeenCalledTimes(1);
        expect(saveSettings).toHaveBeenCalled();
        expect(journal.legacyWeeklyResolutions?.['2022-W52']).toBe('2021-W52');
        expect(manager.getExistingNote(dec27_2021, journal)?.path).toBe(existingPath);
        expect(manager.getExistingNote(dec26_2022, journal)).toBeNull();
        expect(vault.createCalls).toHaveLength(0);
        assertExistingFilesUntouched(vault, snap);
      }

      // 2. Answer: belongs to the other week (2022-W52) -> creates 2021-W52 without touching 2022-W52
      {
        const journal = makeWeeklyJournal({ hasLegacyWeeklyNotes: true });
        const ask = jest.fn(async () => '2022-W52');
        const { vault, manager } = createHarness(
          {
            journals: [journal],
            folderNotes: { enabled: folderNoteMode, autoGenerateBaseMoc: false, baseMocTemplate: '' },
          },
          { askWeeklyNoteOwner: ask }
        );
        const existingPath = notePath('2022-W52', folderNoteMode);
        vault.seedFile(existingPath, '2022 week 52 content');
        const snap = snapshotFiles(vault);

        const opened = await manager.openPeriodicNote(dec27_2021, journal);
        expect(opened?.path).toBe(notePath('2021-W52', folderNoteMode));
        expect(ask).toHaveBeenCalledTimes(1);
        expect(journal.legacyWeeklyResolutions?.['2022-W52']).toBe('2022-W52');
        expect(manager.getExistingNote(dec26_2022, journal)?.path).toBe(existingPath);
        assertExistingFilesUntouched(vault, snap);
      }

      // 3. Answer: cancel -> opens nothing, creates nothing, saves nothing
      {
        const journal = makeWeeklyJournal({ hasLegacyWeeklyNotes: true });
        const ask = jest.fn(async () => null);
        const { vault, manager, saveSettings } = createHarness(
          {
            journals: [journal],
            folderNotes: { enabled: folderNoteMode, autoGenerateBaseMoc: false, baseMocTemplate: '' },
          },
          { askWeeklyNoteOwner: ask }
        );
        vault.seedFile(notePath('2022-W52', folderNoteMode), 'Unchanged');
        const snap = snapshotFiles(vault);

        const opened = await manager.openPeriodicNote(dec27_2021, journal);
        expect(opened).toBeNull();
        expect(vault.openedFiles).toHaveLength(0);
        expect(vault.createCalls).toHaveLength(0);
        expect(saveSettings).not.toHaveBeenCalled();
        expect(journal.legacyWeeklyResolutions).toBeUndefined();
        assertExistingFilesUntouched(vault, snap);
      }
    });

    test('ambiguous new-name 2022-W52 when opening Dec 26, 2022: this week, other week (filename clash), and cancel', async () => {
      moment.locale('en');
      const dec26_2022 = moment('2022-12-26', 'YYYY-MM-DD', true);

      // 1. Answer: belongs to this week (2022-W52) -> opens it
      {
        const journal = makeWeeklyJournal({ hasLegacyWeeklyNotes: true });
        const ask = jest.fn(async () => '2022-W52');
        const { vault, manager } = createHarness(
          {
            journals: [journal],
            folderNotes: { enabled: folderNoteMode, autoGenerateBaseMoc: false, baseMocTemplate: '' },
          },
          { askWeeklyNoteOwner: ask }
        );
        const existingPath = notePath('2022-W52', folderNoteMode);
        vault.seedFile(existingPath, '2022 notes');
        const snap = snapshotFiles(vault);

        expect(manager.getExistingNote(dec26_2022, journal)).toBeNull();
        const opened = await manager.openPeriodicNote(dec26_2022, journal);
        expect(opened?.path).toBe(existingPath);
        expect(ask).toHaveBeenCalledTimes(1);
        expect(manager.getExistingNote(dec26_2022, journal)?.path).toBe(existingPath);
        assertExistingFilesUntouched(vault, snap);
      }

      // 2. Answer: belongs to other week (2021-W52) -> filename clash: explain plainly, open nothing, create nothing
      {
        (Notice as any).history = [];
        const journal = makeWeeklyJournal({ hasLegacyWeeklyNotes: true });
        const ask = jest.fn(async () => '2021-W52');
        const { vault, manager } = createHarness(
          {
            journals: [journal],
            folderNotes: { enabled: folderNoteMode, autoGenerateBaseMoc: false, baseMocTemplate: '' },
          },
          { askWeeklyNoteOwner: ask }
        );
        const existingPath = notePath('2022-W52', folderNoteMode);
        vault.seedFile(existingPath, 'Actually 2021 week 52');
        const snap = snapshotFiles(vault);

        const opened = await manager.openPeriodicNote(dec26_2022, journal);
        expect(opened).toBeNull();
        expect(vault.openedFiles).toHaveLength(0);
        expect(vault.createCalls).toHaveLength(0);
        expect((Notice as any).history).toHaveLength(1);
        expect(String((Notice as any).history[0].message)).toContain('2022-W52.md');
        expect(String((Notice as any).history[0].message)).toContain('Dec 27, 2021 to Jan 2, 2022');
        expect(String((Notice as any).history[0].message)).not.toContain('\u00B7');

        // Opening again uses remembered answer (does not ask a second time) and still reports clash safely
        const second = await manager.openPeriodicNote(dec26_2022, journal);
        expect(second).toBeNull();
        expect(ask).toHaveBeenCalledTimes(1);
        expect(vault.createCalls).toHaveLength(0);
        assertExistingFilesUntouched(vault, snap);
      }

      // 3. Answer: cancel -> opens nothing, creates nothing, saves nothing
      {
        const journal = makeWeeklyJournal({ hasLegacyWeeklyNotes: true });
        const ask = jest.fn(async () => null);
        const { vault, manager, saveSettings } = createHarness(
          {
            journals: [journal],
            folderNotes: { enabled: folderNoteMode, autoGenerateBaseMoc: false, baseMocTemplate: '' },
          },
          { askWeeklyNoteOwner: ask }
        );
        vault.seedFile(notePath('2022-W52', folderNoteMode), 'Unchanged');
        const snap = snapshotFiles(vault);

        const opened = await manager.openPeriodicNote(dec26_2022, journal);
        expect(opened).toBeNull();
        expect(vault.openedFiles).toHaveLength(0);
        expect(vault.createCalls).toHaveLength(0);
        expect(saveSettings).not.toHaveBeenCalled();
        assertExistingFilesUntouched(vault, snap);
      }
    });

    test('in en-gb, 2022-W52 is never ambiguous and does not prompt', async () => {
      moment.locale('en-gb');
      const journal = makeWeeklyJournal({ hasLegacyWeeklyNotes: true });
      const ask = jest.fn();
      const { vault, manager } = createHarness(
        {
          journals: [journal],
          folderNotes: { enabled: folderNoteMode, autoGenerateBaseMoc: false, baseMocTemplate: '' },
        },
        { askWeeklyNoteOwner: ask }
      );
      const existingPath = notePath('2022-W52', folderNoteMode);
      vault.seedFile(existingPath, 'UK 2022 week 52');
      const snap = snapshotFiles(vault);

      const dec26_2022 = moment('2022-12-26', 'YYYY-MM-DD', true);
      const dec27_2021 = moment('2021-12-27', 'YYYY-MM-DD', true);

      expect(manager.getExistingNote(dec26_2022, journal)?.path).toBe(existingPath);
      expect((await manager.openPeriodicNote(dec26_2022, journal))?.path).toBe(existingPath);
      expect(manager.getExistingNote(dec27_2021, journal)).toBeNull();
      expect((await manager.openPeriodicNote(dec27_2021, journal))?.path).toBe(notePath('2021-W52', folderNoteMode));
      expect(ask).not.toHaveBeenCalled();
      assertExistingFilesUntouched(vault, snap);
    });
  });

  describe('persistence, deleted/renamed files, concurrency, unmarked journals, and modal UI', () => {
    test('remembers the answer after reloading settings from JSON', async () => {
      moment.locale('en');
      const journal = makeWeeklyJournal({ hasLegacyWeeklyNotes: true });
      const ask1 = jest.fn(async () => '2021-W52');
      const h1 = createHarness({ journals: [journal] }, { askWeeklyNoteOwner: ask1 });
      h1.vault.seedFile('Journal/Weekly/2022-W52.md', 'Year-end 2021');
      const snap = snapshotFiles(h1.vault);

      const dec27_2021 = moment('2021-12-27', 'YYYY-MM-DD', true);
      await h1.manager.openPeriodicNote(dec27_2021, journal);
      expect(ask1).toHaveBeenCalledTimes(1);

      // Reload settings into a brand-new manager sharing the same vault
      const reloadedSettings = deepMerge(DEFAULT_SETTINGS, JSON.parse(h1.getSavedJson()!));
      const reloadedJournal = reloadedSettings.journals[0];
      const ask2 = jest.fn();
      const h2 = createHarness(reloadedSettings, { askWeeklyNoteOwner: ask2 }, undefined, h1.vault);

      expect(h2.manager.getExistingNote(dec27_2021, reloadedJournal)?.path).toBe('Journal/Weekly/2022-W52.md');
      const opened = await h2.manager.openPeriodicNote(dec27_2021, reloadedJournal);
      expect(opened?.path).toBe('Journal/Weekly/2022-W52.md');
      expect(ask2).not.toHaveBeenCalled();
      assertExistingFilesUntouched(h1.vault, snap);
    });

    test('handles deleted or renamed notes cleanly after an answer was stored', async () => {
      moment.locale('en');
      const journal = makeWeeklyJournal({
        hasLegacyWeeklyNotes: true,
        legacyWeeklyResolutions: { '2022-W52': '2021-W52' },
      });
      const ask = jest.fn();
      const { vault, app, manager } = createHarness({ journals: [journal] }, { askWeeklyNoteOwner: ask });

      const seeded = vault.seedFile('Journal/Weekly/2022-W52.md', 'Old note');
      const dec27_2021 = moment('2021-12-27', 'YYYY-MM-DD', true);
      const dec26_2022 = moment('2022-12-26', 'YYYY-MM-DD', true);

      // Simulate user deleting 2022-W52.md externally
      await app.vault.delete(seeded);
      const snapAfterDelete = snapshotFiles(vault);

      expect(manager.getExistingNote(dec27_2021, journal)).toBeNull();
      // Opening 2021-W52 creates 2021-W52.md and clears the stale resolution for deleted 2022-W52
      const created2021 = await manager.openPeriodicNote(dec27_2021, journal);
      expect(created2021?.path).toBe('Journal/Weekly/2021-W52.md');
      expect(journal.legacyWeeklyResolutions?.['2022-W52']).toBeUndefined();
      // Opening 2022-W52 no longer clashes and creates a fresh 2022-W52.md
      const created2022 = await manager.openPeriodicNote(dec26_2022, journal);
      expect(created2022?.path).toBe('Journal/Weekly/2022-W52.md');
      expect(journal.legacyWeeklyResolutions?.['2022-W52']).toBe('2022-W52');
      expect(ask).not.toHaveBeenCalled();
      assertExistingFilesUntouched(vault, snapAfterDelete);

      // Simulate user renaming a previously-clashing file away (2025-W52 -> 2024-W52)
      journal.legacyWeeklyResolutions = { ...journal.legacyWeeklyResolutions, '2025-W52': '2024-W52' };
      vault.seedFile('Journal/Weekly/2024-W52.md', 'Renamed by user');
      const snapAfterRename = snapshotFiles(vault);

      const dec22_2025 = moment('2025-12-22', 'YYYY-MM-DD', true);
      const created2025 = await manager.openPeriodicNote(dec22_2025, journal);
      expect(created2025?.path).toBe('Journal/Weekly/2025-W52.md');
      expect(journal.legacyWeeklyResolutions?.['2025-W52']).toBe('2025-W52');
      expect(ask).not.toHaveBeenCalled();
      assertExistingFilesUntouched(vault, snapAfterRename);
    });

    test('two simultaneous opens ask only once and create at most one note', async () => {
      moment.locale('en');
      const journal = makeWeeklyJournal({ hasLegacyWeeklyNotes: true });
      let resolvePrompt!: (value: string | null) => void;
      const ask = jest.fn(
        () =>
          new Promise<string | null>((resolve) => {
            resolvePrompt = resolve;
          })
      );
      const { vault, manager } = createHarness(
        { journals: [journal] },
        { askWeeklyNoteOwner: ask },
        { createDelayMs: 25 }
      );
      vault.seedFile('Journal/Weekly/2022-W52.md', 'Existing note');
      const snap = snapshotFiles(vault);

      const dec27_2021 = moment('2021-12-27', 'YYYY-MM-DD', true);
      const p1 = manager.openPeriodicNote(dec27_2021, journal);
      const p2 = manager.openPeriodicNote(dec27_2021, journal);

      await new Promise((r) => setTimeout(r, 10));
      expect(ask).toHaveBeenCalledTimes(1);

      resolvePrompt('2022-W52');
      const [f1, f2] = await Promise.all([p1, p2]);
      expect(f1?.path).toBe('Journal/Weekly/2021-W52.md');
      expect(f2).toBe(f1);
      expect(vault.createCalls.filter((c) => c.path === 'Journal/Weekly/2021-W52.md')).toHaveLength(1);
      assertExistingFilesUntouched(vault, snap);

      // Two simultaneous opens for DIFFERENT weeks sharing one ambiguous file (2024-W52 and 2025-W52 -> 2025-W52.md)
      const askPair = jest.fn(
        () =>
          new Promise<string | null>((resolve) => {
            setTimeout(() => resolve('2024-W52'), 15);
          })
      );
      const h2 = createHarness(
        { journals: [makeWeeklyJournal({ hasLegacyWeeklyNotes: true })] },
        { askWeeklyNoteOwner: askPair }
      );
      h2.vault.seedFile('Journal/Weekly/2025-W52.md', 'Shared file');
      const snap2 = snapshotFiles(h2.vault);

      const [r2024, r2025] = await Promise.all([
        h2.manager.openPeriodicNote(moment('2024-12-23', 'YYYY-MM-DD', true), h2.settings.journals[0]),
        h2.manager.openPeriodicNote(moment('2025-12-22', 'YYYY-MM-DD', true), h2.settings.journals[0]),
      ]);
      expect(askPair).toHaveBeenCalledTimes(1);
      expect(r2024?.path).toBe('Journal/Weekly/2025-W52.md');
      expect(r2025).toBeNull();
      assertExistingFilesUntouched(h2.vault, snap2);
    });

    test('unmarked journals behave exactly as before', async () => {
      moment.locale('en');
      const unmarked = makeWeeklyJournal({ hasLegacyWeeklyNotes: undefined });
      const ask = jest.fn();
      const { vault, manager, journalResolver } = createHarness(
        { journals: [unmarked] },
        { askWeeklyNoteOwner: ask }
      );
      vault.seedFile('Journal/Weekly/2027-W53.md', 'Unrelated legacy file');
      vault.seedFile('Journal/Weekly/2022-W52.md', 'Normal 2022 file');
      const snap = snapshotFiles(vault);

      expect(journalResolver.identifyJournal('Journal/Weekly/2027-W53.md')).toBeNull();
      expect(manager.getAllNotes(unmarked).map((f) => f.path)).toEqual(['Journal/Weekly/2022-W52.md']);
      expect(manager.getExistingNote(moment('2026-12-29', 'YYYY-MM-DD', true), unmarked)).toBeNull();
      expect(manager.getExistingNote(moment('2022-12-26', 'YYYY-MM-DD', true), unmarked)?.path).toBe(
        'Journal/Weekly/2022-W52.md'
      );

      const opened2022 = await manager.openPeriodicNote(moment('2022-12-26', 'YYYY-MM-DD', true), unmarked);
      expect(opened2022?.path).toBe('Journal/Weekly/2022-W52.md');
      const created2026 = await manager.openPeriodicNote(moment('2026-12-29', 'YYYY-MM-DD', true), unmarked);
      expect(created2026?.path).toBe('Journal/Weekly/2026-W53.md');
      expect(ask).not.toHaveBeenCalled();
      assertExistingFilesUntouched(vault, snap);
    });

    test('real disambiguation modal displays plain week dates, supports choosing or cancelling, and uses no middle dots', async () => {
      moment.locale('en');
      const journal = makeWeeklyJournal({ hasLegacyWeeklyNotes: true });
      const { vault, manager } = createHarness({ journals: [journal] });
      vault.seedFile('Journal/Weekly/2022-W52.md', 'Ambiguous');
      const snap = snapshotFiles(vault);

      const openPromise = manager.openPeriodicNote(moment('2021-12-27', 'YYYY-MM-DD', true), journal);
      await Promise.resolve();
      const modal = (Modal as any).lastOpened;
      expect(modal).not.toBeNull();
      expect(modal.title).toBe('Which week is this note for?');
      const bodyText = modal.contentEl.getAllText();
      expect(bodyText).toContain('2022-W52.md');
      expect(bodyText).not.toContain('\u00B7');

      const buttons = modal.contentEl.findButtons();
      expect(buttons.map((b: any) => b.textContent)).toEqual([
        'Dec 27, 2021 to Jan 2, 2022',
        'Dec 26, 2022 to Jan 1, 2023',
        'Cancel',
      ]);

      // Closing modal without clicking resolves as cancel
      modal.close();
      expect(await openPromise).toBeNull();
      expect(vault.openedFiles).toHaveLength(0);
      expect(vault.createCalls).toHaveLength(0);

      // Clicking the "This week" button on the real modal opens the note and saves the choice
      const openPromise2 = manager.openPeriodicNote(moment('2021-12-27', 'YYYY-MM-DD', true), journal);
      await Promise.resolve();
      const modal2 = (Modal as any).lastOpened;
      const btns2 = modal2.contentEl.findButtons();
      btns2[0].click();
      expect((await openPromise2)?.path).toBe('Journal/Weekly/2022-W52.md');
      expect(journal.legacyWeeklyResolutions?.['2022-W52']).toBe('2021-W52');
      assertExistingFilesUntouched(vault, snap);
    });

    test('supports non-Latin digit locales (Persian fa and Arabic ar) after upgrading weekly format', async () => {
      for (const loc of ['fa', 'ar'] as const) {
        moment.locale(loc);
        const w53Legacy = moment('2026-12-31', 'YYYY-MM-DD', true).format(OLD_WEEKLY_FORMAT);
        const w53Canonical = moment('2026-12-31', 'YYYY-MM-DD', true).format(NEW_WEEKLY_FORMAT);
        const w52Name = moment('2026-12-24', 'YYYY-MM-DD', true).format(NEW_WEEKLY_FORMAT);
        const w01Name = moment('2027-01-07', 'YYYY-MM-DD', true).format(NEW_WEEKLY_FORMAT);

        expect(getPossibleIsoWeeksForWeeklyFilename(w01Name, loc)).toEqual([w01Name]);
        expect(getPossibleIsoWeeksForWeeklyFilename(w53Legacy, loc)).toEqual([w53Canonical]);
        expect(getPossibleIsoWeeksForWeeklyFilename(w52Name, loc)).toHaveLength(2);

        const journal = makeWeeklyJournal({
          hasLegacyWeeklyNotes: true,
          legacyWeekLocale: loc,
        });
        const ask = jest.fn().mockResolvedValue(w52Name);
        const { vault, manager, journalResolver } = createHarness(
          { journals: [journal] },
          { askWeeklyNoteOwner: ask }
        );
        vault.seedFile(`Journal/Weekly/${w53Legacy}.md`, 'Legacy NYE note');
        vault.seedFile(`Journal/Weekly/${w52Name}.md`, 'Ambiguous W52 note');
        vault.seedFile(`Journal/Weekly/${w01Name}.md`, 'Canonical W01 note');
        const snap = snapshotFiles(vault);

        // Dots and lookups find both canonical and unambiguous legacy notes
        expect(manager.getExistingNote(moment('2027-01-07', 'YYYY-MM-DD', true), journal)?.path).toBe(
          `Journal/Weekly/${w01Name}.md`
        );
        expect(manager.getExistingNote(moment('2026-12-31', 'YYYY-MM-DD', true), journal)?.path).toBe(
          `Journal/Weekly/${w53Legacy}.md`
        );
        // Journal identification recognizes legacy W53 for prev/next navigation
        expect(journalResolver.identifyJournal(`Journal/Weekly/${w53Legacy}.md`)?.id).toBe(journal.id);

        // Opening ambiguous W52 asks disambiguation instead of silently skipping
        const opened52 = await manager.openPeriodicNote(moment('2026-12-24', 'YYYY-MM-DD', true), journal);
        expect(ask).toHaveBeenCalledTimes(1);
        expect(opened52?.path).toBe(`Journal/Weekly/${w52Name}.md`);
        assertExistingFilesUntouched(vault, snap);
      }
    });
  });
});
