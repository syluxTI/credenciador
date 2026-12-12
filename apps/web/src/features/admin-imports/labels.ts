import type { ImportIssueCode } from '@credenciador/shared';

/** Rótulo curto de cada ocorrência (o texto completo vem da API). */
export const ISSUE_CODE_LABELS: Record<ImportIssueCode, string> = {
  DOCUMENT_MISSING: 'Documento ausente',
  DOCUMENT_INVALID: 'Documento inválido',
  DOCUMENT_ZERO_PADDED: 'Zeros recompostos',
  NAME_MISSING: 'Nome ausente',
  NAME_DIFFERS: 'Nome diferente do cadastro',
  EMAIL_INVALID: 'E-mail inválido',
  PHONE_INVALID: 'Telefone inválido',
  AUTHORIZATION_UNKNOWN: 'Situação não classificada',
  DUPLICATE_IN_FILE: 'Repetido na planilha',
  EXTERNAL_TICKET_CONFLICT: 'Código de ingresso em conflito',
  ALREADY_VALIDATED: 'Ingresso já validado',
  PROOF_MISSING: 'Sem dado de contato',
  ADDITIONAL_TICKET: 'Ingresso adicional',
  HOLDER_CHANGED: 'Troca de titular',
  REVOKED_MANUALLY: 'Bloqueado manualmente',
  VALUE_SANITIZED: 'Valor ajustado',
  VALUE_TOO_LONG: 'Valor muito longo',
  PROCESSING_FAILED: 'Falha ao gravar',
  MATCHED_BY_EMAIL: 'Cruzado pelo e-mail',
  MATCHED_BY_NAME: 'Cruzado só pelo nome',
  NOT_MATCHED: 'Sem correspondência na base',
  CATEGORY_MISSING: 'Sem tipo de ingresso',
  NAME_WITHOUT_SURNAME: 'Nome sem sobrenome',
  COMPANY_DOCUMENT_INVALID: 'CNPJ da empresa inválido',
};

export const reportUrl = (importId: string): string => `/api/v1/imports/${importId}/report.csv`;
