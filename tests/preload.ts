import { plugin } from 'bun';
import moment from 'moment';

// Provide window and window.moment like Obsidian's Electron renderer
if (typeof (globalThis as any).window === 'undefined') {
  (globalThis as any).window = globalThis;
}
(globalThis as any).window.moment = moment;
(globalThis as any).moment = moment;

// Polyfill localStorage for test environment
if (typeof globalThis.localStorage === 'undefined') {
  const store: Record<string, string> = {};
  (globalThis as any).localStorage = {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => { store[key] = String(value); },
    removeItem: (key: string) => { delete store[key]; },
    clear: () => { for (const k of Object.keys(store)) delete store[k]; },
    get length() { return Object.keys(store).length; },
    key: (index: number) => Object.keys(store)[index] ?? null,
  };
}

class MockTAbstractFile {
  path: string;
  name: string;
  parent: MockTFolder | null = null;

  constructor(path = '') {
    this.path = path;
    this.name = path.split('/').pop() ?? '';
  }
}

class MockTFile extends MockTAbstractFile {
  basename: string;
  extension: string;
  stat = { ctime: 0, mtime: 0, size: 0 };

  constructor(path = '') {
    super(path);
    const filename = this.name;
    const dotIdx = filename.lastIndexOf('.');
    if (dotIdx > 0) {
      this.basename = filename.slice(0, dotIdx);
      this.extension = filename.slice(dotIdx + 1);
    } else {
      this.basename = filename;
      this.extension = 'md';
    }
  }
}

class MockTFolder extends MockTAbstractFile {
  children: (MockTFile | MockTFolder)[] = [];

  constructor(path = '') {
    super(path);
  }

  isRoot(): boolean {
    return this.path === '' || this.path === '/';
  }
}

class MockNotice {
  static history: { message: string | DocumentFragment; timeout?: number; notice: MockNotice }[] = [];
  message: string | DocumentFragment;
  timeout?: number;
  hidden = false;

  constructor(message: string | DocumentFragment, timeout?: number) {
    this.message = message;
    this.timeout = timeout;
    MockNotice.history.push({ message, timeout, notice: this });
  }

  hide(): void {
    this.hidden = true;
  }
}

class MockEl {
  tag: string;
  textContent = '';
  cls = '';
  children: MockEl[] = [];
  listeners = new Map<string, ((ev?: any) => any)[]>();

  constructor(tag = 'div', opts?: string | { text?: string; cls?: string }) {
    this.tag = tag;
    if (typeof opts === 'string') {
      this.cls = opts;
    } else if (opts) {
      if (opts.text) this.textContent = opts.text;
      if (opts.cls) this.cls = opts.cls;
    }
  }

  empty(): void {
    this.children = [];
    this.textContent = '';
  }

  appendText(text: string): void {
    this.children.push(new MockEl('#text', { text }));
  }

  createEl(tag: string, opts?: string | { text?: string; cls?: string }): MockEl {
    const child = new MockEl(tag, opts);
    this.children.push(child);
    return child;
  }

  createDiv(opts?: string | { text?: string; cls?: string }): MockEl {
    return this.createEl('div', opts);
  }

  createSpan(opts?: string | { text?: string; cls?: string }): MockEl {
    return this.createEl('span', opts);
  }

  addEventListener(event: string, fn: (ev?: any) => any): void {
    const list = this.listeners.get(event) ?? [];
    list.push(fn);
    this.listeners.set(event, list);
  }

  click(): void {
    for (const fn of this.listeners.get('click') ?? []) {
      fn({ stopPropagation: () => {} });
    }
  }

  getAllText(): string {
    return [this.textContent, ...this.children.map((c) => c.getAllText())].filter(Boolean).join('');
  }

  findButtons(): MockEl[] {
    const result: MockEl[] = [];
    if (this.tag === 'button') result.push(this);
    for (const child of this.children) result.push(...child.findButtons());
    return result;
  }
}

if (typeof (globalThis as any).createFragment === 'undefined') {
  (globalThis as any).createFragment = (cb?: (frag: any) => void) => {
    const frag = new MockEl('#fragment');
    if (cb) cb(frag);
    return frag;
  };
}

class MockModal {
  static lastOpened: MockModal | null = null;
  app: any;
  title = '';
  contentEl = new MockEl('div');
  closed = false;

  constructor(app: any) {
    this.app = app;
  }

  setTitle(title: string): this {
    this.title = title;
    return this;
  }

  open(): void {
    MockModal.lastOpened = this;
    this.onOpen();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.onClose();
  }

  onOpen(): void {}
  onClose(): void {}
}

class MockFuzzySuggestModal<T> {
  static lastOpened: MockFuzzySuggestModal<any> | null = null;
  app: any;
  placeholder = '';

  constructor(app: any) {
    this.app = app;
  }

  setPlaceholder(placeholder: string): void {
    this.placeholder = placeholder;
  }

  open(): void {
    MockFuzzySuggestModal.lastOpened = this;
  }

  close(): void {}

  getItems(): T[] {
    return [];
  }

  getItemText(_item: T): string {
    return '';
  }

  onChooseItem(_item: T, _evt?: MouseEvent | KeyboardEvent): void {}
}

class MockModal {
  static lastOpened: MockModal | null = null;
  static openCount = 0;
  app: any;
  titleEl: any;
  contentEl: any;
  isOpen = false;

  constructor(app: any) {
    this.app = app;
    if (typeof document !== 'undefined') {
      this.titleEl = document.createElement('div');
      this.contentEl = document.createElement('div');
    } else {
      this.titleEl = { setText: () => {} };
      this.contentEl = { empty: () => {} };
    }
  }

  open(): void {
    this.isOpen = true;
    MockModal.lastOpened = this;
    MockModal.openCount += 1;
    this.onOpen();
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.onClose();
  }

  onOpen(): void {}
  onClose(): void {}
}

class MockItemView {
  app: any;
  leaf: any;
  containerEl: any;

  constructor(leaf: any) {
    this.leaf = leaf;
    this.app = leaf?.app;
    if (typeof document !== 'undefined') {
      const container = document.createElement('div');
      container.appendChild(document.createElement('div'));
      container.appendChild(document.createElement('div'));
      this.containerEl = container;
    } else {
      this.containerEl = { children: [{}, {}] };
    }
  }
}

class MockEditorSuggest {
  app: any;
  context: any = null;

  constructor(app: any) {
    this.app = app;
  }
}

function normalizePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '');
}

// Mock the obsidian module (types-only package, no runtime)
plugin({
  name: 'obsidian-mock',
  setup(build) {
    build.module('obsidian', () => ({
      exports: {
        Plugin: class {},
        TAbstractFile: MockTAbstractFile,
        TFile: MockTFile,
        TFolder: MockTFolder,
        App: class {},
        Notice: MockNotice,
        Modal: MockModal,
        FuzzySuggestModal: MockFuzzySuggestModal,
        Setting: class {},
        PluginSettingTab: class {},
        AbstractInputSuggest: class {},
        ToggleComponent: class {},
        Platform: { isMobile: false, isDesktop: true },
        getIcon: () => null,
        ItemView: MockItemView,
        WorkspaceLeaf: class {},
        EditorSuggest: MockEditorSuggest,
        MarkdownPostProcessorContext: class {},
        setIcon: (el: any, iconId: string) => {
          if (el && el.setAttribute) {
            el.setAttribute('data-icon', iconId);
          }
        },
        normalizePath,
        moment,
      },
      loader: 'object',
    }));
  },
});
