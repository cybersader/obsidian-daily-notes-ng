import { TFile, TFolder, normalizePath } from 'obsidian';

export interface FakeVaultOptions {
  /** Artificial delay in ms before `create` finishes, to test concurrent opens. */
  createDelayMs?: number;
  /** Artificial delay in ms before `createFolder` finishes. */
  createFolderDelayMs?: number;
  /** Optional Templater plugin stub returned by app.plugins.getPlugin('templater-obsidian'). */
  templaterPlugin?: any;
  /** Optional per-vault localStorage values returned by app.loadLocalStorage(key). */
  localStorage?: Record<string, any>;
}

/**
 * In-memory fake Obsidian Vault + App for note-safety tests.
 * Mirrors Obsidian's core invariants:
 * - `vault.create` throws if the path already exists.
 * - `vault.createFolder` throws if the folder already exists.
 * - File contents are stored in memory so tests can assert exact contents
 *   and detect silent overwrites, duplicates, or wrong paths.
 */
interface VaultEventRef {
  event: string;
  callback: (...args: any[]) => void;
}

export class FakeVault {
  readonly files = new Map<string, { file: TFile; content: string }>();
  readonly folders = new Map<string, TFolder>();
  readonly openedFiles: TFile[] = [];
  readonly openedLeaves: { file: TFile; newLeaf: boolean | 'tab' | 'split' | 'window' }[] = [];
  createCalls: { path: string; content: string }[] = [];
  modifyCalls: { path: string; content: string }[] = [];
  createFolderCalls: string[] = [];

  private activeFile: TFile | null = null;
  private createDelayMs: number;
  private createFolderDelayMs: number;
  private templaterPlugin: any;
  private localStorageData: Record<string, any>;
  private vaultListeners = new Set<VaultEventRef>();

  constructor(options: FakeVaultOptions = {}) {
    this.createDelayMs = options.createDelayMs ?? 0;
    this.createFolderDelayMs = options.createFolderDelayMs ?? 0;
    this.templaterPlugin = options.templaterPlugin ?? null;
    this.localStorageData = { ...(options.localStorage ?? {}) };
    // Root folder always exists
    this.folders.set('', new TFolder(''));
  }

  setCreateDelay(ms: number): void {
    this.createDelayMs = ms;
  }

  setActiveFile(file: TFile | null): void {
    this.activeFile = file;
  }

  setTemplaterPlugin(plugin: any): void {
    this.templaterPlugin = plugin;
  }

  /** Seed an existing folder (and its parent folders) directly in the vault. */
  seedFolder(rawPath: string): TFolder {
    const path = normalizePath(rawPath);
    if (!path) return this.folders.get('')!;

    const existing = this.folders.get(path);
    if (existing) return existing;

    const parts = path.split('/');
    let current = '';
    let parent = this.folders.get('')!;

    for (const part of parts) {
      current = current ? `${current}/${part}` : part;
      let folder = this.folders.get(current);
      if (!folder) {
        folder = new TFolder(current);
        folder.parent = parent;
        parent.children.push(folder);
        this.folders.set(current, folder);
      }
      parent = folder;
    }

    return parent;
  }

  /** Seed an existing file (creating parent folders as needed) directly in the vault. */
  seedFile(rawPath: string, content: string): TFile {
    const path = normalizePath(rawPath);
    if (this.files.has(path)) {
      throw new Error(`Cannot seed duplicate file: ${path}`);
    }

    const parentPath = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
    const parent = this.seedFolder(parentPath);

    const file = new TFile(path);
    file.parent = parent;
    parent.children.push(file);
    this.files.set(path, { file, content });
    return file;
  }

  getContent(rawPath: string): string | undefined {
    return this.files.get(normalizePath(rawPath))?.content;
  }

  getFilePaths(): string[] {
    return Array.from(this.files.keys()).sort();
  }

  getFolderPaths(): string[] {
    return Array.from(this.folders.keys()).filter(Boolean).sort();
  }

  get activeListenerCount(): number {
    return this.vaultListeners.size;
  }

  triggerVaultEvent(event: string, ...args: any[]): void {
    for (const ref of Array.from(this.vaultListeners)) {
      if (ref.event === event) {
        ref.callback(...args);
      }
    }
  }

  /** Rename a seeded/created file and emit the vault 'rename' event. */
  renameFile(oldRawPath: string, newRawPath: string): TFile {
    const oldPath = normalizePath(oldRawPath);
    const newPath = normalizePath(newRawPath);
    const entry = this.files.get(oldPath);
    if (!entry) throw new Error(`File not found for rename: ${oldPath}`);
    if (this.files.has(newPath)) throw new Error(`Target already exists: ${newPath}`);

    const { file, content } = entry;
    if (file.parent) {
      file.parent.children = file.parent.children.filter((c) => c !== file);
    }
    this.files.delete(oldPath);

    const newParentPath = newPath.includes('/') ? newPath.slice(0, newPath.lastIndexOf('/')) : '';
    const newParent = this.seedFolder(newParentPath);

    const updated = new TFile(newPath);
    file.path = updated.path;
    file.name = updated.name;
    file.basename = updated.basename;
    file.extension = updated.extension;
    file.parent = newParent;
    newParent.children.push(file);
    this.files.set(newPath, { file, content });

    this.triggerVaultEvent('rename', file, oldPath);
    return file;
  }

