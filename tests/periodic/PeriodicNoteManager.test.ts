import { moment } from 'obsidian';
import { DEFAULT_JOURNALS, DEFAULT_SETTINGS } from '../../src/constants';
import { PeriodicNoteManager } from '../../src/periodic/PeriodicNoteManager';
import { JournalResolver } from '../../src/identity/JournalResolver';
import { TemplateEngine } from '../../src/templates/TemplateEngine';
import { TemplaterBridge } from '../../src/templates/TemplaterBridge';
import type { DailyNotesNGSettings, JournalDefinition } from '../../src/settings/types';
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
    folderNotes: { ...DEFAULT_SETTINGS.folderNotes },
    identity: {
      ...DEFAULT_SETTINGS.identity,
      deviceUserMappings: [...DEFAULT_SETTINGS.identity.deviceUserMappings],
      typeConfig: { ...DEFAULT_SETTINGS.identity.typeConfig },
    },
    debug: { ...DEFAULT_SETTINGS.debug, categories: { ...DEFAULT_SETTINGS.debug.categories } },
    journals: DEFAULT_JOURNALS.map((j) => ({ ...j })),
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
      displayName: 'Alice Smith',
      timezone: null,
      periodicOverrides: null,
    }),
  } as any;

  const groupRegistry = {
    resolveGroupToPersons: jest.fn().mockReturnValue([]),
  } as any;

  let uuidCounter = 0;
  const noteUuidService = {
    generateUuid: jest.fn(() => `test-uuid-${++uuidCounter}`),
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

  return {
    vault,
    app,
    settings,
    manager,
    journalResolver,
    userRegistry,
    noteUuidService,
    templateEngine,
    templaterBridge,
    debug,
  };
}

