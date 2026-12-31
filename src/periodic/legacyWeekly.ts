import { App, Modal, Notice, TFile, type moment } from 'obsidian';
import type { DailyNotesNGSettings, JournalDefinition } from '../settings/types';

export const OLD_WEEKLY_FORMAT = 'gggg-[W]WW';
export const NEW_WEEKLY_FORMAT = 'GGGG-[W]WW';

const WEEKLY_NAME_PATTERN = /^(\d{4})-W(\d{2})$/;

function toAsciiDigits(value: string): string {
  return value.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (ch) => {
    const code = ch.charCodeAt(0);
    return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
  });
}

export interface WeeklyDisambiguationRequest {
  file: TFile;
  journal: JournalDefinition;
  requestedWeek: string;
  otherWeek: string;
  requestedLabel: string;
  otherLabel: string;
}

export const needsWeeklyFormatOffer = (j: JournalDefinition): boolean =>
  j.periodicity === 'weekly' && j.format === OLD_WEEKLY_FORMAT;

export const shouldShowWeeklyFormatNotice = (s: DailyNotesNGSettings): boolean =>
  !s.weeklyFormatNoticeDismissed && s.journals.some(needsWeeklyFormatOffer);

export function acceptWeeklyFormatUpgrade(journal: JournalDefinition): boolean {
  if (!needsWeeklyFormatOffer(journal)) return false;
  journal.format = NEW_WEEKLY_FORMAT;
  journal.hasLegacyWeeklyNotes = true;
  journal.legacyWeekLocale = (window as any).moment.locale();
  return true;
}

export const dismissWeeklyFormatNotice = (s: DailyNotesNGSettings): void => {
  s.weeklyFormatNoticeDismissed = true;
};

export const usesLegacyWeeklyLookup = (j: JournalDefinition): boolean =>
  j.periodicity === 'weekly' && j.format === NEW_WEEKLY_FORMAT && j.hasLegacyWeeklyNotes === true;

/** The language whose week-year rule named this journal's older notes, or false if it has none. */
export const legacyWeeklyLocale = (j: JournalDefinition): string | false =>
  usesLegacyWeeklyLookup(j) && (j.legacyWeekLocale ?? ((window as any).moment.locale() as string));

export function getLegacyWeeklyFilenames(date: moment.Moment, locale: string = (window as any).moment.locale()): string[] {
  const monday = date.clone().startOf('isoWeek');
  const canonical = monday.format(NEW_WEEKLY_FORMAT);
  const names = new Set<string>();
  for (let d = 0; d < 7; d++) {
    const legacy = monday.clone().add(d, 'days').locale(locale).format(OLD_WEEKLY_FORMAT);
    if (legacy !== canonical) names.add(legacy);
  }
  return Array.from(names);
}

export function getPossibleIsoWeeksForWeeklyFilename(filename: string, locale?: string): string[] {
  const match = WEEKLY_NAME_PATTERN.exec(toAsciiDigits(filename));
  if (!match) return [];
  const year = Number(match[1]);
  const weekStr = match[2];
  const week = Number(weekStr);
  if (week < 1 || week > 53) return [];

  const matches: string[] = [];
  for (const cy of [year - 1, year, year + 1]) {
    const asciiKey = `${cy}-W${weekStr}`;
    const mon: moment.Moment = (window as any).moment(asciiKey, NEW_WEEKLY_FORMAT, true);
    if (!mon.isValid()) continue;
    const currentKey = mon.format(NEW_WEEKLY_FORMAT);
    if (toAsciiDigits(currentKey) !== asciiKey) continue;
    if (currentKey === filename || getLegacyWeeklyFilenames(mon, locale).includes(filename)) {
      matches.push(currentKey);
    }
  }
  return matches;
}