  /** Build a fake Obsidian App wired to this in-memory vault. */
  createApp(): any {
    const self = this;

    return {
      vault: {
        getAbstractFileByPath(rawPath: string): TFile | TFolder | null {
          const path = normalizePath(rawPath);
          const fileEntry = self.files.get(path);
          if (fileEntry) return fileEntry.file;
          const folder = self.folders.get(path);
          if (folder) return folder;
          return null;
        },

        async read(file: TFile): Promise<string> {
          const entry = self.files.get(normalizePath(file.path));
          if (!entry) throw new Error(`File not found: ${file.path}`);
          return entry.content;
        },

        async create(rawPath: string, content: string): Promise<TFile> {
          const path = normalizePath(rawPath);
          self.createCalls.push({ path, content });

          if (self.createDelayMs > 0) {
            await new Promise((resolve) => setTimeout(resolve, self.createDelayMs));
          }

          if (self.files.has(path) || self.folders.has(path)) {
            throw new Error(`File already exists: ${path}`);
          }

          const parentPath = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
          const parent = self.folders.get(parentPath);
          if (!parent) {
            throw new Error(`Parent folder does not exist: ${parentPath}`);
          }

          const file = new TFile(path);
          file.parent = parent;
          parent.children.push(file);
          self.files.set(path, { file, content });
          self.triggerVaultEvent('create', file);
          return file;
        },

        async modify(file: TFile, content: string): Promise<void> {
          const path = normalizePath(file.path);
          const entry = self.files.get(path);
          if (!entry) throw new Error(`File not found: ${path}`);
          self.modifyCalls.push({ path, content });
          entry.content = content;
        },

        async createFolder(rawPath: string): Promise<void> {
          const path = normalizePath(rawPath);
          self.createFolderCalls.push(path);

          if (self.createFolderDelayMs > 0) {
            await new Promise((resolve) => setTimeout(resolve, self.createFolderDelayMs));
          }

          if (self.folders.has(path) || self.files.has(path)) {
            throw new Error(`Folder already exists: ${path}`);
          }

          const parentPath = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
          const parent = self.folders.get(parentPath);
          if (!parent) {
            throw new Error(`Parent folder does not exist: ${parentPath}`);
          }

          const folder = new TFolder(path);
          folder.parent = parent;
          parent.children.push(folder);
          self.folders.set(path, folder);
        },

        async delete(file: TFile): Promise<void> {
          const path = normalizePath(file.path);
          const entry = self.files.get(path);
          if (!entry) return;
          if (entry.file.parent) {
            entry.file.parent.children = entry.file.parent.children.filter((c) => c !== entry.file);
          }
          self.files.delete(path);
          self.triggerVaultEvent('delete', entry.file);
        },

        on(event: string, callback: (...args: any[]) => void): VaultEventRef {
          const ref: VaultEventRef = { event, callback };
          self.vaultListeners.add(ref);
          return ref;
        },

        offref(ref: VaultEventRef): void {
          self.vaultListeners.delete(ref);
        },
      },

      fileManager: {
        async processFrontMatter(file: TFile, fn: (fm: Record<string, any>) => void): Promise<void> {
          const path = normalizePath(file.path);
          const entry = self.files.get(path);
          if (!entry) throw new Error(`File not found: ${path}`);

          const { frontmatter, body } = parseSimpleFrontmatter(entry.content);
          fn(frontmatter);
          entry.content = serializeSimpleFrontmatter(frontmatter, body);
        },
      },

      workspace: {
        layoutReady: true,
        getLeaf(newLeaf: boolean | 'tab' | 'split' | 'window' = false) {
          return {
            async openFile(file: TFile): Promise<void> {
              self.openedFiles.push(file);
              self.openedLeaves.push({ file, newLeaf });
              self.activeFile = file;
            },
          };
        },
        getActiveFile(): TFile | null {
          return self.activeFile;
        },
      },

      metadataCache: {
        getFileCache(_file: TFile) {
          return null;
        },
      },

      plugins: {
        getPlugin(id: string) {
          if (id === 'templater-obsidian') return self.templaterPlugin;
          return null;
        },
      },

      loadLocalStorage(key: string) {
        return self.localStorageData[key] ?? null;
      },
    };
  }
}

function parseSimpleFrontmatter(content: string): { frontmatter: Record<string, any>; body: string } {
  const match = content.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) {
    return { frontmatter: {}, body: content };
  }

  const frontmatter: Record<string, any> = {};
  for (const line of match[1].split('\n')) {
    const colonIdx = line.indexOf(':');
    if (colonIdx > 0) {
      const key = line.slice(0, colonIdx).trim();
      const rawVal = line.slice(colonIdx + 1).trim();
      frontmatter[key] = rawVal;
    }
  }
  return { frontmatter, body: match[2] };
}

function serializeSimpleFrontmatter(frontmatter: Record<string, any>, body: string): string {
  const entries = Object.entries(frontmatter);
  if (entries.length === 0) return body;

  const lines = entries.map(([k, v]) => {
    if (Array.isArray(v)) {
      return `${k}: [${v.join(', ')}]`;
    }
    return `${k}: ${v}`;
  });
  return `---\n${lines.join('\n')}\n---\n${body}`;
}
