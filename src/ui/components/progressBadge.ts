import type { CompletionStatus } from '../../types/progress';

const LABELS: Record<CompletionStatus, string> = {
  'not-started': 'Not started',
  'in-progress': 'In progress',
  completed: 'Completed',
};

export function renderProgressBadge(status: CompletionStatus): string {
  return `<span class="badge badge-${status}">${LABELS[status]}</span>`;
}
