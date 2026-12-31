import { App, Notice, Platform, TFile, TFolder, normalizePath } from 'obsidian';
import type { DailyNotesNGSettings, JournalDefinition } from '../settings/types';
import type { JournalResolver } from '../identity/JournalResolver';
import type { UserRegistry } from '../identity/UserRegistry';
import type { NoteUuidService } from '../identity/NoteUuidService';
import type { TemplateEngine } from '../templates/TemplateEngine';
import type { TemplaterBridge } from '../templates/TemplaterBridge';
import { buildTemplateContext } from '../templates/templateVariables';
import { DEFAULT_BASE_MOC_TEMPLATE } from '../constants';
import { confirmCreateTodayOnMobile } from '../calendar/ConfirmCreateModal';
import { parseNotePath, today } from './dateUtils';
import {
  askWeeklyNoteOwnerModal,
  formatIsoWeekRange,
  getLegacyWeeklyFilenames,
  getPossibleIsoWeeksForWeeklyFilename,
  legacyWeeklyLocale,
  usesLegacyWeeklyLookup,
  type WeeklyDisambiguationRequest,
} from './legacyWeekly';
import type { DebugLog } from '../utils/debug';

export interface PeriodicNoteManagerOptions {
  saveSettings?: () => Promise<void>;
  askWeeklyNoteOwner?: (request: WeeklyDisambiguationRequest) => Promise<string | null>;
}

/** Resolve per-journal override vs global setting. */
function resolve<T>(journalValue: T | undefined, globalValue: T): T {
  return journalValue !== undefined ? journalValue : globalValue;
}

export interface OpenPeriodicNoteOptions {
  /** Open the note in a new tab instead of the active tab. Defaults to false. */
  newLeaf?: boolean;
  /** Asked right before a new note is created. Nothing is created when it resolves to false. */
  confirmCreate?: () => Promise<boolean>;
}

/**
 * Core manager for creating, opening, and navigating periodic notes.
 * All behavior settings are resolved per-journal: journal override ?? global default.
 */
export class PeriodicNoteManager {
  private inFlightOpens = new Map<string, Promise<TFile | null>>();
  private inFlightFolders = new Map<string, Promise<void>>();
  private inFlightBaseMocs = new Map<string, Promise<void>>();
  private inFlightDisambiguations = new Map<string, Promise<string | null>>();

  constructor(
    private app: App,
    private settings: DailyNotesNGSettings,
    private journalResolver: JournalResolver,
    private userRegistry: UserRegistry,
    private noteUuidService: NoteUuidService,
    private templateEngine: TemplateEngine,
    private templaterBridge: TemplaterBridge,
    private debug: DebugLog,
    private options: PeriodicNoteManagerOptions = {}
  ) {}

  async openPeriodicNote(
    date: moment.Moment,
    journal: JournalDefinition,
    options?: OpenPeriodicNoteOptions
  ): Promise<TFile | null> {
    if (!journal.enabled) {
      await this.debug.warn('PeriodicNoteManager', `Journal "${journal.name}" is disabled, skipping`);
      return null;
    }

    const folder = this.journalResolver.resolveFolder(journal);
    const filename = date.format(journal.format);
    const useFolderNotes = resolve(journal.folderNoteMode, this.settings.folderNotes.enabled);
    const path = this.resolveNotePath(folder, filename, useFolderNotes);
    const alternatePath = this.resolveNotePath(folder, filename, !useFolderNotes);

    const pending = this.inFlightOpens.get(path) ?? this.inFlightOpens.get(alternatePath);
    if (pending) {
      return pending;
    }

    const newLeaf = options?.newLeaf ?? false;
    const shouldConfirmTodayOnMobile =
      Platform.isMobile &&
      (this.settings.confirmCreateTodayOnMobile ?? true) &&
      journal.periodicity === 'daily' &&
      isSameLocalDay(date, today());

    const task = this.openPeriodicNoteImpl(
      date,
      journal,
      folder,
      filename,
      useFolderNotes,
      path,
      newLeaf,
      options?.confirmCreate,
      shouldConfirmTodayOnMobile
    );
    this.inFlightOpens.set(path, task);
    try {
      return await task;
    } finally {
      this.inFlightOpens.delete(path);
    }
  }

