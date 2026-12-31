import { App, EventRef, Modal, TFile } from 'obsidian';
import type { moment } from 'obsidian';
import { PERIODICITY_LABELS } from '../periodic/periodicity';
import type { JournalDefinition } from '../settings/types';

export type ConfirmCreateOutcome = 'create' | 'cancel' | 'arrived';

export interface ConfirmCreateModalOptions {
  title?: string;
  message?: string;
  /** Checks whether the target note already exists (for example, after arriving through sync). */
  findExisting?: () => TFile | null;
  /** Fallback polling interval in ms while the modal is open. */
  pollIntervalMs?: number;
}

const DEFAULT_POLL_INTERVAL_MS = 250;

/**
 * Confirmation modal shown before creating a new periodic note.
 * Closing or cancelling does nothing and creates no files.
 * When `findExisting` is provided, the modal closes itself if the note arrives while open.
 */
export class ConfirmCreateModal extends Modal {
  private date: moment.Moment;
  private journal: JournalDefinition;
  private onAnswer: (outcome: ConfirmCreateOutcome) => void;
  private options: ConfirmCreateModalOptions;
  private outcome: ConfirmCreateOutcome = 'cancel';
  private settled = false;
  private vaultRefs: EventRef[] = [];
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    app: App,
    date: moment.Moment,
    journal: JournalDefinition,
    onAnswer: (outcome: ConfirmCreateOutcome) => void,
    options: ConfirmCreateModalOptions = {}
  ) {
    super(app);
    this.date = date;
    this.journal = journal;
    this.onAnswer = onAnswer;
    this.options = options;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass('dnng-confirm-modal');

    this.titleEl.setText(this.options.title ?? 'Create note');

    const filename = this.date.format(this.journal.format);
    const periodLabel = PERIODICITY_LABELS[this.journal.periodicity].toLowerCase();

    contentEl.createEl('p', {
      text: this.options.message ?? `Create ${periodLabel} note "${filename}" in ${this.journal.name}?`,
      cls: 'dnng-confirm-modal-message',
    });

    const actions = contentEl.createDiv('dnng-confirm-modal-actions');

    const cancelBtn = actions.createEl('button', {
      text: 'Cancel',
      attr: { type: 'button' },
    });
    cancelBtn.addEventListener('click', () => {
      this.cleanupWatchers();
      this.close();
    });

    const createBtn = actions.createEl('button', {
      text: 'Create',
      cls: 'mod-cta',
      attr: { type: 'button' },
    });
    createBtn.addEventListener('click', () => {
      if (this.outcome === 'cancel') {
        this.outcome = 'create';
      }
      this.cleanupWatchers();
      this.close();
    });

    if (this.options.findExisting) {
      this.startWatchingForArrival();
    }
  }

  onClose(): void {
    this.cleanupWatchers();
    this.contentEl.empty();
    if (!this.settled) {
      this.settled = true;
      this.onAnswer(this.outcome);
    }
  }

  private startWatchingForArrival(): void {
    const checkArrived = () => {
      if (this.settled || this.outcome !== 'cancel') return;
      if (this.options.findExisting?.()) {
        this.outcome = 'arrived';
        this.cleanupWatchers();
        this.close();
      }
    };

    if (typeof this.app.vault?.on === 'function') {
      this.vaultRefs.push(
        this.app.vault.on('create', checkArrived),
        this.app.vault.on('rename', checkArrived)
      );
    }

    const pollMs = this.options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    if (pollMs > 0) {
      this.pollTimer = setInterval(checkArrived, pollMs);
    }

    checkArrived();
  }

  private cleanupWatchers(): void {
    for (const ref of this.vaultRefs) {
      this.app.vault?.offref?.(ref);
    }
    this.vaultRefs = [];
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }
}

/** Ask whether to create the note. Closing or cancelling answers no. */
export const confirmCreateNote = (
  app: App,
  date: moment.Moment,
  journal: JournalDefinition
): Promise<boolean> =>
  new Promise((resolve) =>
    new ConfirmCreateModal(app, date, journal, (outcome) => resolve(outcome === 'create')).open()
  );

/** Ask on mobile before creating today's daily note; auto-closes if the note arrives while open. */
export const confirmCreateTodayOnMobile = (
  app: App,
  date: moment.Moment,
  journal: JournalDefinition,
  findExisting: () => TFile | null,
  pollIntervalMs?: number
): Promise<ConfirmCreateOutcome> =>
  new Promise((resolve) =>
    new ConfirmCreateModal(app, date, journal, resolve, {
      title: "Create today's note?",
      message: "Today's note isn't on this device yet. If you started it on another device, wait for it to sync.",
      findExisting,
      pollIntervalMs,
    }).open()
  );
