import { z } from 'zod';
import {
  checkinIncidentKindSchema,
  paymentMethodSchema,
  reportPeriodSchema,
  ticketOriginSchema,
  ticketTierSchema,
  validationMethodSchema,
} from '../enums.js';
import { dateOnlySchema, isoDateTimeSchema } from '../fields.js';
import { goalStatusSchema } from './goal.js';
import { productRefSchema } from './products.js';
import { rankingEntrySchema } from './ranking.js';

/**
 * PAINEL E RELATÓRIOS (F19) — Painel.dc.html (computador; responsivo). Seletor Dia 20 / Dia 21 / Pós-evento / Consolidado.
 *
 *   GET /reports/overview                  ADMIN → PanelOverview          ("Visão geral")
 *   GET /reports/checkins                  ADMIN → CheckinReport          ("Credenciamento")
 *   GET /reports/sales                     REPORTS (LEADER: só o time) → SalesReport   ("Vendas")
 *   GET /reports/finance                   ADMIN → FinanceReport          ("Financeiro")
 *   GET /reports/export/:dataset           ADMIN ?period= → text/csv (UTF-8 com BOM, separador ";", células
 *                                          neutralizadas contra fórmula) · auditoria report.exported
 *
 * Todos aceitam ?period=DAY1|DAY2|POST|ALL (padrão: DAY1/DAY2 se hoje é dia de evento, senão ALL — decidido na PWA).
 * Regra de data: venda conta no dia do fechamento (closed_at); recebimento, no dia do pagamento (paid_at);
 * check-in, no event_day. Contingência (doc 04): os CSV de participantes ativos e pedidos servem de exportação manual.
 * PDF final na identidade BRL fica para depois (fase 2).
 */

export const reportQuerySchema = z.object({ period: reportPeriodSchema.default('ALL') });
export type ReportQuery = z.infer<typeof reportQuerySchema>;
export type ReportInput = z.input<typeof reportQuerySchema>;

const rangeSchema = z.object({ from: dateOnlySchema.nullable(), to: dateOnlySchema.nullable() });

export const hourlyCountSchema = z.object({ hour: z.number().int().min(0).max(23), count: z.number().int() });

export const panelOverviewSchema = z.object({
  period: reportPeriodSchema,
  range: rangeSchema,
  /** "Presentes 1.284 de 3.000 esperados" (ALL: participantes distintos com check-in). */
  checkins: z.object({ present: z.number().int(), expected: z.number().int() }),
  sales: z.object({
    /** "Vendas pagas R$ 2,84 mi · 61 produtos". */
    paidCents: z.number().int(),
    paidItems: z.number().int(),
    /** "Aguardando caixa 11 · R$ 492 mil fechados". */
    awaitingPaymentCount: z.number().int(),
    awaitingPaymentCents: z.number().int(),
    /** "Sem credenciamento R$ 310 mil · vendas sem tag" (pagas, seller nulo). */
    directPaidCents: z.number().int(),
  }),
  goal: goalStatusSchema,
  /** "Chegada do público" por hora (check-ins aprovados). */
  arrivalsByHour: z.array(hourlyCountSchema),
  /** "Pico entre 9h e 10h" (hora de início) ou null. */
  peakHour: z.number().int().nullable(),
  /** "QR 94%, manual 6%" (0 a 1). */
  qrShare: z.number(),
  manualShare: z.number(),
  ranking: z.array(rankingEntrySchema),
  generatedAt: isoDateTimeSchema,
});
export type PanelOverview = z.infer<typeof panelOverviewSchema>;

export const checkinReportSchema = z.object({
  period: reportPeriodSchema,
  range: rangeSchema,
  present: z.number().int(),
  expected: z.number().int(),
  arrivalsByHour: z.array(hourlyCountSchema),
  peakHour: z.number().int().nullable(),
  byCredentialer: z.array(z.object({ userId: z.uuid(), displayName: z.string(), count: z.number().int() })),
  byEntryPoint: z.array(z.object({ entryPoint: z.string().nullable(), count: z.number().int() })),
  byMethod: z.array(z.object({ method: validationMethodSchema, count: z.number().int() })),
  incidents: z.array(z.object({ kind: checkinIncidentKindSchema, count: z.number().int() })),
  /** No-show por ingresso e origem. */
  noShow: z.array(
    z.object({
      category: z.string().nullable(),
      tier: ticketTierSchema.nullable(),
      origin: ticketOriginSchema,
      expected: z.number().int(),
      present: z.number().int(),
      absent: z.number().int(),
    }),
  ),
  /** Retenção entre os dias (só faz sentido com 2 dias). */
  retention: z.object({ day1: z.number().int(), day2: z.number().int(), both: z.number().int() }),
  generatedAt: isoDateTimeSchema,
});
export type CheckinReport = z.infer<typeof checkinReportSchema>;