  private async openPeriodicNoteImpl(
    date: moment.Moment,
    journal: JournalDefinition,
    folder: string,
    filename: string,
    useFolderNotes: boolean,
    path: string,
    newLeaf: boolean,
    confirmCreate?: () => Promise<boolean>,
    shouldConfirmTodayOnMobile = false
  ): Promise<TFile | null> {
    await this.debug.log('PeriodicNoteManager', 'openPeriodicNote called', {
      journal: journal.name,
      scope: journal.scope,
      ownerPath: journal.ownerPath,
      date: date.format(),
      folder,
      filename,
      path,
      useFolderNotes,
    });

    // Check if note already exists (checks both flat and folder-note paths)
    const existing = usesLegacyWeeklyLookup(journal)
      ? await this.resolveLegacyWeeklyOpen(date, journal, folder, filename, useFolderNotes)
      : this.findExistingNote(folder, filename, useFolderNotes);
    if (existing === 'abort') return null;
    if (existing) {
      await this.debug.log('PeriodicNoteManager', 'Found existing note', { path: existing.path });
      await this.ensureBaseMoc(folder, journal);
      await this.openFile(existing, newLeaf);
      return existing;
    }

    if (shouldConfirmTodayOnMobile) {
      const outcome = await confirmCreateTodayOnMobile(
        this.app,
        date,
        journal,
        () => this.findExistingNote(folder, filename, useFolderNotes)
      );
      if (outcome === 'cancel') return null;

      const existingAfterConfirm = this.findExistingNote(folder, filename, useFolderNotes);
      if (existingAfterConfirm) {
        await this.debug.log('PeriodicNoteManager', 'Found note that arrived during mobile confirmation', { path: existingAfterConfirm.path });
        await this.ensureBaseMoc(folder, journal);
        await this.openFile(existingAfterConfirm, newLeaf);
        return existingAfterConfirm;
      }
      if (outcome === 'arrived') return null;
    } else if (confirmCreate) {
      if (!(await confirmCreate())) return null;

      // Re-check after confirmation in case the note arrived through sync while the dialog was open
      const existingAfterConfirm = usesLegacyWeeklyLookup(journal)
        ? await this.resolveLegacyWeeklyOpen(date, journal, folder, filename, useFolderNotes)
        : this.findExistingNote(folder, filename, useFolderNotes);
      if (existingAfterConfirm === 'abort') return null;
      if (existingAfterConfirm) {
        await this.debug.log('PeriodicNoteManager', 'Found note that arrived during confirmation', { path: existingAfterConfirm.path });
        await this.ensureBaseMoc(folder, journal);
        await this.openFile(existingAfterConfirm, newLeaf);
        return existingAfterConfirm;
      }
    }

    await this.debug.log('PeriodicNoteManager', 'No existing note found, creating new', { path });

    // Ensure the periodic folder and .base MOC exist
    await this.ensureFolderExists(folder);
    await this.ensureBaseMoc(folder, journal);

    // Ensure date-format subfolders and any folder-note directory exist
    const parentDir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
    if (parentDir && parentDir !== folder) {
      await this.ensureFolderExists(parentDir);
    }

    let content = '';

    // Apply template if configured
    if (journal.templatePath) {
      const personName = this.journalResolver.getCurrentPersonName();
      const context = buildTemplateContext(this.extractNoteTitle(filename), date, personName ?? undefined);
      const useTemplater = resolve(journal.useTemplater, this.settings.templates.useTemplater);

      if (useTemplater && this.templaterBridge.isAvailable()) {
        const templateFile = this.app.vault.getAbstractFileByPath(journal.templatePath);
        if (templateFile instanceof TFile) {
          content = await this.app.vault.read(templateFile);
        }
      } else {
        content = await this.templateEngine.processTemplate(journal.templatePath, context);
      }
    }

    // Re-check right before creating in case the note arrived (including in the alternate layout) during setup
    const arrivedBeforeCreate = this.findExistingNote(folder, filename, useFolderNotes);
    if (arrivedBeforeCreate) {
      await this.debug.log('PeriodicNoteManager', 'Found note that arrived before file creation', { path: arrivedBeforeCreate.path });
      await this.openFile(arrivedBeforeCreate, newLeaf);
      return arrivedBeforeCreate;
    }

    // Create the file (if it arrived through sync at the same moment, open the synced file instead)
    let newFile: TFile;
    try {
      newFile = await this.app.vault.create(path, content);
    } catch (err) {
      const synced = isAlreadyExistsError(err)
        ? await this.waitForSyncedFile(folder, filename, useFolderNotes)
        : this.findExistingNote(folder, filename, useFolderNotes);
      if (synced) {
        await this.debug.log('PeriodicNoteManager', 'Opened synced note after create race', { path: synced.path });
        await this.openFile(synced, newLeaf);
        return synced;
      }
      throw err;
    }

    if (usesLegacyWeeklyLookup(journal) && getPossibleIsoWeeksForWeeklyFilename(filename, legacyWeeklyLocale(journal) || undefined).length > 1) {
      journal.legacyWeeklyResolutions = { ...journal.legacyWeeklyResolutions, [filename]: filename };
      await this.options.saveSettings?.();
    }

    // Add frontmatter via processFrontMatter
    const autoCreator = resolve(journal.autoSetCreator, this.settings.identity.autoSetCreator);
    const creatorField = resolve(journal.creatorFieldName, this.settings.identity.creatorFieldName);
    const autoUuid = resolve(journal.autoGenerateUuid, this.settings.identity.noteUuidAutoGenerate);
    const uuidProp = resolve(journal.uuidProperty, this.settings.identity.noteUuidProperty);

    const needsFrontmatter = (this.settings.identity.enabled && autoCreator) || (autoUuid && uuidProp);
    await this.debug.log('PeriodicNoteManager', 'Frontmatter resolution', {
      autoCreator,
      creatorField,
      autoUuid,
      uuidProp,
      identityEnabled: this.settings.identity.enabled,
      needsFrontmatter,
    });
    if (needsFrontmatter) {
      await this.app.fileManager.processFrontMatter(newFile, (fm) => {
        if (this.settings.identity.enabled && autoCreator) {
          const creatorValue = this.userRegistry.getCreatorValue();
          const existingCreator = fm[creatorField];
          const hasCreator = Array.isArray(existingCreator) ? existingCreator.length > 0 : Boolean(existingCreator);
          if (creatorValue && !hasCreator) {
            fm[creatorField] = [creatorValue];
          }
        }
        if (autoUuid && uuidProp) {
          if (!fm[uuidProp]) {
            fm[uuidProp] = this.noteUuidService.generateUuid();
          }
        }
      });
    }

    // Let Templater process the file after creation
    const useTemplater = resolve(journal.useTemplater, this.settings.templates.useTemplater);
    const shouldUseTemplater = Boolean(journal.templatePath && useTemplater && this.templaterBridge.isAvailable());
    if (shouldUseTemplater) {
      await this.templaterBridge.processFile(newFile);
    }

    await this.openFile(newFile, newLeaf);

    if (shouldUseTemplater) {
      await this.templaterBridge.jumpToCursor(newFile);
    }
    return newFile;
  }

