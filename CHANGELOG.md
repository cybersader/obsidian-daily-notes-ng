# Changelog

## [0.2.2] - 2026-12-30

This version contains one change. In Obsidian's mobile app, Daily Notes NG asks before it creates today's daily note when the note isn't on the device yet. This helps prevent a new blank note from replacing what you wrote on another device.

### Added
- On phones and tablets, **Open today** and every other way this plugin opens today's daily note now ask first when the note is missing. If the note is already there, it opens straight away
- If the note arrives while the question is open, the question closes and that note opens unchanged. **Cancel** creates nothing
- You can turn the question off with **Ask before creating today's note on phones**, under **Settings > Daily Notes NG > Journals**

### What this does not cover
- Tapping a link to a day that has no note yet. Obsidian creates that note itself
- Notes created by other plugins, such as Obsidian's own Daily notes plugin or Templater's own commands. If you use Obsidian's Daily notes plugin, check whether it is set to open today's note at startup
- Computers, which work as before, and weekly, monthly, quarterly and yearly notes

It is still best to let each device finish syncing before you open today's note.

## [0.2.1] - 2026-12-30

This version contains only fixes, mainly for using the same vault on two devices.

**If you sync a vault between devices:** let the device finish syncing before you use **Open today**. If today's note has not arrived yet, a new blank note is created. A sync tool that keeps only the newest file can then replace what you wrote on the other device with that blank note.

### Fixed
- Opening a note no longer fails when the same note arrives from another device at that moment. The note that arrived is opened and left as it is
- Starting Obsidian on a device that has not synced yet no longer undoes journals and settings changed on another device. This affected vaults with multi-user identity turned on
- The creator of a note that arrives while it is being created is no longer replaced
- `{{time}}` in built-in templates now gives the current time. Notes created from the calendar got 12:00, and notes created with the next and previous commands got 00:00
- Next and previous weekly note now start from the right week in notes such as `2027-W53`, if you kept the older `gggg-[W]WW` format
- Corrected weekly journals now show calendar dots and open the right notes in languages with their own digits, such as Persian
- Days from the neighbouring month are easier to read in the calendar
- The file preview in settings updates when you change **Folder-note mode** or **Auto-generate periodic index**
- The notice about weekly names closes when the format is corrected in settings

## [0.2.0] - 2026-12-30

### Added
- Calendar sidebar view opened with the **Open calendar** command or **Open on startup** setting
- Clickable days, ISO week numbers, month, quarter (when a quarterly journal is enabled), and year (when a yearly journal is enabled) in the calendar sidebar, with dot indicators for existing notes
- Larger calendar buttons on phones and tablets, so they are easy to tap
- `Ctrl/Cmd+click` and middle-click support in the calendar sidebar to open notes in a new tab
- Confirmation dialog before creating new notes from the calendar sidebar (**Confirm before creating** setting, on by default)
- **Week start** dropdown (Sunday, Monday, or Saturday) in Calendar settings, alongside working **Open on startup**, **Show week numbers**, and **Dot indicators** toggles
- Automatic midnight rollover and live vault/settings refresh in the calendar sidebar
- Support for subfolder date formats such as `YYYY/MM/YYYY-MM-DD` in periodic notes, folder-note mode, navigation, and templates (`{{title}}` uses only the last path segment)
- Startup notice and **Use corrected format** button in journal settings to switch older `gggg-[W]WW` weekly journals to `GGGG-[W]WW` without renaming or modifying existing files, while keeping older New Year weekly notes findable and prompting once when an older filename could mean two weeks

### Changed
- The plugin description, README and docs now list only features that work. To-do rollover, automatic created and modified dates, and Periodic Notes import are marked as planned
- New weekly journals now default to `GGGG-[W]WW` (ISO week-year and ISO week number) instead of `gggg-[W]WW`

### Fixed
- Natural language date suggestions no longer trigger inside email addresses and no longer offer completions that would replace surrounding non-date text
- Typing `@last month`, `@next quarter`, `@next year` and similar phrases near the end of a month now gives the last day of the right month when that month is shorter. For example, `@last month` on March 31 gives February 28 instead of March 3
- Typing `@in 10 days` and similar phrases close to midnight no longer gives a date one day off when the clocks change in between
- Opening the same periodic note twice at the same time no longer races or attempts to create duplicate files or folders
- Built-in template variables now ignore JavaScript prototype property names such as `{{constructor}}` instead of substituting function code
- Older `gggg-[W]WW` weekly filenames are now parsed with the right week-year instead of resolving to the current year, and remembered weekly disambiguation choices are preserved after Obsidian Sync reloads settings
- Words typed right after creating a note are no longer lost when Templater runs on new files. Templater now fills in the template before the note opens. Templates are also filled in when Templater's **Only trigger for files matching a template rule** is on
- The cursor now jumps to `<% tp.file.cursor() %>` in new periodic notes when Templater's **Automatic jump to cursor** is on

## [0.1.18] - 2026-03-28

### Fixed
- Ribbon icon: renamed to "Daily Notes NG: Open today" (was generic "Open calendar")
- Ribbon action now opens today's note directly instead of calendar stub
- Icon changed to calendar-check (matches command palette)

## [0.1.17] - 2026-03-28

### Added
- Lucide icons on all 11 navigation commands (calendar-check, chevron-left/right)
- Mobile toolbar settings section with guided setup modal (visible on mobile only)
- Journal icon field in settings card with live Lucide icon preview
- Icons render in command palette, mobile toolbar, and ribbon menu

## [0.1.16] - 2026-03-28

