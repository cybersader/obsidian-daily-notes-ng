import { afterEach, describe, expect, jest, setSystemTime, test } from 'bun:test';
import { TemplateEngine } from '../../src/templates/TemplateEngine';
import { buildTemplateContext } from '../../src/templates/templateVariables';
import { TemplaterBridge } from '../../src/templates/TemplaterBridge';
import { DEFAULT_SETTINGS } from '../../src/constants';
import { moment, TFile } from 'obsidian';
import { FakeVault } from '../helpers/fakeVault';

afterEach(() => { setSystemTime(); });

describe('TemplateEngine and templateVariables', () => {
  function createEngine() {
    const vault = new FakeVault();
    const app = vault.createApp();
    const engine = new TemplateEngine(app, DEFAULT_SETTINGS);
    return { vault, app, engine };
  }

  test('buildTemplateContext populates title, date, time, and person', () => {
    setSystemTime(new Date(2026, 2, 24, 14, 35));
    const date = moment('2026-03-24 14:35', 'YYYY-MM-DD HH:mm', true);
    expect(buildTemplateContext('2026-03-24', date, 'Alice Smith')).toEqual({
      title: '2026-03-24',
      date: '2026-03-24',
      time: '14:35',
      person: 'Alice Smith',
    });

    expect(buildTemplateContext('2026-03-24', date)).toEqual({
      title: '2026-03-24',
      date: '2026-03-24',
      time: '14:35',
      person: '',
    });
  });

  test('resolves every built-in variable including trimmed whitespace inside braces', () => {
    setSystemTime(new Date(2026, 2, 24, 9, 5));
    const { engine } = createEngine();
    const date = moment('2026-03-24 09:05', 'YYYY-MM-DD HH:mm', true);
    const context = buildTemplateContext('2026-03-24', date, 'Alice');

    const rendered = engine.resolveVariables(
      '# {{title}}\nDate: {{ date }}\nTime: {{time}}\nAuthor: {{person}}',
      context
    );

    expect(rendered).toBe('# 2026-03-24\nDate: 2026-03-24\nTime: 09:05\nAuthor: Alice');
  });

  test('leaves unknown variables untouched', () => {
    const { engine } = createEngine();
    const rendered = engine.resolveVariables('Keep {{unknown}} and {{foo_bar}}', {
      title: '2026-03-24',
    });
    expect(rendered).toBe('Keep {{unknown}} and {{foo_bar}}');
  });

  test('does not resolve Object.prototype properties such as constructor or toString', () => {
    const { engine } = createEngine();
    const context = buildTemplateContext('2026-03-24', moment('2026-03-24', 'YYYY-MM-DD', true), 'Alice');

    const rendered = engine.resolveVariables(
      '{{constructor}}|{{toString}}|{{valueOf}}|{{hasOwnProperty}}|{{__proto__}}',
      context
    );

    expect(rendered).toBe(
      '{{constructor}}|{{toString}}|{{valueOf}}|{{hasOwnProperty}}|{{__proto__}}'
    );
  });

  test('preserves regex replacement specials like $& and $$ literally in variable values', () => {
    const { engine } = createEngine();
    const rendered = engine.resolveVariables('Title: {{title}} / Person: {{person}}', {
      title: 'Price $& $$100 $1',
      person: "A $& B $' $`",
    });

    expect(rendered).toBe("Title: Price $& $$100 $1 / Person: A $& B $' $`");
  });

  test('leaves {{date:YYYY}} unmodified because format specifiers are not supported', () => {
    const { engine } = createEngine();
    const context = buildTemplateContext('2026-03-24', moment('2026-03-24', 'YYYY-MM-DD', true));

    expect(engine.resolveVariables('Year: {{date:YYYY}}, Date: {{date}}', context)).toBe(
      'Year: {{date:YYYY}}, Date: 2026-03-24'
    );
  });

  test('processTemplate reads template file from vault and returns empty string if missing', async () => {
    const { vault, engine } = createEngine();
    vault.seedFile('Templates/Daily.md', '# {{title}}\nCreated by {{person}}');

    const resolved = await engine.processTemplate('Templates/Daily.md', {
      title: '2026-03-24',
      person: 'Alice',
    });
    expect(resolved).toBe('# 2026-03-24\nCreated by Alice');

    const missing = await engine.processTemplate('Templates/Missing.md', { title: '2026-03-24' });
    expect(missing).toBe('');
  });
});