  getExistingNote(date: moment.Moment, journal: JournalDefinition): TFile | null {
    if (!journal.enabled) return null;
    const folder = this.journalResolver.resolveFolder(journal);
    const filename = date.format(journal.format);
    const useFolderNotes = resolve(journal.folderNoteMode, this.settings.folderNotes.enabled);
    if (usesLegacyWeeklyLookup(journal)) {
      return this.findCertainLegacyWeeklyNote(date, journal, folder, filename, useFolderNotes);
    }
    return this.findExistingNote(folder, filename, useFolderNotes);
  }

  getAllNotes(journal: JournalDefinition): TFile[] {
    if (!journal.enabled) return [];

    const folder = this.journalResolver.resolveFolder(journal);
    const folderObj = this.app.vault.getAbstractFileByPath(folder);
    if (!(folderObj instanceof TFolder)) return [];

    const notes: TFile[] = [];
    this.collectMatchingNotes(folderObj, folder, journal.format, legacyWeeklyLocale(journal), notes);
    return notes;
  }

  private collectMatchingNotes(
    dir: TFolder,
    rootFolder: string,
    format: string,
    legacyLocale: string | false,
    results: TFile[]
  ): void {
    for (const child of dir.children) {
      if (child instanceof TFolder) {
        this.collectMatchingNotes(child, rootFolder, format, legacyLocale, results);
      } else if (
        child instanceof TFile &&
        child.extension === 'md' &&
        parseNotePath(child.path, rootFolder, format, legacyLocale) !== null
      ) {
        results.push(child);
      }
    }
  }

  private findCertainLegacyWeeklyNote(
    date: moment.Moment, journal: JournalDefinition, folder: string, requestedWeek: string, useFolderNotes: boolean
  ): TFile | null {
    const res = journal.legacyWeeklyResolutions;
    for (const name of [requestedWeek, ...getLegacyWeeklyFilenames(date, legacyWeeklyLocale(journal) || undefined)]) {
      const file = this.findExistingNote(folder, name, useFolderNotes);
      if (!file) continue;
      const possible = getPossibleIsoWeeksForWeeklyFilename(name, legacyWeeklyLocale(journal) || undefined);
      if (res?.[name] === requestedWeek || (possible.length === 1 && possible[0] === requestedWeek)) return file;
    }
    return null;
  }