### Added
- Logo assets: 20 variations (PNG 32-512px, SVG color + mono, transparent bg)
- Pretty README with centered logo, badges, feature table, BRAT install guide
- Docs branding: logo in Starlight header + hero image
- process-logos.py script for regenerating from source images

## [0.1.15] - 2026-03-28

### Changed
- All journal cards start collapsed in settings (click to expand)

## [0.1.14] - 2026-03-28

### Added
- Notice messages when no journals are available for a command
- Diagnostic messages explain why: no journals defined, all disabled, identity off, device not registered, or scope mismatch
- 8-second display time for actionable guidance

## [0.1.13] - 2026-03-28

### Added
- Debug logging system: dual file/console output, write queue, per-category filtering
- Category groups in debug settings: Core, Identity, Templates, Other
- Comprehensive trace logging in JournalResolver, PeriodicNoteManager, NavigationCommands
- onExternalSettingsChange: plugin reloads journals when Obsidian Sync updates data.json
- Debug settings UI: master toggle, console toggle, category filters, clear log button

### Fixed
- Obsidian Sync: journals from other devices now load without restart
- Debug settings migration: old boolean format auto-converts to new object format

## [0.1.12] - 2026-03-26

### Improved
- All settings now have clear descriptions explaining purpose and usage
- Template field: lists available variables and Templater support
- Date format: shows examples for daily/weekly/monthly
- Folder: explains person interpolation
- NLP trigger: shows usage example

## [0.1.11] - 2026-03-26

### Improved
- Journal scope badge now shows owner name (e.g., "person: Alice Smith" instead of just "person")

## [0.1.10] - 2026-03-26

### Added
- Per-journal setting overrides: folder-note mode, base MOC, Templater, date tracking, date keys, creator, UUID
- Collapsible "Overrides" section in each journal card
- Tri-state dropdowns: "Use global" / "On" / "Off" for boolean overrides
- String overrides with placeholder showing global default

## [0.1.9] - 2026-03-26

### Changed
- Removed auto-heading on notes without templates (too opinionated)

## [0.1.8] - 2026-03-26

### Fixed
- Empty notes when no template configured (now gets a # heading)
- UUID added to all new notes regardless of identity being enabled
- processFrontMatter no longer gated behind identity.enabled

## [0.1.7] - 2026-03-26

### Fixed
- Creator property now renders as clickable link in Obsidian Properties view
- Creator stored as YAML list via processFrontMatter (not raw string injection)
- Plugin registers creator property type as 'multitext' on load
- UUID also set via processFrontMatter (single atomic operation)

## [0.1.6] - 2026-03-26

### Fixed
- Folder autocomplete: hierarchical path navigation instead of substring matching
- Typing "/" after a folder browses its children
- Backspacing to a folder name shows that folder again
- No more deep nested paths appearing for partial queries

## [0.1.5] - 2026-03-26

### Fixed
- Folder autocomplete: clicking suggestions now works (FolderSuggest inputEl fix)
- File tree preview: added "File preview" label heading
- Remove journal button: eliminated excessive padding/margin gap

## [0.1.4] - 2026-03-26

### Added
- Collapsible journal cards in settings with header badges and chevron toggle
- Live file tree preview showing resolved folder path, sample filenames, folder-note structure
- Preview updates dynamically when changing folder path or date format

## [0.1.3] - 2026-03-25

### Added
- Named journals: multiple journal definitions per vault, each with own folder/template/periodicity
- Journal scopes: global (everyone), person (one user), group (team members)
- Journal picker modal when multiple journals match a periodicity
- Auto-migration from old periodic settings to journals format

### Changed
- Settings UI: journals section replaces old per-periodicity toggles
- PeriodicNoteManager now journal-aware (accepts JournalDefinition)
- Navigation commands detect current journal from active file

## [0.1.2] - 2026-03-25

### Added
- Autocomplete for all path/folder fields in settings (person notes, templates, folders)
- FileSuggest and FolderSuggest using Obsidian's AbstractInputSuggest API
- Person note search filters to configured discovery folder

## [0.1.1] - 2026-03-25

### Added
- BRAT-compatible release workflow (auto-detect version, CHANGELOG parsing, auto-tag)
- Version bump scripts: `bun run release:patch/minor/major`
- Folder notes integration guide in docs
- Expanded glossary with folder-note and companion plugin terms

### Fixed
- Templater bridge: correctly falls back to built-in engine when trigger_on_file_creation is off
- .base MOC generation triggers when opening existing notes too

## [0.1.0] - 2026-03-24

### Added
- Initial scaffold with all source modules stubbed
- Multi-user identity system: device IDs, person/group notes, per-note UUIDs
- PeriodicConfigResolver: 4-layer resolution chain for per-person settings
- Navigation commands: open today, prev/next for all five periodicities
- Folder-note mode: store periodic notes as folders for attachment nesting
- Auto-generated .base MOC indexes for periodic note folders
- Calendar sidebar view (stub)
- Template engine with Templater bridge
- Todo rollover (stub)
- Frontmatter date tracking (stub)
- Natural language date suggestions via chrono-node
- Settings UI with all sections: periodic, folder notes, calendar, identity, rollover, frontmatter, NLP, debug
- Obsidian CLI skill for agentic testing workflow
- Test fixtures companion plugin with generate/cleanup commands
- Astro Starlight documentation site with 12 pages
- GitHub Actions: release workflow + docs deployment to GitHub Pages
- ESLint with obsidian-plugin community rules
- 25 unit tests (DevicePreferences, PeriodicConfigResolver, periodicity, frontmatter)

### Fixed
- Templater bridge: check trigger_on_file_creation before delegating to avoid unresolved variables
- .base MOC generation on opening existing notes (not just new note creation)
