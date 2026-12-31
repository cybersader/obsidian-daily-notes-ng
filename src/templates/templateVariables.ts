import type { TemplateContext } from './TemplateEngine';

/**
 * Build the default template context for a periodic note.
 */
export function buildTemplateContext(
  title: string,
  date: moment.Moment,
  personName?: string
): TemplateContext {
  return {
    title,
    date: date.format('YYYY-MM-DD'),
    // The date can be another day at a fixed hour, so the time comes from the clock
    time: (window as any).moment().format('HH:mm'),
    person: personName ?? '',
  };
}