describe('TemplaterBridge', () => {
  test('reports not installed and not available when Templater is absent', async () => {
    const vault = new FakeVault({ templaterPlugin: null });
    const bridge = new TemplaterBridge(vault.createApp());
    const file = new TFile('Journal/Daily/2026-03-24.md');

    expect(bridge.isInstalled()).toBe(false);
    expect(bridge.isAvailable()).toBe(false);
    await expect(bridge.processFile(file)).resolves.toBeUndefined();
  });

  test('reports installed but not available when trigger_on_file_creation is false', () => {
    const vault = new FakeVault({
      templaterPlugin: { settings: { trigger_on_file_creation: false } },
    });
    const bridge = new TemplaterBridge(vault.createApp());

    expect(bridge.isInstalled()).toBe(true);
    expect(bridge.isAvailable()).toBe(false);
  });

  test('reports available and invokes overwrite_file_commands when Templater is active', async () => {
    const overwriteMock = jest.fn().mockResolvedValue(undefined);
    const vault = new FakeVault({
      templaterPlugin: {
        settings: { trigger_on_file_creation: true },
        templater: { overwrite_file_commands: overwriteMock },
      },
    });
    const bridge = new TemplaterBridge(vault.createApp());
    const file = new TFile('Journal/Daily/2026-03-24.md');

    expect(bridge.isInstalled()).toBe(true);
    expect(bridge.isAvailable()).toBe(true);
    await bridge.processFile(file);
    expect(overwriteMock).toHaveBeenCalledTimes(1);
    expect(overwriteMock).toHaveBeenCalledWith(file);
  });

  test('catches errors thrown by Templater without rethrowing', async () => {
    const overwriteMock = jest.fn().mockRejectedValue(new Error('boom'));
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      const vault = new FakeVault({
        templaterPlugin: {
          settings: { trigger_on_file_creation: true },
          templater: { overwrite_file_commands: overwriteMock },
        },
      });
      const bridge = new TemplaterBridge(vault.createApp());
      const file = new TFile('Journal/Daily/2026-03-24.md');

      await expect(bridge.processFile(file)).resolves.toBeUndefined();
      expect(warnSpy).toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });

  test('detects Templater 2.x trigger_on_file_creation stored in vault localStorage', () => {
    const enabledVault = new FakeVault({
      templaterPlugin: { settings: { data_version: 2, trigger_on_file_creation_mode: 'none' } },
      localStorage: { 'templater-local-settings': { trigger_on_file_creation: true } },
    });
    const enabledBridge = new TemplaterBridge(enabledVault.createApp());
    expect(enabledBridge.isInstalled()).toBe(true);
    expect(enabledBridge.isAvailable()).toBe(true);

    const disabledVault = new FakeVault({
      templaterPlugin: { settings: { data_version: 2, trigger_on_file_creation_mode: 'none' } },
      localStorage: { 'templater-local-settings': { trigger_on_file_creation: false } },
    });
    const disabledBridge = new TemplaterBridge(disabledVault.createApp());
    expect(disabledBridge.isInstalled()).toBe(true);
    expect(disabledBridge.isAvailable()).toBe(false);
  });

  test('jumpToCursor invokes Templater editor_handler with auto-jump flag and catches errors', async () => {
    const jumpMock = jest.fn().mockResolvedValue(undefined);
    const vault = new FakeVault({
      templaterPlugin: {
        settings: { data_version: 2 },
        editor_handler: { jump_to_next_cursor_location: jumpMock },
      },
      localStorage: { 'templater-local-settings': { trigger_on_file_creation: true } },
    });
    const bridge = new TemplaterBridge(vault.createApp());
    const file = new TFile('Journal/Daily/2026-03-24.md');

    await bridge.jumpToCursor(file);
    expect(jumpMock).toHaveBeenCalledTimes(1);
    expect(jumpMock).toHaveBeenCalledWith(file, true);

    const failingJump = jest.fn().mockRejectedValue(new Error('cursor fail'));
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const failVault = new FakeVault({
        templaterPlugin: {
          settings: { data_version: 2 },
          editor_handler: { jump_to_next_cursor_location: failingJump },
        },
      });
      const failBridge = new TemplaterBridge(failVault.createApp());
      await expect(failBridge.jumpToCursor(file)).resolves.toBeUndefined();
      expect(warnSpy).toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });
});
