import { z } from 'zod';
import { isValidCnpj, normalizeDocument } from '../document.js';
import { orderStatusSchema, paymentConditionSchema } from '../enums.js';
import { productLogoKeySchema } from './products.js';
import { cpfSchema, emailSchema, isoDateTimeSchema, optionalTextSchema, personNameSchema } from '../fields.js';

/**
 * FORMULÁRIO PÚBLICO DE FECHAMENTO (F9 + adição /sistemas/ajuste-from-mirante, 12_Formulario_de_Fechamento.md) — a
 * ÚNICA tela usada pelo cliente. Página /formulario#<token> da PWA (sem login; o token vai no FRAGMENTO e é enviado
 * no corpo, nunca na URL da API). Telas "22 · formulário de fechamento" e "23 · dados recebidos e pagamento"
 * (claro por padrão, com opção de escuro).
 *
 *   POST /public/order-form/inspect   público  { token } → OrderFormPrefill
 *   POST /public/order-form/lookup    público  { token, kind: 'CEP'|'CNPJ', value } → OrderFormLookupResponse
 *                                     CEP pelo ViaCEP e CNPJ pela BrasilAPI, consultados PELA API (timeout ~4 s; a
 *                                     página não chama serviços de fora). Não achou → 404 NOT_FOUND; serviço fora do ar
 *                                     → 503 SERVICE_UNAVAILABLE (o cliente digita à mão). Limite próprio: 60/h por token.
 *   POST /public/order-form/submit    público  { token, answers } → OrderFormSubmitResponse
 *
 * REGRAS (decisões do Anderson em 17/11/2026):
 * - Todo contrato é B2B: empresa (CNPJ, razão social, endereço com CEP) + quem assina por ela (nome, CPF, cargo,
 *   e-mail que recebe o contrato, WhatsApp). O formulário NÃO pergunta forma de pagamento nem valores (vêm do pedido).
 * - Chega pré-preenchido com o que já temos (base Eduzz/Typeform, correções do vendedor, envio anterior).
 * - SÓCIO: no máximo 1, +30% (PARTNER_SURCHARGE_BPS em money.ts) à vista ou parcelado; ele TAMBÉM ASSINA (contrato
 *   com dois signatários, cada um no próprio e-mail). O cliente marca aqui OU o vendedor marca no pedido
 *   (PUT /orders/:id/partner): é o mesmo campo orders.includes_partner. Marcar/desmarcar aqui recalcula o pedido
 *   (orderTotalCents) e avisa o vendedor. Com pagamento já registrado, a escolha do sócio fica travada
 *   (partnerLocked = true; enviar valor diferente → ORDER_INVALID_STATE).
 * - CPF de quem assina: o inspect NUNCA devolve CPF completo (vai mascarado). Se a base já tem o CPF do participante
 *   (hasDocumentOnFile), o cliente pode deixar representative.document vazio: a API usa o da base. Se digitar, vale o
 *   digitado. Mesma regra para o CPF do sócio já enviado antes (partner.hasDocumentOnFile).
 *   O CPF do sócio não pode ser igual ao de quem assina.
 *
 * AO ENVIAR (uma transação): grava order_contract_forms.answers (JSON completo, com o sócio e os CPFs normalizados);
 * grava/atualiza order_partners (ou apaga, se desmarcou) e liga ao participante do evento com o mesmo CPF;
 * recalcula o pedido; CLOSED → FORM_FILLED (formFilledAt); atualiza o cadastro do participante: empresa, CNPJ e
 * endereço SEMPRE; cargo, e-mail e WhatsApp SÓ quando quem assina é o próprio participante (mesmo CPF), guardando o
 * valor anterior em customer_contact_changes (origem FORM); SSE pedido:atualizado + aviso FORM_FILLED (com push) ao
 * vendedor dono; o pedido aparece pronto na fila do caixa. Reenviar substitui as respostas enquanto o link valer.
 *
 * VALIDADE DO LINK: token de 160 bits, HMAC(APP_SECRET, "order-form:v1" ‖ order.id ‖ form_nonce); o banco guarda só o
 * hash. Expira 7 dias depois do fechamento (orders.form_expires_at; renovável por mais 7 dias em
 * POST /orders/:id/form-link/renew, contracts/orders.ts), quando o pedido é cancelado ou quando o pedido é pago COM o
 * formulário já completo. "Completo" = enviado E, se o pedido tem sócio (includes_partner), com os dados do sócio
 * gravados (order_partners). Pago antes de completar: o link continua valendo até o envio (os dados são
 * necessários para o contrato), sem poder mudar o sócio. Sócio marcado pelo vendedor DEPOIS do envio: o formulário
 * volta a aceitar envio (pendingPartnerData = true) para o cliente informar os dados do sócio. Inválido/expirado/cancelado → ORDER_FORM_INVALID (410,
 * mensagem uniforme). Limites: 300/h por IP (bloqueio de 60 s; clientes compartilham o Wi-Fi do evento), 20/h por
 * token (inspect/submit). Auditoria: order.form_submitted (sem as respostas) e order.partner_changed quando muda.
 * "Pagar agora" (gateway Pagar.me) é decisão em aberto: a tela de dados recebidos mostra só "Pagar no caixa do
 * evento" com o número do pedido (paymentOptions).
 */

