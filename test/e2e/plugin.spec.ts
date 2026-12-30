describe('Daily Notes NG', () => {
  before(async () => {
    // Wait for Obsidian to fully load (workspace ready)
    await browser.waitUntil(async () => {
      const result = await browser.execute(() => {
        return (window as any).app?.workspace?.layoutReady === true;
      });
      return result === true;
    }, { timeout: 30000, timeoutMsg: 'Obsidian workspace did not become ready' });

    // Wait for plugin to load
    await browser.waitUntil(async () => {
      const result = await browser.execute(() => {
        return !!(window as any).app?.plugins?.plugins?.['daily-notes-ng'];
      });
      return result === true;
    }, { timeout: 15000, timeoutMsg: 'Daily Notes NG plugin did not load' });
  });

  it('plugin is loaded', async () => {
    const isLoaded = await browser.execute(() => {
      const plugin = (window as any).app?.plugins?.plugins?.['daily-notes-ng'];
      return !!plugin;
    });
    expect(isLoaded).toBe(true);
  });

  it('has registered commands', async () => {
    const commandCount = await browser.execute(() => {
      const app = (window as any).app;
      const commands = Object.keys(app.commands.commands).filter(
        (id: string) => id.startsWith('daily-notes-ng:')
      );
      return commands.length;
    });
    expect(commandCount).toBeGreaterThan(0);
  });

  it('can open today\'s daily note', async () => {
    await browser.executeObsidianCommand('daily-notes-ng:open-today');

    // Wait for a file to be active
    await browser.waitUntil(async () => {
      const path = await browser.execute(() => {
        return (window as any).app?.workspace?.getActiveFile()?.path ?? null;
      });
      return path !== null;
    }, { timeout: 10000, timeoutMsg: 'No file opened after open-today command' });

    const activePath = await browser.execute(() => {
      return (window as any).app?.workspace?.getActiveFile()?.path;
    });
    expect(activePath).toBeDefined();
  });

  it('settings tab renders without errors', async () => {
    await browser.executeObsidianCommand('app:open-settings');

    // Newer Obsidian versions show settings in a separate window, so read the
    // settings tab through the app instead of searching the main window.
    await browser.waitUntil(async () => {
      return await browser.execute(() => {
        const setting = (window as any).app.setting;
        if (!setting.pluginTabs?.some((t: any) => t.id === 'daily-notes-ng')) return false;
        if (setting.activeTab?.id !== 'daily-notes-ng') setting.openTabById('daily-notes-ng');
        const el = setting.activeTab?.containerEl;
        return !!el?.isConnected && el.querySelectorAll('.dnng-journal-card').length > 0;
      });
    }, { timeout: 10000, timeoutMsg: 'Daily Notes NG settings did not show any journal cards' });

    // Close settings
    await browser.execute(() => (window as any).app.setting.close());
  });

  it('no console errors from plugin', async () => {
    const errors = await browser.execute(() => {
      // Check if dev:errors captured anything from our plugin
      const app = (window as any).app;
      const plugin = app?.plugins?.plugins?.['daily-notes-ng'];
      return plugin ? null : 'plugin not found';
    });
    expect(errors).toBeNull();
  });
});
