import { API_PREFIX } from '@/lib/api';
import {
  PRODUCT_LOGO_KEYS,
  createProductRequestSchema,
  formatBRL,
  parseBRLToCents,
  type CreateProductInput,
  type Product,
  type ProductLogoKey,
} from '@credenciador/shared';

/** Estado textual do formulário do cardápio (painel). Valores em reais digitados; convertidos em centavos no envio. */
export interface ProductFormState {
  name: string;
  logoKey: ProductLogoKey | '';
  /** Logo enviado pelo admin (PRODUCT_LOGO); tem prioridade sobre logoKey. Null = sem logo enviado. */
  logoFileId: string | null;
  /** Logo para o tema claro (opcional). */
  logoLightFileId: string | null;
  description: string;
  cash: string;
  installment: string;
  maxInstallments: string;
  listCash: string;
  listInstallment: string;
  deliverables: string;
  seats: string;
  validUntil: string;
  sortOrder: string;
  isActive: boolean;
  secondSeatEnabled: boolean;
}

export const EMPTY_PRODUCT_FORM: ProductFormState = {
  name: '',
  logoKey: '',
  logoFileId: null,
  logoLightFileId: null,
  description: '',
  cash: '',
  installment: '',
  maxInstallments: '',
  listCash: '',
  listInstallment: '',
  deliverables: '',
  seats: '',
  validUntil: '',
  sortOrder: '0',
  isActive: true,
  secondSeatEnabled: false,
};

/** Radix Select não aceita valor vazio: "none" representa "sem logo". */
/** Tipos aceitos para o logo oficial (o servidor confere o conteúdo; aqui só filtra o seletor). */
export const PRODUCT_LOGO_ACCEPT = 'image/png,image/jpeg,image/webp';

/** Endereço público do logo enviado (sem login, imutável). Mesmo caminho que `logoUrl` do produto. */
export function productLogoUrl(fileId: string): string {
  return `${API_PREFIX}/product-logos/${fileId}`;
}

export const LOGO_OPTIONS: { value: ProductLogoKey | 'none'; label: string }[] = [
  { value: 'none', label: 'Sem logo (mostra o nome)' },
  ...PRODUCT_LOGO_KEYS.map((key) => ({ value: key, label: key === 'iron' ? 'Iron Business' : 'Vanguard' })),
];

const TZ = 'America/Sao_Paulo';

function centsToInput(cents: number | null): string {
  return cents === null ? '' : formatBRL(cents).replace('R$ ', '');
}

/** ISO em "AAAA-MM-DDTHH:mm" no fuso de São Paulo (valor de <input type="datetime-local">). */
export function isoToLocalInput(iso: string | null): string {
  if (!iso) return '';
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso));
  return parts.replace(' ', 'T');
}

/** "AAAA-MM-DDTHH:mm" de São Paulo (UTC-3, sem horário de verão) em ISO UTC. */
export function localInputToIso(value: string): string | null {
  if (!value) return null;
  const date = new Date(`${value}:00-03:00`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function productToForm(product: Product): ProductFormState {
  return {
    name: product.name,
    logoKey: product.logoKey ?? '',
    logoFileId: product.logoFileId,
    logoLightFileId: product.logoLightFileId,
    description: product.description ?? '',
    cash: centsToInput(product.cashPriceCents),
    installment: centsToInput(product.installmentPriceCents),
    maxInstallments: product.maxInstallments === null ? '' : String(product.maxInstallments),
    listCash: centsToInput(product.listCashPriceCents),
    listInstallment: centsToInput(product.listInstallmentPriceCents),
    deliverables: product.deliverables.join('\n'),
    seats: product.seats === null ? '' : String(product.seats),
    validUntil: isoToLocalInput(product.validUntil),
    sortOrder: String(product.sortOrder),
    isActive: product.isActive,
    secondSeatEnabled: product.secondSeatEnabled,
  };
}

export type ProductFormResult =
  | { ok: true; body: CreateProductInput }
  | { ok: false; errors: Partial<Record<keyof ProductFormState, string>> };

function optionalCents(text: string): number | null | undefined {
  if (!text.trim()) return null;
  return parseBRLToCents(text) ?? undefined;
}

function optionalInt(text: string): number | null | undefined {
  if (!text.trim()) return null;
  return /^\d+$/.test(text.trim()) ? Number(text.trim()) : undefined;
}

/** Converte o formulário no corpo do contrato, validando com o schema compartilhado. */
export function formToProductBody(form: ProductFormState): ProductFormResult {
  const errors: Partial<Record<keyof ProductFormState, string>> = {};
  const cash = parseBRLToCents(form.cash);
  if (cash === null) errors.cash = 'Informe o preço à vista';
  const installment = optionalCents(form.installment);
  if (installment === undefined) errors.installment = 'Valor inválido';
  const listCash = optionalCents(form.listCash);
  if (listCash === undefined) errors.listCash = 'Valor inválido';
  const listInstallment = optionalCents(form.listInstallment);
  if (listInstallment === undefined) errors.listInstallment = 'Valor inválido';
  const maxInstallments = optionalInt(form.maxInstallments);
  if (maxInstallments === undefined) errors.maxInstallments = 'Número inválido';
  const seats = optionalInt(form.seats);
  if (seats === undefined) errors.seats = 'Número inválido';
  const sortOrder = optionalInt(form.sortOrder);
  if (sortOrder === undefined || sortOrder === null) errors.sortOrder = 'Número inválido';
  const validUntil = form.validUntil ? localInputToIso(form.validUntil) : null;
  if (form.validUntil && validUntil === null) errors.validUntil = 'Data inválida';
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const candidate = {
    name: form.name,
    logoKey: form.logoKey === '' ? null : form.logoKey,
    logoFileId: form.logoFileId,
    logoLightFileId: form.logoLightFileId,
    description: form.description.trim() === '' ? null : form.description,
    cashPriceCents: cash!,
    installmentPriceCents: installment ?? null,
    maxInstallments: maxInstallments ?? null,
    listCashPriceCents: listCash ?? null,
    listInstallmentPriceCents: listInstallment ?? null,
    deliverables: form.deliverables
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean),
    seats: seats ?? null,
    validUntil,
    isActive: form.isActive,
    secondSeatEnabled: form.secondSeatEnabled,
    sortOrder: sortOrder ?? 0,
  };
  const parsed = createProductRequestSchema.safeParse(candidate);
  if (!parsed.success) {
    const map: Record<string, keyof ProductFormState> = {
      name: 'name',
      cashPriceCents: 'cash',
      installmentPriceCents: 'installment',
      maxInstallments: 'maxInstallments',
      deliverables: 'deliverables',
      description: 'description',
      seats: 'seats',
    };
    for (const issue of parsed.error.issues) {
      const key = map[String(issue.path[0])];
      if (key && !errors[key]) errors[key] = issue.message;
    }
    if (Object.keys(errors).length === 0) errors.name = parsed.error.issues[0]?.message ?? 'Dados inválidos';
    return { ok: false, errors };
  }
  return { ok: true, body: candidate };
}