export function resolveSafeLegacyWeeklyDate(filename: string, locale: string): moment.Moment | null {
  const possible = getPossibleIsoWeeksForWeeklyFilename(filename, locale);
  if (possible.length !== 1 || possible[0] === filename) return null;
  const parsed: moment.Moment = (window as any).moment(possible[0], NEW_WEEKLY_FORMAT, true);
  return parsed.isValid() ? parsed : null;
}

/** The week a person chose for an older name that could mean two weeks. */
export function rememberedWeeklyDate(filename: string, journal: JournalDefinition): moment.Moment | null {
  const week = usesLegacyWeeklyLookup(journal) ? journal.legacyWeeklyResolutions?.[filename] : undefined;
  if (!week) return null;
  const parsed: moment.Moment = (window as any).moment(week, NEW_WEEKLY_FORMAT, true);
  return parsed.isValid() ? parsed : null;
}

export function formatIsoWeekRange(isoWeekKey: string): string {
  const mon: moment.Moment = (window as any).moment(isoWeekKey, NEW_WEEKLY_FORMAT, true);
  if (!mon.isValid()) return isoWeekKey;
  const sun = mon.clone().add(6, 'days');
  return mon.year() === sun.year()
    ? `${mon.format('MMM D')} to ${sun.format('MMM D, YYYY')}`
    : `${mon.format('MMM D, YYYY')} to ${sun.format('MMM D, YYYY')}`;
}

class WeeklyNoteChoiceModal extends Modal {
  private settled = false;

  constructor(app: App, private req: WeeklyDisambiguationRequest, private done: (w: string | null) => void) {
    super(app);
  }

  private finish(choice: string | null): void {
    if (this.settled) return;
    this.settled = true;
    this.done(choice);
    this.close();
  }

  onOpen(): void {
    const { contentEl, req } = this;
    this.setTitle('Which week is this note for?');
    contentEl.empty();
    contentEl.createEl('p', {
      text:
        `The older weekly name format could give two different weeks the same name, so ${req.file.name} ` +
        `could be for either of these. Your answer is remembered, and the note is not renamed or changed.`,
    });
    const actions = contentEl.createDiv('modal-button-container');
    actions.createEl('button', { text: req.requestedLabel, cls: 'mod-cta' })
      .addEventListener('click', () => this.finish(req.requestedWeek));
    actions.createEl('button', { text: req.otherLabel })
      .addEventListener('click', () => this.finish(req.otherWeek));
    actions.createEl('button', { text: 'Cancel' })
      .addEventListener('click', () => this.finish(null));
  }

  onClose(): void {
    this.contentEl.empty();
    if (!this.settled) {
      this.settled = true;
      this.done(null);
    }
  }
}

export const askWeeklyNoteOwnerModal = (app: App, req: WeeklyDisambiguationRequest): Promise<string | null> =>
  new Promise((resolve) => new WeeklyNoteChoiceModal(app, req, resolve).open());

export function showWeeklyFormatOfferNotice(
  settings: DailyNotesNGSettings,
  saveSettings: () => Promise<void>,
  onOpenSettings: () => void
): Notice | null {
  if (!shouldShowWeeklyFormatNotice(settings)) return null;
  let notice: Notice;
  const fragment = createFragment((frag) => {
    frag.createDiv({
      text:
        'Daily Notes NG can name some weekly notes with the wrong year around New Year. ' +
        'You can switch to the corrected name format in settings. Your existing notes will not be renamed.',
    });
    const actions = frag.createDiv('dnng-notice-actions');
    actions.createEl('button', { text: 'Open settings', cls: 'mod-cta' }).addEventListener('click', (ev) => {
      ev.stopPropagation();
      notice.hide();
      onOpenSettings();
    });
    actions.createEl('button', { text: 'Dismiss' }).addEventListener('click', async (ev) => {
      ev.stopPropagation();
      dismissWeeklyFormatNotice(settings);
      await saveSettings();
      notice.hide();
    });
  });
  notice = new Notice(fragment, 0);
  return notice;
}