const orderFormTokenSchema = z.string().min(20, 'Link inválido').max(128, 'Link inválido');

export const orderFormInspectRequestSchema = z.object({ token: orderFormTokenSchema });
export type OrderFormInspectRequest = z.infer<typeof orderFormInspectRequestSchema>;

export const BRAZIL_STATES = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA',
  'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
] as const;
export const brazilStateSchema = z.enum(BRAZIL_STATES, { error: 'Escolha o estado' });

/** CNPJ (numérico ou alfanumérico da Receita): aceita máscara; guarda os 14 caracteres; dígitos conferidos. */
export const cnpjSchema = z
  .string({ error: 'Informe o CNPJ' })
  .trim()
  .transform((value) => normalizeDocument(value))
  .refine((value) => isValidCnpj(value), { error: 'CNPJ inválido' });

export const zipCodeSchema = z
  .string({ error: 'Informe o CEP' })
  .trim()
  .transform((value) => value.replace(/\D/g, ''))
  .refine((value) => value.length === 8, { error: 'CEP inválido' });

const contactPhoneSchema = z
  .string({ error: 'Informe o WhatsApp' })
  .trim()
  .transform((value) => value.replace(/\D/g, ''))
  .refine((value) => value.length >= 10 && value.length <= 13, { error: 'WhatsApp inválido (inclua o DDD)' });

const jobTitleSchema = z.string({ error: 'Informe o cargo' }).trim().min(2, 'Informe o cargo').max(120, 'Cargo muito longo');

/** CPF opcional: vazio = usar o que já está na base (só vale quando hasDocumentOnFile). */
const optionalCpfSchema = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  cpfSchema.optional(),
);

export const companyAddressSchema = z.object({
  zipCode: zipCodeSchema,
  street: z.string().trim().min(2, 'Informe a rua').max(160),
  number: z.string().trim().min(1, 'Informe o número').max(20),
  complement: optionalTextSchema(80).optional(),
  district: z.string().trim().min(2, 'Informe o bairro').max(80),
  city: z.string().trim().min(2, 'Informe a cidade').max(80),
  state: brazilStateSchema,
});
export type CompanyAddress = z.infer<typeof companyAddressSchema>;

/** Dados para o contrato (campos dos modelos oficiais Vanguard e Iron Business). */
export const contractFormAnswersSchema = z
  .object({
    company: z.object({
      document: cnpjSchema,
      legalName: z.string({ error: 'Informe a razão social' }).trim().min(2, 'Informe a razão social').max(160),
      address: companyAddressSchema,
    }),
    representative: z.object({
      fullName: personNameSchema,
      document: optionalCpfSchema,
      jobTitle: jobTitleSchema,
      /** Recebe o contrato para assinar. */
      email: emailSchema,
      phone: contactPhoneSchema,
    }),
    includesPartner: z.boolean(),
    partner: z
      .object({
        fullName: personNameSchema,
        document: optionalCpfSchema,
        jobTitle: jobTitleSchema,
        email: emailSchema,
        phone: contactPhoneSchema,
      })
      .nullable()
      .optional(),
    acceptsTerms: z.literal(true, {
      error: 'É preciso confirmar que os dados estão corretos e que você vai receber o contrato por e-mail',
    }),
  })
  .refine((data) => !data.includesPartner || data.partner, {
    path: ['partner'],
    error: 'Informe os dados do sócio',
  })
  .refine(
    (data) =>
      !data.partner?.document || !data.representative.document || data.partner.document !== data.representative.document,
    { path: ['partner', 'document'], error: 'O CPF do sócio precisa ser diferente do CPF de quem assina' },
  );
export type ContractFormAnswers = z.infer<typeof contractFormAnswersSchema>;
export type ContractFormInput = z.input<typeof contractFormAnswersSchema>;

const personPrefillSchema = z.object({
  fullName: z.string().nullable(),
  /** CPF mascarado ("***.982.247-**"); null se não há CPF na base. */
  documentMasked: z.string().nullable(),
  /** true = pode deixar o CPF em branco (a API usa o da base). */
  hasDocumentOnFile: z.boolean(),
  jobTitle: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
});