  private async resolveLegacyWeeklyOpen(
    date: moment.Moment, journal: JournalDefinition, folder: string, requestedWeek: string, useFolderNotes: boolean
  ): Promise<TFile | 'abort' | null> {
    const entries = [requestedWeek, ...getLegacyWeeklyFilenames(date, legacyWeeklyLocale(journal) || undefined)].map((name) => ({
      name, file: this.findExistingNote(folder, name, useFolderNotes),
    }));

    let staleRemoved = false;
    for (const { name, file } of entries) {
      if (!file && journal.legacyWeeklyResolutions?.[name]) {
        delete journal.legacyWeeklyResolutions[name];
        staleRemoved = true;
      }
    }
    if (staleRemoved) await this.options.saveSettings?.();

    const [canonical, ...legacyEntries] = entries;
    let canonicalBlockedBy: string | null = null;

    if (canonical.file) {
      const confirmedLegacy = legacyEntries.find((e) => e.file && journal.legacyWeeklyResolutions?.[e.name] === requestedWeek);
      if (confirmedLegacy?.file) return confirmedLegacy.file;
      const owner = await this.resolveCandidateOwner(canonical.file, canonical.name, journal, requestedWeek);
      if (!owner) return 'abort';
      if (owner === requestedWeek) return canonical.file;
      canonicalBlockedBy = owner;
    }

    for (const { name, file } of legacyEntries) {
      if (!file) continue;
      const owner = await this.resolveCandidateOwner(file, name, journal, requestedWeek);
      if (!owner) return 'abort';
      if (owner === requestedWeek) return file;
    }

    if (canonical.file && canonicalBlockedBy) {
      new Notice(
        `Could not create a weekly note for ${formatIsoWeekRange(requestedWeek)} because ` +
        `${canonical.file.name} is already used for ${formatIsoWeekRange(canonicalBlockedBy)}. ` +
        `Rename or move that file first to keep both weeks separate.`,
        10000
      );
      return 'abort';
    }
    return null;
  }

  private async resolveCandidateOwner(
    file: TFile, candidateName: string, journal: JournalDefinition, requestedWeek: string
  ): Promise<string | null> {
    const possible = getPossibleIsoWeeksForWeeklyFilename(candidateName, legacyWeeklyLocale(journal) || undefined);
    if (possible.length <= 1) return possible[0] ?? requestedWeek;
    const remembered = journal.legacyWeeklyResolutions?.[candidateName];
    if (remembered && possible.includes(remembered)) return remembered;

    const otherWeek = possible.find((w) => w !== requestedWeek)!;
    const key = `${journal.id}::${candidateName}`;
    let pending = this.inFlightDisambiguations.get(key);
    if (!pending) {
      const ask = this.options.askWeeklyNoteOwner ?? ((req) => askWeeklyNoteOwnerModal(this.app, req));
      pending = (async () => {
        const chosen = await ask({
          file, journal, requestedWeek, otherWeek,
          requestedLabel: formatIsoWeekRange(requestedWeek),
          otherLabel: formatIsoWeekRange(otherWeek),
        });
        if (chosen) {
          journal.legacyWeeklyResolutions = { ...journal.legacyWeeklyResolutions, [candidateName]: chosen };
          await this.options.saveSettings?.();
        }
        return chosen;
      })().finally(() => this.inFlightDisambiguations.delete(key));
      this.inFlightDisambiguations.set(key, pending);
    }
    return pending;
  }

  /**
   * Resolve whether this journal uses folder-note mode.
   * Exported so settings UI can use it for the file tree preview.
   */
  isFolderNoteMode(journal: JournalDefinition): boolean {
    return resolve(journal.folderNoteMode, this.settings.folderNotes.enabled);
  }

  isBaseMocEnabled(journal: JournalDefinition): boolean {
    return resolve(journal.autoGenerateBaseMoc, this.settings.folderNotes.autoGenerateBaseMoc);
  }

  private extractNoteTitle(filename: string): string {
    const clean = normalizePath(filename);
    return clean.split('/').pop() ?? clean;
  }

  private resolveNotePath(folder: string, filename: string, useFolderNotes: boolean): string {
    const clean = normalizePath(filename);
    if (useFolderNotes) {
      return normalizePath(`${folder}/${clean}/${this.extractNoteTitle(clean)}.md`);
    }
    return normalizePath(`${folder}/${clean}.md`);
  }

