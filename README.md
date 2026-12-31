<p align="center">
  <img src="assets/logo/logo-recraft-crystal.svg" alt="Daily Notes NG" width="200">
</p>

<h1 align="center">Daily Notes NG</h1>

<p align="center">
  <strong>Next-generation daily notes for <a href="https://obsidian.md">Obsidian</a></strong><br>
  Named journals, multi-user identity, folder-note mode, templates, and natural language dates
</p>

<p align="center">
  <a href="https://github.com/cybersader/obsidian-daily-notes-ng/releases/latest"><img src="https://img.shields.io/github/v/release/cybersader/obsidian-daily-notes-ng?style=flat-square&color=7c3aed" alt="Latest Release"></a>
  <a href="https://github.com/cybersader/obsidian-daily-notes-ng/blob/main/LICENSE"><img src="https://img.shields.io/github/license/cybersader/obsidian-daily-notes-ng?style=flat-square" alt="License"></a>
  <a href="https://cybersader.github.io/obsidian-daily-notes-ng"><img src="https://img.shields.io/badge/docs-Starlight-blue?style=flat-square" alt="Documentation"></a>
</p>

---

> **Early development:** Features are being built and APIs may change, and some features listed below are planned and not built yet. I use this plugin daily in my own vaults, so it will be maintained. Bug reports and feature requests are welcome on [GitHub Issues](https://github.com/cybersader/obsidian-daily-notes-ng/issues).

## Why Daily Notes NG?

Older plugins such as [Periodic Notes](https://github.com/liamcain/obsidian-periodic-notes) and [Calendar](https://github.com/liamcain/obsidian-calendar-plugin) are no longer actively maintained, and most periodic note setups allow only one folder per time period. Daily Notes NG lets you configure multiple named journals in a single vault and optionally separate journals by person or group in shared vaults.

## What works today

- **Named journals:** Create as many daily, weekly, monthly, quarterly, or yearly journals as you need, each with its own folder, filename date format (including subfolders such as `YYYY/MM/YYYY-MM-DD`), template, and scope (global, person, or group). When multiple journals share the same periodicity, a fuzzy picker lets you choose which one to open. New weekly journals use `GGGG-[W]WW`; see [weekly filename format](https://cybersader.github.io/obsidian-daily-notes-ng/features/periodic-notes/#weekly-filename-format) if you have an older `gggg-[W]WW` journal.
- **Calendar sidebar:** Run **Daily Notes NG: Open calendar** from the Command Palette (or enable **Open on startup**) to browse a month grid in the right sidebar. Click days, ISO week numbers, the month name, or enabled quarter and year targets to open or create notes, use `Ctrl/Cmd+click` or middle-click to open a note in a new tab, see dot indicators for existing notes, and confirm before creating new notes. Week start day, ISO week numbers, dots, confirmation, and open on startup are all configurable in Settings.
- **Navigation commands and ribbon button:** Click the left-ribbon icon (**Daily Notes NG: Open today**) or run **Open today's daily note** from the Command Palette to open or create today's note. The ribbon button still opens today's daily note rather than the calendar sidebar. Use **Open previous** and **Open next** commands for daily, weekly, monthly, quarterly, and yearly notes.
- **Multi-user identity (optional):** Register each device to a person note to filter person-scoped and group-scoped journals, interpolate `{{person}}` into folder paths, and automatically add a creator link and stable UUID (`dnngId`) to new periodic notes.
- **Folder-note mode and `.base` indexes:** Store each periodic note inside its own subfolder so attachments stay alongside the note, and automatically generate a `.base` dashboard file inside each journal folder. Existing flat and folder-note files are both found when you switch modes.
- **Templates and Templater bridge:** Resolve built-in `{{title}}`, `{{date}}`, `{{time}}`, and `{{person}}` variables, or delegate automatically to [Templater](https://github.com/SilentVoid13/Templater) when Templater is installed with **Trigger Templater on new file creation** turned on.
- **Natural language dates:** Type `@` (or your configured trigger character) followed by a date phrase such as `@tomorrow` or `@in 3 days` to insert a formatted date or wikilink powered by `chrono-node`.

## Planned, not built yet

These features have placeholder files or settings toggles in the plugin, so they may appear in Settings, but their behavior is not built yet:

- **Todo rollover:** Planned, not built yet. Turning on **Enable todo rollover** in Settings saves the option, but incomplete checkboxes are not carried over when you create a new daily note.
- **Automatic frontmatter dates (`date created` / `date modified`):** Planned, not built yet. The **Track dates** toggle is on by default in Settings, and per-journal date overrides can be saved, but the plugin does not write or update created or modified dates in frontmatter yet.
- **Periodic Notes settings import and `obsidian-daily-notes-interface` compatibility:** Planned, not built yet. Migrating from Liam Cain's Periodic Notes plugin is manual today, and other plugins that rely on `obsidian-daily-notes-interface` will not read Daily Notes NG settings automatically.
- **Note breadcrumbs, header prev/next bar, and status bar date:** Planned, not built yet. None of these UI elements are registered in the plugin yet.
- **Per-person frontmatter overrides and person-level parent `.base` files:** Planned, not built yet. `periodic` and `timezone` keys on person notes are not applied to journals, and `.base` indexes are only generated inside each journal's own folder rather than in a parent person folder.

### Named journals overview

Instead of limiting your vault to one folder per periodicity, you can define multiple named journals:

```
Your journals:
+-- Personal        -> Journal/Alice/Daily     (daily, person-scoped)
+-- Work standup    -> Teams/Dev/Standup       (daily, group-scoped)
+-- Research log    -> Research/Weekly          (weekly, person-scoped)
+-- HQ bulletin     -> HQ/Bulletin             (daily, global)
+-- Team retro      -> Teams/Dev/Retro         (weekly, group-scoped)
```

Global journals are visible to everyone. Person journals appear only on devices registered to that person note. Group journals appear for all members of a group note.

## Installation

Daily Notes NG is not yet listed in Obsidian's Community Plugins directory (that listing is planned, not available yet). Install it using BRAT or manually from GitHub Releases.

### BRAT (recommended for beta testing)

1. Install [BRAT](https://github.com/TfTHacker/obsidian42-brat) from Obsidian's Community Plugins.
2. Open **Settings > BRAT**, click **Add Beta Plugin**, and enter `cybersader/obsidian-daily-notes-ng`.
3. Enable **Daily Notes NG** in **Settings > Community Plugins**.

### Manual installation

1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/cybersader/obsidian-daily-notes-ng/releases/latest).
2. Create the folder `<vault>/.obsidian/plugins/daily-notes-ng/`.
3. Copy those three files into that folder.
4. Restart Obsidian and enable **Daily Notes NG** in **Settings > Community Plugins**.

## Quick start

1. Enable **Daily Notes NG**. A global **Daily** journal (`Journal/Daily`, format `YYYY-MM-DD`) is enabled by default.
2. Open today's daily note by clicking the calendar icon in the left ribbon (**Daily Notes NG: Open today**) or running **Daily Notes NG: Open today's daily note** from the Command Palette (`Ctrl/Cmd + P`).
3. Open the calendar sidebar by running **Daily Notes NG: Open calendar** from the Command Palette, or turn on **Open on startup** under **Settings > Daily Notes NG > Calendar**.
4. Customize or add journals in **Settings > Daily Notes NG > Journals**.

If you sync a vault between devices, let the device finish syncing before you open today's note. Otherwise a new blank note can [replace what you wrote on another device](https://cybersader.github.io/obsidian-daily-notes-ng/features/periodic-notes/#using-the-same-vault-on-two-devices).

To set up a multi-user vault:

1. Open **Settings > Daily Notes NG > Identity** and turn on **Enable multi-user identity**.
2. Register the current device to a person note (a note with `type: person` in its frontmatter).
3. Create person-scoped or group-scoped journals, or use `{{person}}` in a journal's folder path.

## Documentation

Full documentation is published at **[cybersader.github.io/obsidian-daily-notes-ng](https://cybersader.github.io/obsidian-daily-notes-ng)**:

- [Getting started](https://cybersader.github.io/obsidian-daily-notes-ng/getting-started/installation/)
- [Quick start](https://cybersader.github.io/obsidian-daily-notes-ng/getting-started/quick-start/)
- [Journals (periodic notes)](https://cybersader.github.io/obsidian-daily-notes-ng/features/periodic-notes/)
- [Calendar sidebar](https://cybersader.github.io/obsidian-daily-notes-ng/features/calendar/)
- [Multi-user identity](https://cybersader.github.io/obsidian-daily-notes-ng/features/identity/)
- [Folder notes integration](https://cybersader.github.io/obsidian-daily-notes-ng/guides/folder-notes/)
- [Settings reference](https://cybersader.github.io/obsidian-daily-notes-ng/reference/settings/)
- [Commands reference](https://cybersader.github.io/obsidian-daily-notes-ng/reference/commands/)
- [Glossary](https://cybersader.github.io/obsidian-daily-notes-ng/concepts/glossary/)

## Development

The plugin is built with Bun, TypeScript, and esbuild.

```bash
bun install              # Install dependencies
bun run dev              # Development mode (watch)
bun run build            # Production build
bun test                 # Run unit tests
bun run lint             # ESLint with obsidian-plugin rules
bun run release:patch    # Bump version, commit, and push (CI creates the release)
```

See the [development setup guide](https://cybersader.github.io/obsidian-daily-notes-ng/development/setup/) for the full workflow.

## Companion plugins

| Plugin | How it works with Daily Notes NG |
|--------|----------------------------------|
| [Folder Notes](https://github.com/LostPaul/obsidian-folder-notes) | Opens each journal's auto-generated `.base` file and each folder-note periodic note when you click a folder. Keep **Auto create** turned off in Folder Notes. |
| [Templater](https://github.com/SilentVoid13/Templater) | Processes periodic note templates automatically when Templater is installed and **Trigger Templater on new file creation** is turned on. |
| [Dataview](https://github.com/blacksmithgu/obsidian-dataview) | Queries periodic notes in either flat mode or folder-note mode. |

## Contributing

Contributions are welcome. Read the [development setup guide](https://cybersader.github.io/obsidian-daily-notes-ng/development/setup/) before opening a pull request.

## License

[MIT](LICENSE)

---

<p align="center">
  <sub>Created by <a href="https://github.com/cybersader">cybersader</a></sub>
</p>
