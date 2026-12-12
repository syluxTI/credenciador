import {
  type AuthorizationValue,
  type ImportColumn,
  type ImportTargetField,
  IMPORT_TARGET_FIELDS,
  normalizeKey,
  onlyDigits,
  recoverDocument,
} from '@credenciador/shared';

/** Valores que classificam a coluna de situação (chaves já normalizadas com normalizeKey). */
const AUTHORIZED_KEYS = new Set([
  'pago', 'paga', 'aprovado', 'aprovada', 'confirmado', 'confirmada', 'ativo', 'ativa', 'sim', 'autorizado',
  'autorizada', 'presence confirmed', 'paid', 'approved', 'confirmed', 'active', 'yes', 'liberado', 'valido',
  'atribuido', 'atribuidos', 'ok',
]);
const REVOKED_KEYS = new Set([
  'cancelado', 'cancelada', 'reembolsado', 'reembolsada', 'estornado', 'estornada', 'chargeback', 'refunded',
  'nao', 'inativo', 'inativa', 'bloqueado', 'bloqueada', 'revogado', 'revogada', 'locked', 'canceled', 'cancelled',
  'recusado', 'recusada', 'nao autorizado', 'nao autorizada', 'nao atribuido', 'nao atribuidos',
]);

/** Sugestão de autorização para um valor de célula; null quando não reconhecido. */
export function suggestAuthorization(value: string): AuthorizationValue | null {
  const key = normalizeKey(value);
  if (REVOKED_KEYS.has(key) || key.startsWith('nao ')) return 'REVOKED';
  if (AUTHORIZED_KEYS.has(key)) return 'AUTHORIZED';
  return null;
}

/**
 * Saneamento contra injeção de fórmula: remove prefixos "=" e "@" e "+"/"-" que NÃO precedem número
 * (telefones "+55..." e números negativos são preservados). Tab/CR iniciais também saem.
 */
