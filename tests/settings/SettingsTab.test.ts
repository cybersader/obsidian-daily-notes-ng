import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { DailyNotesNGSettingsTab } from '../../src/settings/SettingsTab';
import { DEFAULT_SETTINGS } from '../../src/constants';
import { installObsidianDom } from '../helpers/obsidianDom';

function createTestSettingsTab() {
  const settings = structuredClone(DEFAULT_SETTINGS);
  settings.folderNotes.enabled = false;
  settings.folderNotes.autoGenerateBaseMoc = false;

  const plugin: any = {
    settings,
    journalResolver: {
      resolveFolder: (journal: { folder: string }) => journal.folder,
    },
    saveSettings: async () => {},
    debug: {
      setEnabled: () => {},
      setConsoleOutput: () => {},
      setCategories: () => {},
      clear: async () => {},
    },
  };

  const app: any = {
    vault: {
      getMarkdownFiles: () => [],
    },
  };

  const tab = new DailyNotesNGSettingsTab(app, plugin);
  tab.display();
  return { tab, plugin };
}

function findGlobalToggle(containerEl: HTMLElement, settingName: string): HTMLElement {
  const items = Array.from(containerEl.querySelectorAll('.setting-item'));
  const item = items.find((el) => {
    const name = el.querySelector('.setting-item-name')?.textContent?.trim();
    return name === settingName && el.querySelector('.checkbox-container');
  });
  const toggle = item?.querySelector('.checkbox-container') as HTMLElement | null;
  if (!toggle) {
    throw new Error(`Could not find global toggle for "${settingName}"`);
  }
  return toggle;
}

describe('DailyNotesNGSettingsTab journal file preview', () => {
  let teardownDom: (() => void) | null = null;

  beforeEach(() => {
    const env = installObsidianDom();
    teardownDom = env.teardown;
  });

  afterEach(() => {
    teardownDom?.();
    teardownDom = null;
  });

  it('refreshes journal card file previews when global Folder-note mode is toggled', async () => {
    const { tab } = createTestSettingsTab();
    const firstCard = tab.containerEl.querySelector('.dnng-journal-card') as HTMLElement;
    const getPreview = () => firstCard.querySelector('.dnng-journal-card-preview pre')?.textContent ?? '';
    const getInfo = () => firstCard.querySelector('.dnng-journal-card-preview-info')?.textContent ?? '';

    expect(getInfo()).toBe('flat mode');
    expect(getPreview()).not.toContain('/\n│   └──');

    const toggle = findGlobalToggle(tab.containerEl, 'Folder-note mode');
    toggle.click();
    await Promise.resolve();

    expect(getInfo()).toContain('folder-note mode');
    expect(getPreview()).toContain('/\n│   └──');

    toggle.click();
    await Promise.resolve();

    expect(getInfo()).toBe('flat mode');
    expect(getPreview()).not.toContain('/\n│   └──');
  });

  it('refreshes journal card file previews when Auto-generate periodic index is toggled', async () => {
    const { tab } = createTestSettingsTab();
    const firstCard = tab.containerEl.querySelector('.dnng-journal-card') as HTMLElement;
    const getPreview = () => firstCard.querySelector('.dnng-journal-card-preview pre')?.textContent ?? '';
    const getInfo = () => firstCard.querySelector('.dnng-journal-card-preview-info')?.textContent ?? '';

    expect(getPreview()).not.toContain('Daily.base');
    expect(getInfo()).not.toContain('auto base MOC');

    const toggle = findGlobalToggle(tab.containerEl, 'Auto-generate periodic index');
    toggle.click();
    await Promise.resolve();

    expect(getPreview()).toContain('Daily.base');
    expect(getInfo()).toContain('auto base MOC');
  });
});
