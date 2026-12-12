import { z } from 'zod';
import { orderStatusSchema } from '../enums.js';
import { isoDateTimeSchema, searchTermSchema } from '../fields.js';
import { pageQuerySchema, paginatedSchema } from '../pagination.js';
import { productRefSchema } from './products.js';

/**
 * CONTRATOS (Fase 3, parte 1): consulta e exportação dos DADOS DE CONTRATO enviados pelo cliente no formulário
 * (order-form.ts). Geração do documento e assinatura eletrônica (Autentique) vêm nas próximas partes.
 *
 *   GET  /contracts                         ADMIN ListContractsQuery → ContractListResponse
 *                                           Pedidos fechados (CLOSED em diante, sem CANCELED) com a ETAPA do contrato;
 *                                           filtro por etapa, busca por nº do pedido, cliente ou razão social; contagem
 *                                           por etapa (abas). Documentos sempre mascarados.
 *   GET  /orders/:id/contract-data          mesmo escopo de GET /orders/:id (CLIENT_DESK) → ContractData
 *                                           404 NOT_FOUND se o formulário ainda não foi enviado. Documentos mascarados.
 *   POST /orders/:id/contract-data/reveal   ADMIN → ContractDataDocuments (CNPJ e CPFs completos, por toque explícito;
 *                                           auditoria order.contract_data_revealed, sem os números no registro)
 *   GET  /reports/export/contract-data      ADMIN → CSV "Dados de contrato" (reports.ts): uma linha por pedido com
 *                                           formulário enviado (sem CANCELED), nas colunas do modelo da planilha da BRL
 *                                           (pedido, status, cliente, vendedor, valor_total, enviado_em, atualizado_em,
 *                                           razao_social, cnpj, cep, rua, numero, complemento, bairro, cidade, uf,
 *                                           representante, cpf_representante, cargo_representante, email_representante,
 *                                           telefone_representante, tem_socio, socio, cpf_socio, cargo_socio, email_socio,
 *                                           telefone_socio, produtos) + segunda_cadeira no fim. CNPJ e CPFs COMPLETOS:
 *                                           exceção formal à regra do documento mascarado, como a exportação de NF (o
 *                                           contrato exige o número inteiro); só ADMIN e auditada em report.exported.
 *
 * ETAPA do contrato (ContractStage), calculada:
 *   AWAITING_FORM    fechado e o formulário ainda tem o que receber (não enviado, ou sócio marcado sem os dados dele)
 *   AWAITING_PAYMENT formulário completo, pedido ainda não PAID (CLOSED, FORM_FILLED ou PAYMENT_REVIEW)
 *   READY            formulário completo e pedido PAID: pronto para emitir o contrato
 *   SIGNED           CONTRACT_SIGNED
 */

export const CONTRACT_STAGES = ['AWAITING_FORM', 'AWAITING_PAYMENT', 'READY', 'SIGNED'] as const;
export const contractStageSchema = z.enum(CONTRACT_STAGES);
export type ContractStage = z.infer<typeof contractStageSchema>;

export const CONTRACT_STAGE_LABELS: Record<ContractStage, string> = {
  AWAITING_FORM: 'Aguardando formulário',
  AWAITING_PAYMENT: 'Aguardando pagamento',
  READY: 'Pronto para contrato',
  SIGNED: 'Contrato assinado',
};

const signerSchema = z.object({
  fullName: z.string(),
  /** CPF mascarado ("***.982.247-**"); null se não informado. */
  documentMasked: z.string().nullable(),
  jobTitle: z.string(),
  email: z.string(),
  phone: z.string(),
});
export type ContractSigner = z.infer<typeof signerSchema>;

/** Respostas do formulário de contrato de um pedido (documentos mascarados). */
export const contractDataSchema = z.object({
  orderId: z.uuid(),
  orderNumber: z.number().int(),
  submittedAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
  company: z.object({
    legalName: z.string(),
    /** CNPJ mascarado ("**.345.678/0001-**"). */
    documentMasked: z.string(),
    address: z.object({
      zipCode: z.string(),
      street: z.string(),
      number: z.string(),
      complement: z.string().nullable(),
      district: z.string(),
      city: z.string(),
      state: z.string(),
    }),
  }),
  /** Quem assina pela empresa (recebe o contrato por e-mail). */
  representative: signerSchema,
  /** Sócio que também assina (null sem sócio). */
  partner: signerSchema.nullable(),
  includesSecondSeat: z.boolean(),
});
export type ContractData = z.infer<typeof contractDataSchema>;

/** Documentos completos (POST /orders/:id/contract-data/reveal, auditado). */
export const contractDataDocumentsSchema = z.object({
  companyDocument: z.string(),
  representativeDocument: z.string().nullable(),
  partnerDocument: z.string().nullable(),
});
export type ContractDataDocuments = z.infer<typeof contractDataDocumentsSchema>;

export const contractListItemSchema = z.object({
  orderId: z.uuid(),
  orderNumber: z.number().int(),
  orderStatus: orderStatusSchema,
  stage: contractStageSchema,
  customerName: z.string(),
  sellerDisplayName: z.string().nullable(),
  totalCents: z.number().int(),
  products: z.array(productRefSchema),
  /** Razão social informada no formulário (null antes do envio). */
  companyLegalName: z.string().nullable(),
  /** Quem assina pela empresa (null antes do envio). */
  representativeName: z.string().nullable(),
  includesPartner: z.boolean(),
  closedAt: isoDateTimeSchema.nullable(),
  formSubmittedAt: isoDateTimeSchema.nullable(),
  paidAt: isoDateTimeSchema.nullable(),
  contractSignedAt: isoDateTimeSchema.nullable(),
});
export type ContractListItem = z.infer<typeof contractListItemSchema>;

export const listContractsQuerySchema = pageQuerySchema.extend({
  stage: contractStageSchema.optional(),
  q: searchTermSchema.optional(),
});
export type ListContractsQuery = z.infer<typeof listContractsQuerySchema>;
export type ListContractsInput = z.input<typeof listContractsQuerySchema>;

export const contractListResponseSchema = paginatedSchema(contractListItemSchema).extend({
  /** Quantidade por etapa (com a busca aplicada, sem o filtro de etapa): abas com contador. */
  counts: z.record(contractStageSchema, z.number().int()),
});
export type ContractListResponse = z.infer<typeof contractListResponseSchema>;