export const orderFormPrefillSchema = z.object({
  eventName: z.string(),
  orderNumber: z.number().int(),
  status: orderStatusSchema,
  sellerDisplayName: z.string().nullable(),
  items: z.array(
    z.object({
      productName: z.string(),
      /** Logo oficial do produto (PRODUCT_LOGO_KEYS), quando houver; senão a tela mostra o nome. */
      logoKey: productLogoKeySchema.nullable(),
      /** Logo enviado pelo admin (GET /product-logos/:fileId, público); tem prioridade sobre logoKey. */
      logoUrl: z.string().nullable(),
      /** Logo enviado para o tema claro (opcional). */
      logoLightUrl: z.string().nullable(),
      condition: paymentConditionSchema,
      unitPriceCents: z.number().int(),
    }),
  ),
  /** Valor da condição (cardápio), sem o sócio. */
  subtotalCents: z.number().int(),
  discountBps: z.number().int(),
  /** Totais calculados pela API (orderTotalCents), para a prévia ao marcar/desmarcar o sócio. */
  totalWithoutPartnerCents: z.number().int(),
  totalWithPartnerCents: z.number().int(),
  /** Total atual do pedido (com ou sem sócio, conforme includesPartner). */
  totalCents: z.number().int(),
  includesPartner: z.boolean(),
  includesSecondSeat: z.boolean(),
  secondSeatSurchargeCents: z.number().int(),
  /** true quando já há pagamento registrado: a escolha do sócio não pode mudar. */
  partnerLocked: z.boolean(),
  /** Pedido com sócio, formulário já enviado e dados do sócio ainda faltando (vendedor marcou depois do envio). */
  pendingPartnerData: z.boolean(),
  prefill: z.object({
    company: z.object({
      document: z.string().nullable(),
      legalName: z.string().nullable(),
      address: z
        .object({
          zipCode: z.string(),
          street: z.string(),
          number: z.string(),
          complement: z.string().nullable(),
          district: z.string(),
          city: z.string(),
          state: z.string(),
        })
        .nullable(),
    }),
    representative: personPrefillSchema,
    partner: personPrefillSchema.nullable(),
  }),
  /** Já enviado antes (pode reenviar enquanto o link valer). */
  submittedAt: isoDateTimeSchema.nullable(),
  /** false quando o formulário não aceita mais envio (ex.: contrato assinado). */
  editable: z.boolean(),
  expiresAt: isoDateTimeSchema.nullable(),
});
export type OrderFormPrefill = z.infer<typeof orderFormPrefillSchema>;

export const ORDER_FORM_LOOKUP_KINDS = ['CEP', 'CNPJ'] as const;

export const orderFormLookupRequestSchema = z.discriminatedUnion('kind', [
  z.object({ token: orderFormTokenSchema, kind: z.literal('CEP'), value: zipCodeSchema }),
  z.object({ token: orderFormTokenSchema, kind: z.literal('CNPJ'), value: cnpjSchema }),
]);
export type OrderFormLookupRequest = z.input<typeof orderFormLookupRequestSchema>;

const lookupAddressSchema = z.object({
  zipCode: z.string(),
  street: z.string().nullable(),
  number: z.string().nullable(),
  complement: z.string().nullable(),
  district: z.string().nullable(),
  city: z.string().nullable(),
  state: z.string().nullable(),
});

export const orderFormLookupResponseSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('CEP'), address: lookupAddressSchema }),
  z.object({
    kind: z.literal('CNPJ'),
    company: z.object({
      document: z.string(),
      legalName: z.string(),
      tradeName: z.string().nullable(),
      /** "ATIVA", "BAIXADA"... como a Receita informa. */
      registrationStatus: z.string().nullable(),
      address: lookupAddressSchema.nullable(),
    }),
  }),
]);
export type OrderFormLookupResponse = z.infer<typeof orderFormLookupResponseSchema>;

export const orderFormSubmitRequestSchema = z.object({
  token: orderFormTokenSchema,
  answers: contractFormAnswersSchema,
});
export type OrderFormSubmitRequest = z.infer<typeof orderFormSubmitRequestSchema>;

export const ORDER_FORM_PAYMENT_OPTIONS = ['CASHIER', 'PAY_NOW'] as const;

export const orderFormSubmitResponseSchema = z.object({
  orderNumber: z.number().int(),
  submittedAt: isoDateTimeSchema,
  totalCents: z.number().int(),
  includesPartner: z.boolean(),
  /** Já pago (pagamento registrado antes do formulário): a tela mostra "pagamento confirmado". */
  paid: z.boolean(),
  /** Próximos passos exibidos em "Dados recebidos". Hoje só CASHIER ("Pagar no caixa do evento"). */
  paymentOptions: z.array(z.enum(ORDER_FORM_PAYMENT_OPTIONS)),
});
export type OrderFormSubmitResponse = z.infer<typeof orderFormSubmitResponseSchema>;