export const salesReportSchema = z.object({
  period: reportPeriodSchema,
  range: rangeSchema,
  /** "Time Matheus" para LEADER; null para ADMIN (tudo). */
  scopeLabel: z.string().nullable(),
  totals: z.object({
    soldCents: z.number().int(),
    paidCents: z.number().int(),
    orders: z.number().int(),
    items: z.number().int(),
    averageTicketCents: z.number().int(),
  }),
  /** Com tag x sem credenciamento (pagos). */
  bySellerVsDirect: z.object({ sellerPaidCents: z.number().int(), directPaidCents: z.number().int() }),
  byProduct: z.array(
    z.object({
      product: productRefSchema,
      items: z.number().int(),
      soldCents: z.number().int(),
      paidCents: z.number().int(),
    }),
  ),
  funnel: z.object({
    open: z.number().int(),
    closed: z.number().int(),
    formFilled: z.number().int(),
    paid: z.number().int(),
    contractSigned: z.number().int(),
    canceled: z.number().int(),
  }),
  /** Conversão por tipo de ingresso: ativos no período x compradores (pago). */
  conversionByCategory: z.array(
    z.object({
      category: z.string().nullable(),
      tier: ticketTierSchema.nullable(),
      active: z.number().int(),
      buyers: z.number().int(),
      rate: z.number(),
    }),
  ),
  ranking: z.array(rankingEntrySchema),
  generatedAt: isoDateTimeSchema,
});
export type SalesReport = z.infer<typeof salesReportSchema>;

export const financeReportSchema = z.object({
  period: reportPeriodSchema,
  range: rangeSchema,
  byMethod: z.array(z.object({ method: paymentMethodSchema, count: z.number().int(), amountCents: z.number().int() })),
  reconciliation: z.object({
    registered: z.object({ count: z.number().int(), amountCents: z.number().int() }),
    checked: z.object({ count: z.number().int(), amountCents: z.number().int() }),
    divergent: z.object({ count: z.number().int(), amountCents: z.number().int() }),
  }),
  /** Fechados ainda não quitados. */
  pendingCents: z.number().int(),
  cancellations: z.object({
    count: z.number().int(),
    canceledCents: z.number().int(),
    refundedCents: z.number().int(),
  }),
  generatedAt: isoDateTimeSchema,
});
export type FinanceReport = z.infer<typeof financeReportSchema>;

/**
 * Exportações CSV. invoices = NF: uma linha por pedido pago com split 80% produto / 20% ISS (splitInvoice).
 * sales-by-seller = base para comissão (só valores pagos por pessoa; as regras de comissão não estão no app).
 * staff-access = diárias (primeiro e último acesso por pessoa e dia).
 * contract-data = Dados de contrato (contracts.ts): CNPJ e CPFs completos, exceção formal como a NF.
 */
export const EXPORT_DATASETS = [
  'participants',
  'active-participants',
  'checkins',
  'incidents',
  'orders',
  'payments',
  'invoices',
  'sales-by-seller',
  'staff-access',
  'whatsapp-contacts',
  'contract-data',
] as const;
export const exportDatasetSchema = z.enum(EXPORT_DATASETS);
export type ExportDataset = z.infer<typeof exportDatasetSchema>;

export const EXPORT_DATASET_LABELS: Record<ExportDataset, string> = {
  participants: 'Participantes',
  'active-participants': 'Participantes ativos',
  checkins: 'Check-ins',
  incidents: 'Ocorrências do credenciamento',
  orders: 'Pedidos',
  payments: 'Pagamentos',
  invoices: 'Nota fiscal (80% produto, 20% ISS)',
  'sales-by-seller': 'Vendas por vendedor',
  'staff-access': 'Acessos da equipe (diárias)',
  'whatsapp-contacts': 'Contatos por WhatsApp',
  'contract-data': 'Dados de contrato',
};