  private findExistingNote(folder: string, filename: string, useFolderNotes: boolean): TFile | null {
    const primaryPath = this.resolveNotePath(folder, filename, useFolderNotes);
    const primary = this.app.vault.getAbstractFileByPath(primaryPath);
    if (primary instanceof TFile) return primary;

    const fallbackPath = this.resolveNotePath(folder, filename, !useFolderNotes);
    const fallback = this.app.vault.getAbstractFileByPath(fallbackPath);
    if (fallback instanceof TFile) return fallback;

    return null;
  }

  private async ensureBaseMoc(folder: string, journal: JournalDefinition): Promise<void> {
    const autoMoc = resolve(journal.autoGenerateBaseMoc, this.settings.folderNotes.autoGenerateBaseMoc);
    if (!autoMoc) return;

    const folderName = folder.split('/').pop() ?? 'Index';
    const basePath = normalizePath(`${folder}/${folderName}.base`);

    if (this.app.vault.getAbstractFileByPath(basePath)) return;

    const pending = this.inFlightBaseMocs.get(basePath);
    if (pending) {
      await pending;
      return;
    }

    const template = this.settings.folderNotes.baseMocTemplate || DEFAULT_BASE_MOC_TEMPLATE;
    const task = (async () => {
      if (this.app.vault.getAbstractFileByPath(basePath)) return;
      try {
        await this.app.vault.create(basePath, template);
        await this.debug.log('Created .base MOC', { basePath });
      } catch (err) {
        if (!isAlreadyExistsError(err) && !this.app.vault.getAbstractFileByPath(basePath)) {
          throw err;
        }
      }
    })();

    this.inFlightBaseMocs.set(basePath, task);
    try {
      await task;
    } finally {
      this.inFlightBaseMocs.delete(basePath);
    }
  }

  private async ensureFolderExists(folderPath: string): Promise<void> {
    const normalized = normalizePath(folderPath);
    if (!normalized || this.app.vault.getAbstractFileByPath(normalized)) return;

    const parts = normalized.split('/');
    let current = '';
    for (const part of parts) {
      current = current ? `${current}/${part}` : part;
      if (this.app.vault.getAbstractFileByPath(current)) continue;

      const pending = this.inFlightFolders.get(current);
      if (pending) {
        await pending;
        continue;
      }

      const target = current;
      const task = (async () => {
        if (!this.app.vault.getAbstractFileByPath(target)) {
          try {
            await this.app.vault.createFolder(target);
          } catch (err) {
            if (!isAlreadyExistsError(err) && !this.app.vault.getAbstractFileByPath(target)) {
              throw err;
            }
          }
        }
      })();

      this.inFlightFolders.set(target, task);
      try {
        await task;
      } finally {
        this.inFlightFolders.delete(target);
      }
    }
  }

  private async waitForSyncedFile(
    folder: string,
    filename: string,
    useFolderNotes: boolean,
    timeoutMs = 1500
  ): Promise<TFile | null> {
    const immediate = this.findExistingNote(folder, filename, useFolderNotes);
    if (immediate) return immediate;

    return await new Promise<TFile | null>((resolvePromise) => {
      let settled = false;
      let ref: any = null;
      let pollTimer: ReturnType<typeof setInterval> | null = null;
      let timeoutTimer: ReturnType<typeof setTimeout> | null = null;

      const finish = (file: TFile | null) => {
        if (settled) return;
        settled = true;
        if (ref && typeof this.app.vault.offref === 'function') {
          this.app.vault.offref(ref);
        }
        if (pollTimer !== null) clearInterval(pollTimer);
        if (timeoutTimer !== null) clearTimeout(timeoutTimer);
        resolvePromise(file);
      };

      const check = () => {
        const found = this.findExistingNote(folder, filename, useFolderNotes);
        if (found) finish(found);
      };

      if (typeof this.app.vault.on === 'function') {
        ref = this.app.vault.on('create', check);
      }
      pollTimer = setInterval(check, 25);
      timeoutTimer = setTimeout(() => finish(this.findExistingNote(folder, filename, useFolderNotes)), timeoutMs);
      check();
    });
  }

  private async openFile(file: TFile, newLeaf = false): Promise<void> {
    const leaf = this.app.workspace.getLeaf(newLeaf ? 'tab' : false);
    await leaf.openFile(file);
  }
}

function isSameLocalDay(a: moment.Moment, b: moment.Moment): boolean {
  return a.year() === b.year() && a.month() === b.month() && a.date() === b.date();
}

function isAlreadyExistsError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /already exists|eexist/i.test(msg);
}
