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

  setText(text: string): void {
    this.children = [];
    this.textContent = text;
  }

  addClass(cls: string): void {
    const existing = this.cls ? this.cls.split(/\s+/) : [];
    for (const token of cls.trim().split(/\s+/).filter(Boolean)) {
      if (!existing.includes(token)) existing.push(token);
    }
    this.cls = existing.join(' ');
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
  static openCount = 0;
  app: any;
  title = '';
  titleEl: any;
  contentEl: any;
  isOpen = false;

  constructor(app: any) {
    this.app = app;
    // Tests that install a DOM get real elements; others get the small stand-in
    const make = () => (typeof document !== 'undefined' ? document.createElement('div') : new MockEl('div'));
    this.titleEl = make();
    this.contentEl = make();
  }

  setTitle(title: string): this {
    this.title = title;
    return this;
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

class MockPluginSettingTab {
  app: any;
  plugin: any;
  containerEl: any;

  constructor(app: any, plugin: any) {
    this.app = app;
    this.plugin = plugin;
    this.containerEl = typeof document !== 'undefined'
      ? document.createElement('div')
      : new MockEl('div');
  }

  display(): void {}
}

class MockToggleComponent {
  toggleEl: any;
  private value = false;
  private onChangeCb?: (val: boolean) => any;

  constructor(containerEl: any) {
    this.toggleEl = containerEl?.createDiv
      ? containerEl.createDiv('checkbox-container')
      : new MockEl('div', 'checkbox-container');
    this.toggleEl.addEventListener?.('click', () => {
      this.setValue(!this.value);
      this.onChangeCb?.(this.value);
    });
  }

  setValue(val: boolean): this {
    this.value = val;
    this.toggleEl.toggleClass?.('is-enabled', val);
    return this;
  }

  onChange(cb: (val: boolean) => any): this {
    this.onChangeCb = cb;
    return this;
  }
}

class MockTextComponent {
  inputEl: any;
  private onChangeCb?: (val: string) => any;

  constructor(containerEl: any) {
    this.inputEl = containerEl?.createEl
      ? containerEl.createEl('input')
      : new MockEl('input');
    this.inputEl.addEventListener?.('input', () => {
      this.onChangeCb?.(this.inputEl.value ?? '');
    });
  }

  setPlaceholder(placeholder: string): this {
    if (this.inputEl) this.inputEl.placeholder = placeholder;
    return this;
  }

  setValue(val: string): this {
    if (this.inputEl) this.inputEl.value = val;
    return this;
  }

  setDisabled(disabled: boolean): this {
    if (this.inputEl) this.inputEl.disabled = disabled;
    return this;
  }

  onChange(cb: (val: string) => any): this {
    this.onChangeCb = cb;
    return this;
  }
}

class MockDropdownComponent {
  selectEl: any;
  private onChangeCb?: (val: string) => any;

  constructor(containerEl: any) {
    this.selectEl = containerEl?.createEl
      ? containerEl.createEl('select')
      : new MockEl('select');
    this.selectEl.addEventListener?.('change', () => {
      this.onChangeCb?.(this.selectEl.value ?? '');
    });
  }

  addOption(value: string, display: string): this {
    const opt = this.selectEl?.createEl
      ? this.selectEl.createEl('option', { text: display })
      : new MockEl('option', { text: display });
    opt.value = value;
    return this;
  }

  setValue(val: string): this {
    if (this.selectEl) this.selectEl.value = val;
    return this;
  }

  onChange(cb: (val: string) => any): this {
    this.onChangeCb = cb;
    return this;
  }
}

class MockButtonComponent {
  buttonEl: any;
  private onClickCb?: () => any;

  constructor(containerEl: any) {
    this.buttonEl = containerEl?.createEl
      ? containerEl.createEl('button')
      : new MockEl('button');
    this.buttonEl.addEventListener?.('click', () => {
      this.onClickCb?.();
    });
  }

  setButtonText(text: string): this {
    if (this.buttonEl) this.buttonEl.textContent = text;
    return this;
  }

  setCta(): this {
    return this;
  }

  setWarning(): this {
    return this;
  }

  onClick(cb: () => any): this {
    this.onClickCb = cb;
    return this;
  }
}

class MockSetting {
  settingEl: any;
  infoEl: any;
  nameEl: any;
  descEl: any;
  controlEl: any;

  constructor(containerEl: any) {
    this.settingEl = containerEl?.createDiv
      ? containerEl.createDiv('setting-item')
      : new MockEl('div', 'setting-item');
    this.infoEl = this.settingEl.createDiv('setting-item-info');
    this.nameEl = this.infoEl.createDiv('setting-item-name');
    this.descEl = this.infoEl.createDiv('setting-item-description');
    this.controlEl = this.settingEl.createDiv('setting-item-control');
  }

  setName(name: string): this {
    this.nameEl.textContent = name;
    return this;
  }

  setDesc(desc: string | any): this {
    if (typeof desc === 'string') {
      this.descEl.textContent = desc;
    }
    return this;
  }

  setHeading(): this {
    this.settingEl.addClass?.('setting-item-heading');
    return this;
  }

  addToggle(cb: (toggle: MockToggleComponent) => any): this {
    const toggle = new MockToggleComponent(this.controlEl);
    cb(toggle);
    return this;
  }

  addText(cb: (text: MockTextComponent) => any): this {
    const text = new MockTextComponent(this.controlEl);
    cb(text);
    return this;
  }

  addDropdown(cb: (dd: MockDropdownComponent) => any): this {
    const dd = new MockDropdownComponent(this.controlEl);
    cb(dd);
    return this;
  }

  addButton(cb: (btn: MockButtonComponent) => any): this {
    const btn = new MockButtonComponent(this.controlEl);
    cb(btn);
    return this;
  }
}

class MockAbstractInputSuggest {
  app: any;
  constructor(app: any, _inputEl: any) {
    this.app = app;
  }
  close(): void {}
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
        Setting: MockSetting,
        PluginSettingTab: MockPluginSettingTab,
        AbstractInputSuggest: MockAbstractInputSuggest,
        ToggleComponent: MockToggleComponent,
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