describe('PeriodicNoteManager', () => {
  test('opens an existing flat note without recreating or overwriting its contents', async () => {
    const { vault, manager } = createHarness({
      folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
    });
    const originalContent = '# 2026-03-24\n\nImportant user thoughts that must not be lost.\n';
    const seeded = vault.seedFile('Journal/Daily/2026-03-24.md', originalContent);

    const journal = makeJournal({ templatePath: 'Templates/Daily.md' });
    vault.seedFile('Templates/Daily.md', '# Template overwrite attempt');

    const date = moment('2026-03-24', 'YYYY-MM-DD', true);
    const result = await manager.openPeriodicNote(date, journal);

    expect(result).toBe(seeded);
    expect(vault.getContent('Journal/Daily/2026-03-24.md')).toBe(originalContent);
    expect(vault.createCalls).toHaveLength(0);
    expect(vault.modifyCalls).toHaveLength(0);
    expect(vault.openedFiles).toEqual([seeded]);
  });

  test('opens an existing folder-note without recreating or overwriting its contents', async () => {
    const { vault, manager } = createHarness({
      folderNotes: { enabled: true, autoGenerateBaseMoc: false, baseMocTemplate: '' },
    });
    const originalContent = '# 2026-03-24\n\nFolder-note user text.\n';
    const seeded = vault.seedFile('Journal/Daily/2026-03-24/2026-03-24.md', originalContent);

    const journal = makeJournal({ folderNoteMode: true });
    const date = moment('2026-03-24', 'YYYY-MM-DD', true);
    const result = await manager.openPeriodicNote(date, journal);

    expect(result).toBe(seeded);
    expect(vault.getContent('Journal/Daily/2026-03-24/2026-03-24.md')).toBe(originalContent);
    expect(vault.createCalls).toHaveLength(0);
    expect(vault.openedFiles).toEqual([seeded]);
  });

  test('finds existing flat note after switching to folder-note mode without creating a duplicate', async () => {
    const { vault, manager } = createHarness({
      folderNotes: { enabled: true, autoGenerateBaseMoc: false, baseMocTemplate: '' },
    });
    const originalContent = 'Written while in flat mode.';
    const flatFile = vault.seedFile('Journal/Daily/2026-03-24.md', originalContent);

    const journal = makeJournal({ folderNoteMode: true });
    const date = moment('2026-03-24', 'YYYY-MM-DD', true);
    const result = await manager.openPeriodicNote(date, journal);

    expect(result).toBe(flatFile);
    expect(vault.getContent('Journal/Daily/2026-03-24.md')).toBe(originalContent);
    expect(vault.getContent('Journal/Daily/2026-03-24/2026-03-24.md')).toBeUndefined();
    expect(vault.createCalls).toHaveLength(0);
    expect(vault.openedFiles).toEqual([flatFile]);
  });

  test('finds existing folder-note after switching back to flat mode without creating a duplicate', async () => {
    const { vault, manager } = createHarness({
      folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
    });
    const originalContent = 'Written while in folder-note mode.';
    const folderNoteFile = vault.seedFile('Journal/Daily/2026-03-24/2026-03-24.md', originalContent);

    const journal = makeJournal({ folderNoteMode: false });
    const date = moment('2026-03-24', 'YYYY-MM-DD', true);
    const result = await manager.openPeriodicNote(date, journal);

    expect(result).toBe(folderNoteFile);
    expect(vault.getContent('Journal/Daily/2026-03-24/2026-03-24.md')).toBe(originalContent);
    expect(vault.getContent('Journal/Daily/2026-03-24.md')).toBeUndefined();
    expect(vault.createCalls).toHaveLength(0);
    expect(vault.openedFiles).toEqual([folderNoteFile]);
  });

  test('opening twice in a row creates the note once and preserves edits made between opens', async () => {
    const { vault, app, manager } = createHarness({
      folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
      identity: { ...DEFAULT_SETTINGS.identity, noteUuidAutoGenerate: false },
    });
    vault.seedFile('Templates/Daily.md', '# {{title}}\n');
    const journal = makeJournal({ templatePath: 'Templates/Daily.md' });
    const date = moment('2026-03-24', 'YYYY-MM-DD', true);

    const first = await manager.openPeriodicNote(date, journal);
    expect(first).not.toBeNull();
    expect(vault.getContent('Journal/Daily/2026-03-24.md')).toBe('# 2026-03-24\n');

    // Simulate the user writing into the note after the first open
    await app.vault.modify(first!, '# 2026-03-24\nUser added a paragraph.\n');

    const second = await manager.openPeriodicNote(date, journal);
    expect(second).toBe(first);
    expect(vault.getContent('Journal/Daily/2026-03-24.md')).toBe(
      '# 2026-03-24\nUser added a paragraph.\n'
    );
    expect(vault.createCalls).toHaveLength(1);
    expect(vault.openedFiles).toEqual([first, first]);
  });

  test('two concurrent opens before the first create finishes do not race, fail, or duplicate', async () => {
    const { vault, manager } = createHarness(
      {
        folderNotes: { enabled: false, autoGenerateBaseMoc: true, baseMocTemplate: '' },
        identity: { ...DEFAULT_SETTINGS.identity, noteUuidAutoGenerate: false },
      },
      { createDelayMs: 25, createFolderDelayMs: 10 }
    );
    vault.seedFile('Templates/Daily.md', '# {{title}}\n');
    const journal = makeJournal({ templatePath: 'Templates/Daily.md' });
    const date = moment('2026-03-24', 'YYYY-MM-DD', true);

    const [first, second] = await Promise.all([
      manager.openPeriodicNote(date, journal),
      manager.openPeriodicNote(date, journal),
    ]);

    expect(first).not.toBeNull();
    expect(second).toBe(first);
    expect(vault.getContent('Journal/Daily/2026-03-24.md')).toBe('# 2026-03-24\n');
    const noteCreates = vault.createCalls.filter((c) => c.path === 'Journal/Daily/2026-03-24.md');
    expect(noteCreates).toHaveLength(1);
  });

  test('concurrent opens for two different dates in a brand-new folder do not race on folder or .base creation', async () => {
    const { vault, manager } = createHarness(
      {
        folderNotes: { enabled: false, autoGenerateBaseMoc: true, baseMocTemplate: '' },
        identity: { ...DEFAULT_SETTINGS.identity, noteUuidAutoGenerate: false },
      },
      { createDelayMs: 15, createFolderDelayMs: 15 }
    );
    const journal = makeJournal();

    const [day1, day2] = await Promise.all([
      manager.openPeriodicNote(moment('2026-03-24', 'YYYY-MM-DD', true), journal),
      manager.openPeriodicNote(moment('2026-03-25', 'YYYY-MM-DD', true), journal),
    ]);

    expect(day1?.path).toBe('Journal/Daily/2026-03-24.md');
    expect(day2?.path).toBe('Journal/Daily/2026-03-25.md');
    expect(vault.createCalls.filter((c) => c.path === 'Journal/Daily/Daily.base')).toHaveLength(1);
  });

  test('two journals resolving to the same path share the existing note without overwriting (sequential and concurrent)', async () => {
    const { vault, manager } = createHarness(
      {
        folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
        identity: { ...DEFAULT_SETTINGS.identity, noteUuidAutoGenerate: false },
      },
      { createDelayMs: 20 }
    );
    vault.seedFile('Templates/A.md', 'From journal A: {{title}}');
    vault.seedFile('Templates/B.md', 'From journal B: {{title}}');

    const journalA = makeJournal({ id: 'j-a', name: 'Journal A', folder: 'Journal/Shared', templatePath: 'Templates/A.md' });
    const journalB = makeJournal({ id: 'j-b', name: 'Journal B', folder: 'Journal/Shared', templatePath: 'Templates/B.md' });

    // Sequential: B opens A's existing note without overwriting
    const day1 = moment('2026-03-24', 'YYYY-MM-DD', true);
    const fileA = await manager.openPeriodicNote(day1, journalA);
    const fileB = await manager.openPeriodicNote(day1, journalB);
    expect(fileB).toBe(fileA);
    expect(vault.getContent('Journal/Shared/2026-03-24.md')).toBe('From journal A: 2026-03-24');

    // Concurrent: A and B open day2 simultaneously -> only one create happens, no error
    const day2 = moment('2026-03-25', 'YYYY-MM-DD', true);
    const [resA, resB] = await Promise.all([
      manager.openPeriodicNote(day2, journalA),
      manager.openPeriodicNote(day2, journalB),
    ]);
    expect(resA).not.toBeNull();
    expect(resB).toBe(resA);
    expect(vault.getContent('Journal/Shared/2026-03-25.md')).toBe('From journal A: 2026-03-25');
    expect(vault.createCalls.filter((c) => c.path === 'Journal/Shared/2026-03-25.md')).toHaveLength(1);
  });

  test('missing template file creates an empty note cleanly without throwing', async () => {
    const { vault, manager } = createHarness({
      folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
      identity: { ...DEFAULT_SETTINGS.identity, noteUuidAutoGenerate: false },
    });
    const journal = makeJournal({ templatePath: 'Templates/DoesNotExist.md' });
    const date = moment('2026-03-24', 'YYYY-MM-DD', true);

    const file = await manager.openPeriodicNote(date, journal);
    expect(file).not.toBeNull();
    expect(file!.path).toBe('Journal/Daily/2026-03-24.md');
    expect(vault.getContent('Journal/Daily/2026-03-24.md')).toBe('');
  });

  test('succeeds when journal folder and folder-note subfolder are already present', async () => {
    const { vault, manager } = createHarness({
      folderNotes: { enabled: true, autoGenerateBaseMoc: true, baseMocTemplate: '' },
      identity: { ...DEFAULT_SETTINGS.identity, noteUuidAutoGenerate: false },
    });
    // Pre-existing folders, custom .base MOC, and a pre-existing attachment inside the date folder
    vault.seedFile('Journal/Daily/Daily.base', 'custom-base-content');
    vault.seedFile('Journal/Daily/2026-03-24/photo.png', 'binary-bytes');

    const journal = makeJournal({ folderNoteMode: true });
    const date = moment('2026-03-24', 'YYYY-MM-DD', true);

    const file = await manager.openPeriodicNote(date, journal);
    expect(file).not.toBeNull();
    expect(file!.path).toBe('Journal/Daily/2026-03-24/2026-03-24.md');
    // Existing folder, .base MOC, and attachment remain intact
    expect(vault.createFolderCalls).toHaveLength(0);
    expect(vault.getContent('Journal/Daily/Daily.base')).toBe('custom-base-content');
    expect(vault.getContent('Journal/Daily/2026-03-24/photo.png')).toBe('binary-bytes');
  });

  test('disabled journal returns null and creates no files or folders', async () => {
    const { vault, manager } = createHarness();
    const journal = makeJournal({ enabled: false });
    const date = moment('2026-03-24', 'YYYY-MM-DD', true);

    const result = await manager.openPeriodicNote(date, journal);
    expect(result).toBeNull();
    expect(vault.createCalls).toHaveLength(0);
    expect(vault.createFolderCalls).toHaveLength(0);
    expect(vault.openedFiles).toHaveLength(0);
  });

  test('delegates template processing to Templater when available and survives Templater throwing', async () => {
    const overwriteMock = jest.fn().mockRejectedValue(new Error('Templater syntax error'));
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      const { vault, manager } = createHarness(
        {
          folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
          templates: { useTemplater: true },
          identity: { ...DEFAULT_SETTINGS.identity, noteUuidAutoGenerate: false },
        },
        {
          templaterPlugin: {
            settings: { trigger_on_file_creation: true },
            templater: { overwrite_file_commands: overwriteMock },
          },
        }
      );

      vault.seedFile('Templates/TP.md', '# <% tp.file.title %>\nRaw body');
      const journal = makeJournal({ templatePath: 'Templates/TP.md' });
      const date = moment('2026-03-24', 'YYYY-MM-DD', true);

      const file = await manager.openPeriodicNote(date, journal);
      expect(file).not.toBeNull();
      expect(overwriteMock).toHaveBeenCalledTimes(1);
      expect(overwriteMock).toHaveBeenCalledWith(file);
      // Note still exists with raw template content and was opened
      expect(vault.getContent('Journal/Daily/2026-03-24.md')).toBe('# <% tp.file.title %>\nRaw body');
      expect(vault.openedFiles).toEqual([file]);
    } finally {
      warnSpy.mockRestore();
    }
  });

  test('falls back to built-in TemplateEngine when Templater trigger_on_file_creation is false', async () => {
    const overwriteMock = jest.fn();
    const { vault, manager } = createHarness(
      {
        folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
        templates: { useTemplater: true },
        identity: { ...DEFAULT_SETTINGS.identity, noteUuidAutoGenerate: false },
      },
      {
        templaterPlugin: {
          settings: { trigger_on_file_creation: false },
          templater: { overwrite_file_commands: overwriteMock },
        },
      }
    );

    vault.seedFile('Templates/BuiltIn.md', '# {{title}} ({{date}})');
    const journal = makeJournal({ templatePath: 'Templates/BuiltIn.md' });
    const date = moment('2026-03-24', 'YYYY-MM-DD', true);

    const file = await manager.openPeriodicNote(date, journal);
    expect(file).not.toBeNull();
    expect(overwriteMock).not.toHaveBeenCalled();
    expect(vault.getContent('Journal/Daily/2026-03-24.md')).toBe('# 2026-03-24 (2026-03-24)');
  });

  test('missing template file with Templater active still creates empty note cleanly', async () => {
    const overwriteMock = jest.fn().mockResolvedValue(undefined);
    const { vault, manager } = createHarness(
      {
        folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
        templates: { useTemplater: true },
        identity: { ...DEFAULT_SETTINGS.identity, noteUuidAutoGenerate: false },
      },
      {
        templaterPlugin: {
          settings: { trigger_on_file_creation: true },
          templater: { overwrite_file_commands: overwriteMock },
        },
      }
    );

    const journal = makeJournal({ templatePath: 'Templates/MissingTP.md' });
    const file = await manager.openPeriodicNote(moment('2026-03-24', 'YYYY-MM-DD', true), journal);
    expect(file).not.toBeNull();
    expect(vault.getContent('Journal/Daily/2026-03-24.md')).toBe('');
    expect(overwriteMock).toHaveBeenCalledWith(file);
  });

  test('delegates to Templater 2.x (localStorage trigger) and jumps to cursor after opening the file', async () => {
    const order: string[] = [];
    const overwriteMock = jest.fn(async () => {
      order.push('overwrite');
    });
    const jumpMock = jest.fn(async () => {});

    const { vault, app, manager } = createHarness(
      {
        folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
        templates: { useTemplater: true },
        identity: { ...DEFAULT_SETTINGS.identity, noteUuidAutoGenerate: false },
      },
      {
        templaterPlugin: {
          settings: { data_version: 2, trigger_on_file_creation_mode: 'folder', only_trigger_for_matching_files: true },
          templater: { overwrite_file_commands: overwriteMock },
          editor_handler: {
            jump_to_next_cursor_location: async (target: any, autoJump: boolean) => {
              order.push(`jump:${target.path}:${autoJump}:active=${app.workspace.getActiveFile()?.path ?? 'none'}`);
              await jumpMock(target, autoJump);
            },
          },
        },
        localStorage: {
          'templater-local-settings': { trigger_on_file_creation: true },
        },
      }
    );

    const origGetLeaf = app.workspace.getLeaf.bind(app.workspace);
    app.workspace.getLeaf = (newLeaf: any) => {
      const leaf = origGetLeaf(newLeaf);
      const origOpen = leaf.openFile.bind(leaf);
      return {
        async openFile(file: any) {
          await origOpen(file);
          order.push(`open:${file.path}`);
        },
      };
    };

    vault.seedFile('Templates/TP2.md', '# <% tp.file.title %>\n<% tp.file.cursor() %>');
    const journal = makeJournal({ templatePath: 'Templates/TP2.md' });
    const file = await manager.openPeriodicNote(moment('2026-03-24', 'YYYY-MM-DD', true), journal);

    expect(file).not.toBeNull();
    expect(overwriteMock).toHaveBeenCalledTimes(1);
    expect(jumpMock).toHaveBeenCalledTimes(1);
    expect(order).toEqual([
      'overwrite',
      'open:Journal/Daily/2026-03-24.md',
      'jump:Journal/Daily/2026-03-24.md:true:active=Journal/Daily/2026-03-24.md',
    ]);
  });

  test('getExistingNote and getAllNotes find flat and folder-note files accurately', () => {
    const { vault, manager } = createHarness({
      folderNotes: { enabled: true, autoGenerateBaseMoc: false, baseMocTemplate: '' },
    });
    const flat = vault.seedFile('Journal/Daily/2026-03-23.md', 'flat day');
    const folderNote = vault.seedFile('Journal/Daily/2026-03-24/2026-03-24.md', 'folder day');
    // Unrelated attachment inside date folder must not be returned as a periodic note
    vault.seedFile('Journal/Daily/2026-03-24/attachment.md', 'not the folder note');

    const journal = makeJournal({ folderNoteMode: true });
    expect(manager.getExistingNote(moment('2026-03-23', 'YYYY-MM-DD', true), journal)).toBe(flat);
    expect(manager.getExistingNote(moment('2026-03-24', 'YYYY-MM-DD', true), journal)).toBe(folderNote);
    expect(manager.getExistingNote(moment('2026-03-25', 'YYYY-MM-DD', true), journal)).toBeNull();

    const allPaths = manager.getAllNotes(journal).map((f) => f.path).sort();
    expect(allPaths).toEqual([
      'Journal/Daily/2026-03-23.md',
      'Journal/Daily/2026-03-24/2026-03-24.md',
    ]);
  });

  test('adds UUID and creator frontmatter on creation without modifying existing notes', async () => {
    const { vault, manager, userRegistry } = createHarness({
      folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
      identity: {
        ...DEFAULT_SETTINGS.identity,
        enabled: true,
        autoSetCreator: true,
        creatorFieldName: 'creator',
        noteUuidAutoGenerate: true,
        noteUuidProperty: 'dnngId',
      },
    });
    userRegistry.getCreatorValue.mockReturnValue('[[Alice Smith]]');

    const journal = makeJournal();
    const date = moment('2026-03-24', 'YYYY-MM-DD', true);
    const created = await manager.openPeriodicNote(date, journal);
    expect(created).not.toBeNull();

    const contentAfterCreate = vault.getContent('Journal/Daily/2026-03-24.md')!;
    expect(contentAfterCreate).toContain('creator: [[[Alice Smith]]]');
    expect(contentAfterCreate).toContain('dnngId: test-uuid-1');

    // Reopening must not regenerate UUID or alter stored content
    await manager.openPeriodicNote(date, journal);
    expect(vault.getContent('Journal/Daily/2026-03-24.md')).toBe(contentAfterCreate);
  });

  test('concurrent opens in flat and folder-note mode share one note', async () => {
    const { vault, manager } = createHarness(
      {
        folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
        identity: { ...DEFAULT_SETTINGS.identity, noteUuidAutoGenerate: false },
      },
      { createDelayMs: 25, createFolderDelayMs: 10 }
    );
    const date = moment('2026-03-24', 'YYYY-MM-DD', true);
    const [flat, folderNote] = await Promise.all([
      manager.openPeriodicNote(date, makeJournal({ folderNoteMode: false })),
      manager.openPeriodicNote(date, makeJournal({ folderNoteMode: true })),
    ]);
    expect(folderNote).toBe(flat);
    expect(vault.createCalls.filter((c) => c.path.endsWith('2026-03-24.md'))).toHaveLength(1);
  });

  test('keeps an ID that the template already sets', async () => {
    const { vault, manager } = createHarness({
      folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
      identity: { ...DEFAULT_SETTINGS.identity, noteUuidAutoGenerate: true, noteUuidProperty: 'dnngId' },
    });
    vault.seedFile('Templates/Daily.md', '---\ndnngId: from-template\n---\n');
    await manager.openPeriodicNote(
      moment('2026-03-24', 'YYYY-MM-DD', true),
      makeJournal({ templatePath: 'Templates/Daily.md' })
    );
    expect(vault.getContent('Journal/Daily/2026-03-24.md')).toContain('dnngId: from-template');
  });

  describe('date formats containing subfolders', () => {
    test('creates parent year and month folders for the first note of a new year and month in flat mode', async () => {
      const { vault, manager } = createHarness({
        folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
        identity: { ...DEFAULT_SETTINGS.identity, noteUuidAutoGenerate: false },
      });
      const journal = makeJournal({ format: 'YYYY/MM/YYYY-MM-DD' });

      const file = await manager.openPeriodicNote(moment('2027-01-01', 'YYYY-MM-DD', true), journal);
      expect(file).not.toBeNull();
      expect(file!.path).toBe('Journal/Daily/2027/01/2027-01-01.md');
      expect(vault.getFolderPaths()).toEqual([
        'Journal',
        'Journal/Daily',
        'Journal/Daily/2027',
        'Journal/Daily/2027/01',
      ]);
      expect(vault.openedFiles).toEqual([file]);
    });

    test('places folder-note inside the leaf date directory without repeating subfolders', async () => {
      const { vault, manager } = createHarness({
        folderNotes: { enabled: true, autoGenerateBaseMoc: false, baseMocTemplate: '' },
        identity: { ...DEFAULT_SETTINGS.identity, noteUuidAutoGenerate: false },
      });
      const journal = makeJournal({
        folder: 'Journal',
        format: 'YYYY/MM/YYYY-MM-DD',
        folderNoteMode: true,
      });

      const file = await manager.openPeriodicNote(moment('2026-12-29', 'YYYY-MM-DD', true), journal);
      expect(file).not.toBeNull();
      expect(file!.path).toBe('Journal/2026/12/2026-12-29/2026-12-29.md');
      expect(vault.getContent('Journal/2026/12/2026-12-29/2026-12-29.md')).toBe('');
    });

    test('finds existing flat and folder-note fallback notes for subfolder formats without overwriting', async () => {
      const { vault, manager } = createHarness({
        folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
        identity: { ...DEFAULT_SETTINGS.identity, noteUuidAutoGenerate: false },
      });
      const existingFlat = vault.seedFile('Journal/2026/12/2026-12-28.md', 'Existing flat content');
      const existingFolderNote = vault.seedFile(
        'Journal/2026/12/2026-12-29/2026-12-29.md',
        'Existing folder-note content'
      );

      const folderModeJournal = makeJournal({
        folder: 'Journal',
        format: 'YYYY/MM/YYYY-MM-DD',
        folderNoteMode: true,
      });
      const flatModeJournal = makeJournal({
        folder: 'Journal',
        format: 'YYYY/MM/YYYY-MM-DD',
        folderNoteMode: false,
      });

      const foundFlat = await manager.openPeriodicNote(
        moment('2026-12-28', 'YYYY-MM-DD', true),
        folderModeJournal
      );
      expect(foundFlat).toBe(existingFlat);
      expect(vault.getContent('Journal/2026/12/2026-12-28.md')).toBe('Existing flat content');

      const foundFolderNote = await manager.openPeriodicNote(
        moment('2026-12-29', 'YYYY-MM-DD', true),
        flatModeJournal
      );
      expect(foundFolderNote).toBe(existingFolderNote);
      expect(vault.getContent('Journal/2026/12/2026-12-29/2026-12-29.md')).toBe(
        'Existing folder-note content'
      );
      expect(vault.createCalls).toHaveLength(0);
    });

    test('keeps same month in different years distinct for YYYY/[M]MM', async () => {
      const { vault, manager } = createHarness({
        folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
        identity: { ...DEFAULT_SETTINGS.identity, noteUuidAutoGenerate: false },
      });
      const mar2024 = vault.seedFile('Journal/Monthly/2024/M03.md', 'March 2024');
      const mar2026 = vault.seedFile('Journal/Monthly/2026/M03.md', 'March 2026');

      const journal = makeJournal({
        id: 'monthly-1',
        name: 'Monthly',
        periodicity: 'monthly',
        folder: 'Journal/Monthly',
        format: 'YYYY/[M]MM',
      });

      expect(await manager.openPeriodicNote(moment('2024-03-01', 'YYYY-MM-DD', true), journal)).toBe(mar2024);
      expect(await manager.openPeriodicNote(moment('2026-03-01', 'YYYY-MM-DD', true), journal)).toBe(mar2026);
      expect(vault.getContent('Journal/Monthly/2024/M03.md')).toBe('March 2024');
      expect(vault.getContent('Journal/Monthly/2026/M03.md')).toBe('March 2026');
      expect(vault.createCalls).toHaveLength(0);

      const allPaths = manager.getAllNotes(journal).map((f) => f.path).sort();
      expect(allPaths).toEqual([
        'Journal/Monthly/2024/M03.md',
        'Journal/Monthly/2026/M03.md',
      ]);
    });

    test('handles simultaneous opens for subfolder formats without racing on folders or files', async () => {
      const { vault, manager } = createHarness(
        {
          folderNotes: { enabled: false, autoGenerateBaseMoc: true, baseMocTemplate: '' },
          identity: { ...DEFAULT_SETTINGS.identity, noteUuidAutoGenerate: false },
        },
        { createDelayMs: 20, createFolderDelayMs: 15 }
      );
      const journal = makeJournal({ format: 'YYYY/MM/YYYY-MM-DD' });

      const jan1 = moment('2027-01-01', 'YYYY-MM-DD', true);
      const jan2 = moment('2027-01-02', 'YYYY-MM-DD', true);

      const [first, duplicate, secondDay] = await Promise.all([
        manager.openPeriodicNote(jan1, journal),
        manager.openPeriodicNote(jan1, journal),
        manager.openPeriodicNote(jan2, journal),
      ]);

      expect(first?.path).toBe('Journal/Daily/2027/01/2027-01-01.md');
      expect(duplicate).toBe(first);
      expect(secondDay?.path).toBe('Journal/Daily/2027/01/2027-01-02.md');
      expect(
        vault.createCalls.filter((c) => c.path === 'Journal/Daily/2027/01/2027-01-01.md')
      ).toHaveLength(1);
    });

    test('getAllNotes finds nested periodic notes and excludes attachments and unrelated notes', () => {
      const { vault, manager } = createHarness({
        folderNotes: { enabled: true, autoGenerateBaseMoc: false, baseMocTemplate: '' },
      });
      vault.seedFile('Journal/Daily/2025/12/2025-12-31.md', 'flat dec 31');
      vault.seedFile('Journal/Daily/2026/01/2026-01-01/2026-01-01.md', 'folder-note jan 1');
      vault.seedFile('Journal/Daily/2026/01/2026-01-01/attachment.md', 'unrelated inside date folder');
      vault.seedFile('Journal/Daily/2026/01/meeting-notes.md', 'unrelated note inside month folder');
      vault.seedFile('Journal/Daily/2026/01/photo.png', 'binary attachment');
      vault.seedFile('Journal/Daily/2026/01/01.md', 'month folder note, not a daily note');
      vault.seedFile('Journal/Daily/2025/02/2026-01-05.md', 'mismatched parent folder date');

      const journal = makeJournal({ format: 'YYYY/MM/YYYY-MM-DD', folderNoteMode: true });
      const allPaths = manager.getAllNotes(journal).map((f) => f.path).sort();

      expect(allPaths).toEqual([
        'Journal/Daily/2025/12/2025-12-31.md',
        'Journal/Daily/2026/01/2026-01-01/2026-01-01.md',
      ]);
    });

    test('supports bracketed literal text containing a slash in both note modes', async () => {
      const { vault, manager } = createHarness({
        folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
        identity: { ...DEFAULT_SETTINGS.identity, noteUuidAutoGenerate: false },
      });
      const flatJournal = makeJournal({
        folder: 'Journal',
        format: 'YYYY/[archive/daily]/YYYY-MM-DD',
        folderNoteMode: false,
      });
      const folderJournal = makeJournal({
        folder: 'Journal',
        format: 'YYYY/[archive/daily]/YYYY-MM-DD',
        folderNoteMode: true,
      });

      const flatNote = await manager.openPeriodicNote(
        moment('2026-12-29', 'YYYY-MM-DD', true),
        flatJournal
      );
      const folderNote = await manager.openPeriodicNote(
        moment('2026-12-30', 'YYYY-MM-DD', true),
        folderJournal
      );
      vault.seedFile('Journal/2026/other/daily/2026-12-31.md', 'wrong literal folder');

      expect(flatNote?.path).toBe('Journal/2026/archive/daily/2026-12-29.md');
      expect(folderNote?.path).toBe('Journal/2026/archive/daily/2026-12-30/2026-12-30.md');
      expect(manager.getAllNotes(flatJournal).map((f) => f.path).sort()).toEqual([
        'Journal/2026/archive/daily/2026-12-29.md',
        'Journal/2026/archive/daily/2026-12-30/2026-12-30.md',
      ]);
    });

    test('sets template {{title}} to the leaf note basename rather than the subfolder path', async () => {
      const { vault, manager } = createHarness({
        folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
        identity: { ...DEFAULT_SETTINGS.identity, noteUuidAutoGenerate: false },
      });
      vault.seedFile('Templates/Note.md', '# {{title}} ({{date}})\n');

      const daily = makeJournal({
        folder: 'Journal/Daily',
        format: 'YYYY/MM/YYYY-MM-DD',
        templatePath: 'Templates/Note.md',
      });
      const monthly = makeJournal({
        id: 'monthly-1',
        name: 'Monthly',
        periodicity: 'monthly',
        folder: 'Journal/Monthly',
        format: 'YYYY/[M]MM',
        templatePath: 'Templates/Note.md',
      });

      await manager.openPeriodicNote(moment('2026-12-29', 'YYYY-MM-DD', true), daily);
      await manager.openPeriodicNote(moment('2026-03-01', 'YYYY-MM-DD', true), monthly);

      expect(vault.getContent('Journal/Daily/2026/12/2026-12-29.md')).toBe(
        '# 2026-12-29 (2026-12-29)\n'
      );
      expect(vault.getContent('Journal/Monthly/2026/M03.md')).toBe('# M03 (2026-03-01)\n');
    });
  });

  describe('sync arrival during note creation', () => {
    test('opens the synced note instead of failing when it arrives during confirmCreate', async () => {
      const { vault, manager } = createHarness({
        folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
        identity: { ...DEFAULT_SETTINGS.identity, noteUuidAutoGenerate: true },
      });
      const journal = makeJournal();
      const syncedContent = '---\ndnngId: synced-uuid-1\n---\nSynced from computer.\n';

      const opened = await manager.openPeriodicNote(moment('2026-12-30', 'YYYY-MM-DD', true), journal, {
        confirmCreate: async () => {
          vault.seedFile('Journal/Daily/2026-12-30.md', syncedContent);
          return true;
        },
      });

      expect(opened?.path).toBe('Journal/Daily/2026-12-30.md');
      expect(vault.openedFiles.map((f) => f.path)).toEqual(['Journal/Daily/2026-12-30.md']);
      expect(vault.createCalls).toHaveLength(0);
      expect(vault.getContent('Journal/Daily/2026-12-30.md')).toBe(syncedContent);
    });

    test('opens the synced note instead of rejecting when vault.create hits File already exists', async () => {
      const { vault, app, manager } = createHarness({
        folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
        identity: { ...DEFAULT_SETTINGS.identity, noteUuidAutoGenerate: true },
      });
      const journal = makeJournal();
      const syncedContent = '---\ndnngId: synced-uuid-2\n---\nSynced right before vault.create.\n';

      const origCreate = app.vault.create.bind(app.vault);
      app.vault.create = async (p: string, content: string) => {
        if (p === 'Journal/Daily/2026-12-30.md' && !vault.files.has(p)) {
          vault.seedFile(p, syncedContent);
        }
        return origCreate(p, content);
      };

      const opened = await manager.openPeriodicNote(moment('2026-12-30', 'YYYY-MM-DD', true), journal);

      expect(opened?.path).toBe('Journal/Daily/2026-12-30.md');
      expect(vault.openedFiles.map((f) => f.path)).toEqual(['Journal/Daily/2026-12-30.md']);
      expect(vault.getContent('Journal/Daily/2026-12-30.md')).toBe(syncedContent);
    });

    test('waits briefly for the vault index when an external file arrives before Obsidian indexes it', async () => {
      const { vault, app, manager } = createHarness({
        folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
        identity: { ...DEFAULT_SETTINGS.identity, noteUuidAutoGenerate: true },
      });
      const journal = makeJournal();
      const syncedContent = '---\ndnngId: synced-uuid-3\n---\nArrived on disk before watcher fired.\n';

      app.vault.create = async (p: string) => {
        setTimeout(() => {
          const seeded = vault.seedFile(p, syncedContent);
          vault.triggerVaultEvent('create', seeded);
        }, 25);
        throw new Error('File already exists.');
      };

      const opened = await manager.openPeriodicNote(moment('2026-12-30', 'YYYY-MM-DD', true), journal);

      expect(opened?.path).toBe('Journal/Daily/2026-12-30.md');
      expect(vault.openedFiles.map((f) => f.path)).toEqual(['Journal/Daily/2026-12-30.md']);
      expect(vault.getContent('Journal/Daily/2026-12-30.md')).toBe(syncedContent);
    });

    test('absorbs concurrent folder and .base creation races from sync', async () => {
      const { vault, app, manager } = createHarness({
        folderNotes: { enabled: false, autoGenerateBaseMoc: true, baseMocTemplate: '' },
        identity: { ...DEFAULT_SETTINGS.identity, noteUuidAutoGenerate: false },
      });
      const journal = makeJournal();

      const origCreateFolder = app.vault.createFolder.bind(app.vault);
      app.vault.createFolder = async (p: string) => {
        if (p === 'Journal/Daily' && !vault.folders.has(p)) {
          vault.seedFolder(p);
        }
        return origCreateFolder(p);
      };
      const origCreate = app.vault.create.bind(app.vault);
      app.vault.create = async (p: string, content: string) => {
        if (p === 'Journal/Daily/Daily.base' && !vault.files.has(p)) {
          vault.seedFile(p, 'synced base');
        }
        return origCreate(p, content);
      };

      const opened = await manager.openPeriodicNote(moment('2026-12-30', 'YYYY-MM-DD', true), journal);

      expect(opened?.path).toBe('Journal/Daily/2026-12-30.md');
      expect(vault.getContent('Journal/Daily/Daily.base')).toBe('synced base');
    });

    test('does not overwrite an existing creator frontmatter field if a synced note arrives before processFrontMatter', async () => {
      const { vault, app, manager, userRegistry } = createHarness({
        folderNotes: { enabled: false, autoGenerateBaseMoc: false, baseMocTemplate: '' },
        identity: {
          ...DEFAULT_SETTINGS.identity,
          enabled: true,
          autoSetCreator: true,
          creatorFieldName: 'creator',
          noteUuidAutoGenerate: true,
        },
      });
      userRegistry.getCreatorValue.mockReturnValue('[[Bob]]');
      const journal = makeJournal();

      const origPfm = app.fileManager.processFrontMatter.bind(app.fileManager);
      app.fileManager.processFrontMatter = async (file: any, fn: (fm: Record<string, any>) => void) => {
        // Simulate remote synced file arriving right before processFrontMatter runs
        const entry = vault.files.get(file.path);
        if (entry) {
          entry.content = '---\ncreator: ["[[Alice]]"]\ndnngId: alice-uuid\n---\nAlice words.\n';
        }
        return origPfm(file, fn);
      };

      await manager.openPeriodicNote(moment('2026-12-30', 'YYYY-MM-DD', true), journal);

      const finalContent = vault.getContent('Journal/Daily/2026-12-30.md') ?? '';
      expect(finalContent).toContain('[[Alice]]');
      expect(finalContent).not.toContain('[[Bob]]');
      expect(finalContent).toContain('Alice words.');
    });
  });
});