export function sanitizeValue(input: string): { value: string; changed: boolean } {
  let value = input.replace(/[\t\r\n]+/g, ' ').trim();
  let changed = false;
  for (;;) {
    const next = value.replace(/^(?:[=@]|[+-](?![\d.,(]))\s*/, '');
    if (next === value) break;
    value = next;
    changed = true;
  }
  return { value, changed };
}

// ── Mapeamento sugerido por cabeçalho ───────────────────────────────────────

/** Sinônimos exatos (pt-BR e termos da Eduzz, docs/anexos/eduzz-pesquisa-oficial.md §6.4), já normalizados. */
const HEADER_EXACT: Record<ImportTargetField, readonly string[]> = {
  externalQrId: ['uuid', 'uuid do participante', 'uuid do ingresso', 'conteudo do qr', 'qr da eduzz'],
  document: ['cpf', 'cnpj', 'cpf cnpj', 'cnpj cpf', 'documento', 'doc', 'documento do participante', 'cpf do participante', 'cpf cnpj do participante', 'numero do documento', 'document'],
  name: ['nome', 'nome completo', 'nome do participante', 'participante', 'razao social', 'nome razao social', 'nome do cliente', 'cliente', 'name'],
  email: ['email', 'e mail', 'e mail do participante', 'email do participante', 'correio eletronico'],
  phone: ['telefone', 'celular', 'whatsapp', 'fone', 'telefone do participante', 'celular do participante', 'phone', 'tel'],
  orderId: ['pedido', 'numero do pedido', 'no do pedido', 'n do pedido', 'fatura', 'numero da fatura', 'no da fatura', 'n da fatura', 'invoice', 'invoice id', 'order', 'order id', 'id do pedido', 'codigo do pedido', 'id da fatura', 'invoiceid', 'numero fatura', 'invoice number', 'invoice no'],
  externalTicketId: ['codigo do ingresso', 'codigo ingresso', 'numero do ingresso', 'no do ingresso', 'n do ingresso', 'id do ingresso', 'id ingresso', 'ingresso id', 'invitekey', 'invite key', 'ticket id', 'codigo do ticket', 'cod ingresso', 'chave do ingresso', 'chave ingresso', 'ingresso no', 'ingresso n', 'ingresso numero', 'ingresso codigo', 'invite id', 'numero ingresso'],
  category: ['categoria', 'tipo de ingresso', 'tipo ingresso', 'tipo', 'nome do ingresso', 'ingresso', 'ticket', 'lote', 'setor', 'modalidade', 'category', 'ticket name'],
  origin: ['origem', 'tipo de venda', 'venda ou cortesia'],
  company: ['empresa', 'nome da empresa'],
  jobTitle: ['cargo', 'funcao'],
  revenueRange: ['faturamento', 'faixa de faturamento'],
  employeeCount: ['colaboradores', 'numero de colaboradores', 'funcionarios'],
  companyDocument: ['cnpj da empresa', 'cnpj empresa'],
  authorization: ['status', 'situacao', 'status do ingresso', 'situacao do ingresso', 'autorizacao', 'autorizado', 'pagamento', 'status do pagamento', 'status da fatura', 'situacao do pagamento', 'status de pagamento'],
};

/** Termos que, contidos no cabeçalho, indicam o campo (pontuação menor que a correspondência exata). */
const HEADER_CONTAINS: Partial<Record<ImportTargetField, readonly string[]>> = {
  document: ['cpf', 'cnpj', 'documento'],
  email: ['email', 'e mail'],
  phone: ['telefone', 'celular', 'whatsapp'],
  orderId: ['pedido', 'fatura'],
  revenueRange: ['faturamento'],
  externalTicketId: ['codigo do ingresso', 'numero do ingresso', 'codigo qr', 'no ingresso'],
  authorization: ['situacao', 'status'],
  name: ['nome'],
};

/** Cabeçalhos do comprador (não do participante) não devem alimentar documento/nome/e-mail por termo contido. */
const BUYER_HINTS = ['comprador', 'buyer', 'fatura', 'cliente da'];

const DOCUMENT_RATE_MIN = 0.7;

function headerScore(field: ImportTargetField, headerKey: string): number {
  if (headerKey === '') return 0;
  if (HEADER_EXACT[field].includes(headerKey)) return 30;
  // "Código"/"Cod" sozinho: só vira código do ingresso se nenhuma coluna mais específica (30/20) disputar o campo.
  // UUID do participante: só como último recurso (o código visível é o inviteKey).
  if (field === 'externalTicketId' && (headerKey === 'id do participante' || headerKey === 'participant id')) return 10;
  if (field === 'externalTicketId' && (headerKey === 'codigo' || headerKey === 'cod' || headerKey === 'code')) return 15;
  if (field === 'orderId' && headerKey.includes('faturamento')) return 0;
  const terms = HEADER_CONTAINS[field];
  if (terms?.some((term) => headerKey.includes(term))) {
    const buyer = BUYER_HINTS.some((hint) => headerKey.includes(hint));
    if (buyer && (field === 'document' || field === 'name' || field === 'email' || field === 'phone')) return 0;
    return 20;
  }
  return 0;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function contentScore(field: ImportTargetField, values: string[]): number {
  if (values.length === 0) return 0;
  const rate = (test: (value: string) => boolean): number => values.filter(test).length / values.length;
  if (field === 'document') return rate((value) => recoverDocument(value) !== null) >= DOCUMENT_RATE_MIN ? 40 : 0;
  if (field === 'email') return rate((value) => EMAIL_RE.test(value)) >= DOCUMENT_RATE_MIN ? 40 : 0;
  if (field === 'phone') {
    const phoneLike = rate((value) => {
      const digits = onlyDigits(value);
      return digits.length >= 10 && digits.length <= 13 && /^[+\d\s().-]+$/.test(value) && recoverDocument(value) === null;
    });
    return phoneLike >= DOCUMENT_RATE_MIN ? 10 : 0;
  }
  return 0;
}

/** Máximo de valores distintos para a coluna ser tratada como "classificável". */
const MAX_DISTINCT = 30;

export interface ColumnInput {
  header: string;
  values: string[];
}

/** Perfil de cada coluna + mapeamento sugerido (por cabeçalho e por conteúdo). */
export function profileColumns(columns: ColumnInput[]): {
  columns: ImportColumn[];
  suggestedMapping: Record<ImportTargetField, number | null>;
} {
  const candidates: { field: ImportTargetField; index: number; score: number }[] = [];
  const profiles = columns.map((column, index): ImportColumn => {
    const filled = column.values.filter((value) => value !== '');
    const counts = new Map<string, number>();
    for (const value of filled) counts.set(value, (counts.get(value) ?? 0) + 1);
    const distinct =
      counts.size > 0 && counts.size <= MAX_DISTINCT
        ? [...counts.entries()]
            .sort((a, b) => b[1] - a[1])
            .map(([value, count]) => ({ value, count, suggestion: suggestAuthorization(value) }))
        : null;
    const headerKey = normalizeKey(column.header);
    const sample = filled.slice(0, 200);
    for (const field of IMPORT_TARGET_FIELDS) {
      let score = headerScore(field, headerKey) + contentScore(field, sample);
      // A situação só é plausível se os valores forem reconhecidos.
      if (field === 'authorization' && score > 0 && !(distinct && distinct.some((item) => item.suggestion))) score = 0;
      if (score > 0) candidates.push({ field, index, score });
    }
    return {
      index,
      header: column.header,
      samples: [...new Set(filled)].slice(0, 5),
      filledCount: filled.length,
      distinctValues: distinct,
      suggestedField: null,
    };
  });

  const suggestedMapping = Object.fromEntries(IMPORT_TARGET_FIELDS.map((field) => [field, null])) as Record<
    ImportTargetField,
    number | null
  >;
  const usedColumns = new Set<number>();
  for (const candidate of candidates.sort((a, b) => b.score - a.score || a.index - b.index)) {
    if (suggestedMapping[candidate.field] !== null || usedColumns.has(candidate.index)) continue;
    suggestedMapping[candidate.field] = candidate.index;
    usedColumns.add(candidate.index);
    const profile = profiles[candidate.index];
    if (profile) profile.suggestedField = candidate.field;
  }
  return { columns: profiles, suggestedMapping };
}

/** Constrói colunas a partir das linhas cruas: headerRow = número da linha de cabeçalho (null = sem cabeçalho). */
export function buildColumns(
  rows: { rowNumber: number; cells: string[] }[],
  columnCount: number,
  headerRow: number | null,
): ReturnType<typeof profileColumns> {
  const header = headerRow === null ? undefined : rows.find((row) => row.rowNumber === headerRow);
  const body = rows.filter((row) => (headerRow === null ? true : row.rowNumber > headerRow));
  const inputs: ColumnInput[] = Array.from({ length: columnCount }, (_, index) => ({
    header: header?.cells[index]?.trim() || `Coluna ${index + 1}`,
    values: body.map((row) => row.cells[index] ?? ''),
  }));
  return profileColumns(inputs);
}
