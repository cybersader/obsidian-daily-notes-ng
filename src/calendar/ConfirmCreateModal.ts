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
  private onConfirm: () => void;
  private confirmed = false;

  constructor(
    app: App,
    date: moment.Moment,
    journal: JournalDefinition,
    onConfirm: () => void
  ) {
    super(app);
    this.date = date;
    this.journal = journal;
    this.onConfirm = onConfirm;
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
      if (this.confirmed) return;
      this.confirmed = true;
      this.close();
      this.onConfirm();
    });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
