import { z } from 'zod';

/**
 * Códigos de erro estáveis da API. O frontend decide o comportamento pelo `code`,
 * nunca pelo texto de `message` (que é pt-BR, pronto para exibição).
 */
export const ERROR_CODES = [
  // genéricos
  'VALIDATION_ERROR', // 422 — corpo/query/parâmetro inválido (ver details)
  'UNAUTHENTICATED', // 401 — sem sessão válida
  'FORBIDDEN', // 403 — perfil sem permissão
  'CSRF_INVALID', // 403 — token CSRF ausente/incorreto ou origem não permitida
  'NOT_FOUND', // 404
  'CONFLICT', // 409
  'PAYLOAD_TOO_LARGE', // 413
  'RATE_LIMITED', // 429 — ver retryAfterSeconds
  'INTERNAL_ERROR', // 500
  'SERVICE_UNAVAILABLE', // 503 — dependência externa fora do ar
  // autenticação e convite
  'INVALID_CREDENTIALS', // 401
  'ACCOUNT_DISABLED', // 403 — pessoa desativada
  'ACCOUNT_BLOCKED', // 403 — pessoa bloqueada pelo admin (sessões derrubadas)
  'ACCOUNT_PENDING_INVITE', // 403 — convite ainda não aceito (sem senha)
  'ACCOUNT_LOCKED', // 429 — bloqueio temporário por tentativas
  'PASSWORD_CHANGE_REQUIRED', // 403 — senha inicial/temporária: só é possível trocar a senha
  'CURRENT_PASSWORD_INVALID', // 400
  'WEAK_PASSWORD', // 422
  'INVITE_INVALID', // 410 — convite inexistente, já usado, substituído ou expirado (mensagem uniforme)
  // equipe
  'CPF_IN_USE', // 409
  'WHATSAPP_IN_USE', // 409
  'EMAIL_IN_USE', // 409
  'LAST_ADMIN', // 409 — não é possível bloquear/desativar/tirar o perfil do último admin ativo
  'SELF_ACTION_FORBIDDEN', // 409 — não é possível bloquear/desativar a si mesmo nem tirar o próprio perfil ADMIN
  'INVITE_NOT_ALLOWED', // 409 — pessoa bloqueada ou desativada não recebe convite
  'WHATSAPP_NOT_CONFIGURED', // 409 — conexão com a uazapi não configurada
  // arquivos
  'FILE_TYPE_NOT_ALLOWED', // 415 — só JPEG, PNG, WebP (e PDF para comprovante)
  'FILE_TOO_LARGE', // 413 — acima de FILE_MAX_BYTES
  // importação
  'IMPORT_FILE_INVALID', // 422
  'IMPORT_FILE_TOO_LARGE', // 413
  'IMPORT_INVALID_STATE', // 409
  'IMPORT_MAPPING_INVALID', // 422
  // credenciamento
  'TICKET_INVALID_STATE', // 409
  'REQUEST_ID_REUSED', // 409 — requestId já usado para OUTRO ingresso (leitura deve ser refeita)
  'EVENT_NOT_ACTIVE', // 409 — evento em rascunho ou arquivado não aceita check-in
  'EVENT_NOT_CONFIGURED', // 409 — nenhum evento padrão ativo
  // vendas
  'PRODUCT_UNAVAILABLE', // 409 — produto inativo, fora da validade ou sem vagas
  'PRODUCT_ALREADY_CLAIMED', // 409 — outro vendedor já fechou este produto com este cliente (meta: sellerName, closedAt, orderNumber)
  'ORDER_INVALID_STATE', // 409 — ação não permitida no status atual do pedido
  'DISCOUNT_PENDING', // 409 — há pedido de desconto aguardando decisão
  'APPROVAL_PENDING', // 409 — já existe pedido (desconto/cancelamento) pendente para este pedido
  'APPROVAL_ALREADY_DECIDED', // 409
  'SELF_APPROVAL_FORBIDDEN', // 403 — ninguém aprova o próprio pedido
  'APPROVAL_OUT_OF_SCOPE', // 403 — líder só decide pedidos do próprio time
  'RECEIPT_REQUIRED', // 422 — pagamento sem comprovante
  'RECEIPT_INVALID', // 422 — arquivo inexistente, de outra finalidade, de outra pessoa ou já usado
  'PAYMENT_POSSIBLE_DUPLICATE', // 409 — mesmo ID de transação, mesmo comprovante ou mesmo valor em minutos (meta: matches); reenviar com confirmDuplicate
  'ORDER_FORM_INVALID', // 410 — link do formulário inexistente ou pedido cancelado (mensagem uniforme)
  'ORDER_FORM_CLOSED', // 409 — contrato já assinado: formulário não aceita mais alteração
  // meta
  'MILESTONE_REACHED', // 409 — marco já atingido não pode ser removido nem ter o valor alterado
  // Atena e push
  'ASSISTANT_UNAVAILABLE', // 503 — sem chave ou sem base de conhecimento ("Atena indisponível")
  'PUSH_DISABLED', // 409 — servidor sem chaves VAPID
  // impressão remota da etiqueta
  'PRINT_STATION_OFFLINE', // 409 — nenhum computador de impressão online (ou o escolhido saiu do ar)
  'PRINT_JOB_UNAVAILABLE', // 409 — trabalho já pego por outro computador, expirado ou já finalizado
  'EVENT_RESET_NOT_ALLOWED', // 409 — reset/ponto de partida só antes do início do evento (ou sem ponto de partida)
] as const;

export const errorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

export const fieldErrorSchema = z.object({
  /** Caminho do campo em notação de ponto (ex.: "passwordConfirmation", "mapping.document"). */
  path: z.string(),
  message: z.string(),
});
export type FieldError = z.infer<typeof fieldErrorSchema>;

/** Corpo de TODA resposta de erro da API. */
export const apiErrorSchema = z.object({
  statusCode: z.number().int(),
  code: errorCodeSchema,
  message: z.string(),
  details: z.array(fieldErrorSchema).optional(),
  /** Segundos até poder tentar de novo (RATE_LIMITED, ACCOUNT_LOCKED). */
  retryAfterSeconds: z.number().int().optional(),
  /** Dados extras específicos do código . */
  meta: z.record(z.string(), z.unknown()).optional(),
  requestId: z.string().optional(),
});
export type ApiErrorBody = z.infer<typeof apiErrorSchema>;

/** Mensagem uniforme para convite inválido (não revela se existiu, expirou ou foi usado). */
export const INVITE_INVALID_MESSAGE =
  'Este convite não vale mais. Peça ao admin um novo convite pelo WhatsApp.';

/** Mensagem uniforme para link de formulário inválido. */
export const ORDER_FORM_INVALID_MESSAGE =
  'Este link não está mais disponível. Fale com quem atendeu você no evento.';

/** Mensagem exibida quando a Atena não está configurada (sem chave da API ou sem base de conhecimento). */
export const ASSISTANT_UNAVAILABLE_MESSAGE =
  'A Atena está indisponível no momento. Fale com seu líder ou com o admin.';

export const GENERIC_ERROR_MESSAGE = 'Não foi possível concluir a operação. Tente novamente em instantes.';
