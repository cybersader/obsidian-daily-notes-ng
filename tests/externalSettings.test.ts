import { Modal, moment } from 'obsidian';
import { DEFAULT_SETTINGS } from '../src/constants';
import DailyNotesNGPlugin from '../src/main';
import { FakeVault } from './helpers/fakeVault';

test('an answer given after settings sync from another device is saved', async () => {
  moment.locale('en');
  const vault = new FakeVault();
  vault.seedFile('Journal/Weekly/2022-W52.md', 'last week of 2021');
  const synced = structuredClone(DEFAULT_SETTINGS);
  synced.identity.noteUuidAutoGenerate = false;
  synced.folderNotes.autoGenerateBaseMoc = false;
  synced.journals = [{
    id: 'w', name: 'Weekly', periodicity: 'weekly', folder: 'Journal/Weekly', format: 'GGGG-[W]WW',
    templatePath: '', scope: 'global', enabled: true, hasLegacyWeeklyNotes: true, legacyWeekLocale: 'en',
  }];

  const saved: any[] = [];
  const plugin: any = new (DailyNotesNGPlugin as any)();
  plugin.app = vault.createApp();
  plugin.loadData = async () => structuredClone(synced);
  plugin.saveData = async (data: any) => { saved.push(structuredClone(data)); };
  plugin.debug = new Proxy({}, { get: () => async () => undefined });

  await plugin.onExternalSettingsChange();
  const opening = plugin.periodicManager.openPeriodicNote(moment('2021-12-29', 'YYYY-MM-DD', true), plugin.settings.journals[0]);
  await new Promise((r) => setTimeout(r, 5));
  (Modal as any).lastOpened.contentEl.findButtons()[0].click();

  expect((await opening)?.path).toBe('Journal/Weekly/2022-W52.md');
  expect(saved.at(-1)?.journals[0].legacyWeeklyResolutions).toEqual({ '2022-W52': '2021-W52' });
});

test('onload with identity enabled does not write data.json just to bump lastSeen', async () => {
  const vault = new FakeVault();
  const deviceId = 'device-offline-startup-test';
  localStorage.setItem('daily-notes-ng-device-id', deviceId);

  const initial = structuredClone(DEFAULT_SETTINGS);
  initial.identity.enabled = true;
  initial.identity.deviceUserMappings = [{
    deviceId,
    userNotePath: 'People/Alice.md',
    deviceName: 'Phone',
    lastSeen: 1000,
    userDisplayName: 'Alice',
  }];

  const saved: any[] = [];
  const plugin: any = new (DailyNotesNGPlugin as any)();
  plugin.app = vault.createApp();
  plugin.app.workspace.onLayoutReady = (cb: () => void) => cb();
  plugin.manifest = { id: 'daily-notes-ng', version: '0.2.0' };
  plugin.loadData = async () => structuredClone(initial);
  plugin.saveData = async (data: any) => { saved.push(structuredClone(data)); };
  plugin.registerView = () => {};
  plugin.addCommand = () => {};
  plugin.registerEditorSuggest = () => {};
  plugin.registerEvent = () => {};
  plugin.addSettingTab = () => {};
  plugin.addRibbonIcon = () => {};

  await plugin.onload();

  expect(saved).toHaveLength(0);
  expect(plugin.settings.identity.deviceUserMappings[0].lastSeen).toBeGreaterThan(1000);
});

test('onExternalSettingsChange refreshes noteUuidService with the synced property name', async () => {
  const vault = new FakeVault();
  const note = vault.seedFile('Journal/Daily/2026-12-30.md', '---\ncustomUid: synced-123\n---\nBody\n');
  const app = vault.createApp();
  app.metadataCache.getFileCache = (f: any) => (f === note ? { frontmatter: { customUid: 'synced-123' } } : null);

  const synced = structuredClone(DEFAULT_SETTINGS);
  synced.identity.noteUuidProperty = 'customUid';

  const plugin: any = new (DailyNotesNGPlugin as any)();
  plugin.app = app;
  plugin.settings = structuredClone(DEFAULT_SETTINGS);
  plugin.noteUuidService = { getUuid: () => undefined };
  plugin.deviceManager = { getOrCreateDeviceId: () => 'dev-1', getDeviceName: () => 'PC' };
  plugin.loadData = async () => structuredClone(synced);
  plugin.saveData = async () => {};
  plugin.debug = new Proxy({}, { get: () => async () => undefined });

  await plugin.onExternalSettingsChange();

  expect(plugin.noteUuidService.getUuid(note)).toBe('synced-123');
});
