import { App, Modal } from 'obsidian';
import type { moment } from 'obsidian';
import { PERIODICITY_LABELS } from '../periodic/periodicity';
import type { JournalDefinition } from '../settings/types';

/**
 * Confirmation modal shown before creating a new periodic note from the calendar.
 * Closing or cancelling does nothing and creates no files.
 */
export class ConfirmCreateModal extends Modal {
  private date: moment.Moment;
  private journal: JournalDefinition;
  private onAnswer: (create: boolean) => void;
  private confirmed = false;

  constructor(
    app: App,
    date: moment.Moment,
    journal: JournalDefinition,
    onAnswer: (create: boolean) => void
  ) {
    super(app);
    this.date = date;
    this.journal = journal;
    this.onAnswer = onAnswer;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass('dnng-confirm-modal');

    this.titleEl.setText('Create note');

    const filename = this.date.format(this.journal.format);
    const periodLabel = PERIODICITY_LABELS[this.journal.periodicity].toLowerCase();

    contentEl.createEl('p', {
      text: `Create ${periodLabel} note "${filename}" in ${this.journal.name}?`,
      cls: 'dnng-confirm-modal-message',
    });

    const actions = contentEl.createDiv('dnng-confirm-modal-actions');

    const cancelBtn = actions.createEl('button', {
      text: 'Cancel',
      attr: { type: 'button' },
    });
    cancelBtn.addEventListener('click', () => {
      this.close();
    });

    const createBtn = actions.createEl('button', {
      text: 'Create',
      cls: 'mod-cta',
      attr: { type: 'button' },
    });
    createBtn.addEventListener('click', () => {
      this.confirmed = true;
      this.close();
    });
  }

  onClose(): void {
    this.contentEl.empty();
    this.onAnswer(this.confirmed);
  }
}

/** Ask whether to create the note. Closing or cancelling answers no. */
export const confirmCreateNote = (app: App, date: moment.Moment, journal: JournalDefinition): Promise<boolean> =>
  new Promise((resolve) => new ConfirmCreateModal(app, date, journal, resolve).open());
