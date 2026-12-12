import { VALIDATION_OUTCOME_LABELS } from '@credenciador/shared';
import { CircleCheck, Clock, CircleX, SearchX } from 'lucide-react';
import type { ReactNode } from 'react';
import { formatDateTime } from '@/lib/format';
import type { FlowPhase } from './use-validation-flow';

export type ValidationResult = Extract<FlowPhase, { kind: 'result' }>['result'];
type Result = ValidationResult;

export interface Look {
  tone: 'valid' | 'used' | 'invalid' | 'neutral';
  title: string;
  icon: ReactNode;
}

export function lookOf(result: Result): Look {
  if (result.outcome === 'VALID') return { tone: 'valid', title: 'INGRESSO VÁLIDO', icon: <CircleCheck /> };
  if (result.outcome === 'ALREADY_USED') return { tone: 'used', title: 'JÁ FEZ CHECK-IN HOJE', icon: <Clock /> };
  if (result.reason === 'UNRECOGNIZED') return { tone: 'neutral', title: 'QR NÃO RECONHECIDO', icon: <SearchX /> };
  return { tone: 'invalid', title: 'INGRESSO INVÁLIDO', icon: <CircleX /> };
}

/** Texto do resumo lido por leitores de tela (aria-live assertivo). */
export function describeResult(result: Result, timeZone: string): string {
  const look = lookOf(result);
  if (result.outcome === 'VALID') return `${look.title}. ${result.ticket.holderName}.`;
  if (result.outcome === 'ALREADY_USED') {
    return `${look.title}. Check-in ${result.validatedByYou ? 'feito por você' : `feito por ${result.firstValidatedByName}`} em ${formatDateTime(result.firstValidatedAt, timeZone)}.`;
  }
  return `${look.title}. ${result.message}`;
}


/** Linha "Último: ..." do leitor: o que o servidor acabou de decidir. */
export function lastEntryOf(result: Result): { name: string; category: string | null; label: string } {
  const label =
    result.outcome === 'VALID'
      ? VALIDATION_OUTCOME_LABELS.APPROVED
      : result.outcome === 'ALREADY_USED'
        ? 'Já fez check-in hoje'
        : 'Inválido';
  if (!result.ticket) return { name: 'Ingresso não encontrado', category: null, label };
  return { name: result.ticket.holderName, category: result.ticket.category, label };
}
