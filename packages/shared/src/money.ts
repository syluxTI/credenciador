/**
 * Dinheiro sempre em CENTAVOS inteiros (R$ 42.000,00 = 4_200_000). Nunca use float para somar valores.
 * Desconto em pontos-base: 500 = 5%.
 */

const BRL_WHOLE = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
const BRL_CENTS = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const BRL_COMPACT = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

/** 4_200_000 → "R$ 42.000" · 4_200_050 → "R$ 42.000,50" (centavos só quando existem). */
export function formatBRL(cents: number): string {
  const reais = cents / 100;
  const body = Number.isInteger(reais) ? BRL_WHOLE.format(Math.abs(reais)) : BRL_CENTS.format(Math.abs(reais));
  return `${cents < 0 ? '-' : ''}R$ ${body}`;
}

/** Valor herói/compacto: "R$ 2,84 mi", "R$ 760 mil", "R$ 980". */
export function formatBRLCompact(cents: number): string {
  const reais = Math.abs(cents) / 100;
  const sign = cents < 0 ? '-' : '';
  if (reais >= 1_000_000) return `${sign}R$ ${BRL_COMPACT.format(Math.floor(reais / 10_000) / 100)} mi`;
  if (reais >= 1_000) return `${sign}R$ ${BRL_WHOLE.format(Math.floor(reais / 1_000))} mil`;
  return `${sign}R$ ${BRL_WHOLE.format(Math.floor(reais))}`;
}

/** Converte reais digitados ("42.000,50", "42000") em centavos; null se inválido. */
export function parseBRLToCents(input: string): number | null {
  const clean = input.replace(/[R$\s]/g, '').replace(/\./g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

/** Total com desconto (arredonda o desconto para o centavo mais próximo). */
export function applyDiscount(subtotalCents: number, discountBps: number): number {
  const discount = Math.round((subtotalCents * discountBps) / 10_000);
  return subtotalCents - discount;
}

/**
 * SÓCIO NO PROGRAMA (12_Formulario_de_Fechamento.md): no máximo 1 sócio por contrato, com acréscimo de 30% sobre o
 * valor da condição escolhida (o subtotal do cardápio, à vista ou parcelado). Ex.: Vanguard parcelado 48.000 → 62.400.
 */
export const PARTNER_SURCHARGE_BPS = 3_000;

/** Acréscimo do sócio sobre o subtotal (arredonda para o centavo mais próximo). */
export function partnerSurchargeCents(subtotalCents: number): number {
  return Math.round((subtotalCents * PARTNER_SURCHARGE_BPS) / 10_000);
}

export const SECOND_SEAT_SURCHARGE_BPS = 5_000;

export function secondSeatSurchargeCents(subtotalCents: number): number {
  return Math.round((subtotalCents * SECOND_SEAT_SURCHARGE_BPS) / 10_000);
}

/**
 * Total do pedido: (subtotal + acréscimo do sócio) − desconto aprovado. O desconto vale sobre o valor do contrato
 * inteiro (com o sócio). FONTE ÚNICA do cálculo: API (itens, desconto, sócio, formulário) e PWA (prévia) usam esta.
 */
export function orderTotalCents(
  subtotalCents: number,
  discountBps: number,
  includesPartner: boolean,
  includesSecondSeat = false,
): number {
  const base =
    subtotalCents +
    (includesPartner ? partnerSurchargeCents(subtotalCents) : 0) +
    (includesSecondSeat ? secondSeatSurchargeCents(subtotalCents) : 0);
  return applyDiscount(base, discountBps);
}

/** 500 → "5%" · 250 → "2,5%". */
export function formatPercentBps(bps: number): string {
  return `${BRL_COMPACT.format(bps / 100)}%`;
}

/** Split da nota fiscal (regra do evento): 80% produto, 20% ISS. A diferença de arredondamento fica no produto. */
export const INVOICE_SERVICE_SHARE_BPS = 2_000;
export function splitInvoice(totalCents: number): { productCents: number; serviceCents: number } {
  const serviceCents = Math.round((totalCents * INVOICE_SERVICE_SHARE_BPS) / 10_000);
  return { productCents: totalCents - serviceCents, serviceCents };
}
