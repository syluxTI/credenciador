import {
  badgeLabelSchema,
  batchBadgeLabelsResponseSchema,
  BADGE_LABEL_BATCH_MAX,
  recordBadgeLabelPrintsResponseSchema,
  type BadgeLabel,
  type BatchBadgeLabelsRequest,
} from '@credenciador/shared';
import { apiFetch } from '@/lib/api';
import { newRequestId } from '@/lib/uuid';

export type PrintKind = 'CHECKIN' | 'REPRINT' | 'BATCH';

export function fetchBadgeLabel(ticketId: string, signal?: AbortSignal): Promise<BadgeLabel> {
  return apiFetch(`/badge-labels/tickets/${ticketId}`, { schema: badgeLabelSchema, signal });
}

/** Registra a impressão (uuid novo por impressão; em lote, um por bloco de até 500). */
export async function recordPrints(
  kind: PrintKind,
  ticketIds: readonly string[],
  validationId?: string,
): Promise<void> {
  for (let i = 0; i < ticketIds.length; i += BADGE_LABEL_BATCH_MAX) {
    await apiFetch('/badge-labels/prints', {
      method: 'POST',
      body: {
        kind,
        ticketIds: ticketIds.slice(i, i + BADGE_LABEL_BATCH_MAX),
        clientRequestId: newRequestId(),
        ...(validationId ? { validationId } : {}),
      },
      schema: recordBadgeLabelPrintsResponseSchema,
    });
  }
}

export function fetchBatch(body: BatchBadgeLabelsRequest) {
  return apiFetch('/badge-labels/batch', { method: 'POST', body, schema: batchBadgeLabelsResponseSchema });
}
