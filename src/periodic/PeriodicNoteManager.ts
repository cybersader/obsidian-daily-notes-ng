import { App, TFile, TFolder, normalizePath } from 'obsidian';
import type { DailyNotesNGSettings, JournalDefinition } from '../settings/types';
import type { JournalResolver } from '../identity/JournalResolver';
import type { UserRegistry } from '../identity/UserRegistry';
import type { NoteUuidService } from '../identity/NoteUuidService';
import type { TemplateEngine } from '../templates/TemplateEngine';
import type { TemplaterBridge } from '../templates/TemplaterBridge';
import { buildTemplateContext } from '../templates/templateVariables';
import { DEFAULT_BASE_MOC_TEMPLATE } from '../constants';
import { parseNotePath } from './dateUtils';
import type { DebugLog } from '../utils/debug';

/** Resolve per-journal override vs global setting. */
function resolve<T>(journalValue: T | undefined, globalValue: T): T {
  return journalValue !== undefined ? journalValue : globalValue;
}

export interface OpenPeriodicNoteOptions {
  /** Open the note in a new tab instead of the active tab. Defaults to false. */
  newLeaf?: boolean;
}

/**
 * Core manager for creating, opening, and navigating periodic notes.
 * All behavior settings are resolved per-journal: journal override ?? global default.
 */
export class PeriodicNoteManager {
  private inFlightOpens = new Map<string, Promise<TFile | null>>();
  private inFlightFolders = new Map<string, Promise<void>>();
  private inFlightBaseMocs = new Map<string, Promise<void>>();

  constructor(
    private app: App,
    private settings: DailyNotesNGSettings,
    private journalResolver: JournalResolver,
    private userRegistry: UserRegistry,
    private noteUuidService: NoteUuidService,
    private templateEngine: TemplateEngine,
    private templaterBridge: TemplaterBridge,
    private debug: DebugLog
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
    const task = this.openPeriodicNoteImpl(date, journal, folder, filename, useFolderNotes, path, newLeaf);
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
    newLeaf: boolean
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
    const existing = this.findExistingNote(folder, filename, useFolderNotes);
    if (existing) {
      await this.debug.log('PeriodicNoteManager', 'Found existing note', { path: existing.path });
      await this.ensureBaseMoc(folder, journal);
      await this.openFile(existing, newLeaf);
      return existing;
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

    // Create the file
    const newFile = await this.app.vault.create(path, content);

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
          if (creatorValue) {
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
    if (journal.templatePath && useTemplater && this.templaterBridge.isAvailable()) {
      await this.templaterBridge.processFile(newFile);
    }

    await this.openFile(newFile, newLeaf);
    return newFile;
  }

  getExistingNote(date: moment.Moment, journal: JournalDefinition): TFile | null {
    if (!journal.enabled) return null;
    const folder = this.journalResolver.resolveFolder(journal);
    const filename = date.format(journal.format);
    const useFolderNotes = resolve(journal.folderNoteMode, this.settings.folderNotes.enabled);
    return this.findExistingNote(folder, filename, useFolderNotes);
  }

  getAllNotes(journal: JournalDefinition): TFile[] {
    if (!journal.enabled) return [];

    const folder = this.journalResolver.resolveFolder(journal);
    const folderObj = this.app.vault.getAbstractFileByPath(folder);
    if (!(folderObj instanceof TFolder)) return [];

    const notes: TFile[] = [];
    this.collectMatchingNotes(folderObj, folder, journal.format, notes);
    return notes;
  }

  private collectMatchingNotes(
    dir: TFolder,
    rootFolder: string,
    format: string,
    results: TFile[]
  ): void {
    for (const child of dir.children) {
      if (child instanceof TFolder) {
        this.collectMatchingNotes(child, rootFolder, format, results);
      } else if (
        child instanceof TFile &&
        child.extension === 'md' &&
        parseNotePath(child.path, rootFolder, format) !== null
      ) {
        results.push(child);
      }
    }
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
      await this.app.vault.create(basePath, template);
      await this.debug.log('Created .base MOC', { basePath });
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
          await this.app.vault.createFolder(target);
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

  private async openFile(file: TFile, newLeaf = false): Promise<void> {
    const leaf = this.app.workspace.getLeaf(newLeaf ? 'tab' : false);
    await leaf.openFile(file);
  }
}
