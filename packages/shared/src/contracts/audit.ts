import { z } from 'zod';
import { type AuditAction, auditOutcomeSchema } from '../enums.js';
import { idSchema, isoDateTimeInputSchema, isoDateTimeSchema } from '../fields.js';
import { pageQuerySchema, paginatedSchema } from '../pagination.js';

/**
 * AUDITORIA — somente leitura, somente ADMIN (/painel/auditoria). Os registros são imutáveis (append-only no banco).
 *
 *   GET /audit-logs   → Paginated<AuditLog>
 */

export const auditLogSchema = z.object({
  id: z.uuid(),
  occurredAt: isoDateTimeSchema,
  /** Uma das AUDIT_ACTIONS (ex.: "ticket.validation.duplicate"). */
  action: z.string(),
  outcome: auditOutcomeSchema,
  actor: z.object({
    userId: z.uuid().nullable(),
    /** Perfis no momento do evento (texto: registros antigos podem trazer "CUSTOMER"). */
    roles: z.array(z.string()),
    /** Nome do ator no momento do evento (ou identificador mascarado, para tentativas anônimas). */
    label: z.string().nullable(),
  }),
  entityType: z.string().nullable(),
  entityId: z.string().nullable(),
  ip: z.string().nullable(),
  userAgent: z.string().nullable(),
  requestId: z.string().nullable(),
  /** Detalhes sem segredos nem documento completo. */
  metadata: z.record(z.string(), z.unknown()),
});
export type AuditLog = z.infer<typeof auditLogSchema>;

export const listAuditLogsQuerySchema = pageQuerySchema.extend({
  /** Ação exata ou prefixo (ex.: "auth." ou "ticket.validation."). */
  action: z.string().trim().max(80).optional(),
  outcome: auditOutcomeSchema.optional(),
  actorUserId: idSchema.optional(),
  entityType: z.string().trim().max(40).optional(),
  entityId: z.string().trim().max(80).optional(),
  from: isoDateTimeInputSchema.optional(),
  to: isoDateTimeInputSchema.optional(),
});
export type ListAuditLogsQuery = z.infer<typeof listAuditLogsQuerySchema>;
export type ListAuditLogsInput = z.input<typeof listAuditLogsQuerySchema>;

export const auditLogListResponseSchema = paginatedSchema(auditLogSchema);
export type AuditLogListResponse = z.infer<typeof auditLogListResponseSchema>;

/** Rótulos pt-BR das ações auditadas, para a tela de auditoria. */
export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  'auth.login.success': 'Login',
  'auth.login.failure': 'Falha de login',
  'auth.logout': 'Logout',
  'auth.session.revoked': 'Sessão encerrada',
  'auth.password.changed': 'Senha alterada',
  'auth.invite.accepted': 'Convite aceito',
  'auth.invite.rejected': 'Convite recusado',
  'user.created': 'Pessoa cadastrada',
  'user.updated': 'Cadastro alterado',
  'user.invited': 'Convite gerado',
  'user.access_message.queued': 'Acesso enfileirado para envio pelo WhatsApp',
  'user.access_message.sent': 'Acesso enviado pelo WhatsApp',
  'user.access_message.failed': 'Falha no envio do acesso pelo WhatsApp',
  'whatsapp.connection.updated': 'Conexão do WhatsApp atualizada',
  'whatsapp.connection.removed': 'Conexão do WhatsApp removida',
  'user.blocked': 'Pessoa bloqueada',
  'user.unblocked': 'Pessoa desbloqueada',
  'user.deactivated': 'Pessoa desativada',
  'user.reactivated': 'Pessoa reativada',
  'user.batch_imported': 'Equipe importada por planilha',
  'profile.updated': 'Perfil alterado',
  'profile.photo_updated': 'Foto alterada',
  'customer.created': 'Cliente cadastrado na hora',
  'customer.updated': 'Participante alterado',
  'customer.document_revealed': 'Documento revelado',
  'customer.phone_changed': 'WhatsApp do participante corrigido',
  'customer.updated_from_form': 'Cadastro atualizado pelo formulário de fechamento',
  'ticket.revoked': 'Ingresso revogado',
  'ticket.restored': 'Ingresso restaurado',
  'ticket.reissued': 'QR Code reemitido',
  'ticket.created_at_door': 'Participante incluído no credenciamento',
  'ticket.transferred': 'Ingresso transferido de titular',
  'ticket.validation.approved': 'Check-in feito',
  'ticket.validation.duplicate': 'Check-in repetido no dia',
  'ticket.validation.rejected': 'Ingresso sem autorização apresentado',
  'ticket.validation.invalid': 'QR inválido apresentado',
  'ticket.validation.lookup': 'QR do crachá localizado',
  'checkin.incident_recorded': 'Ocorrência de credenciamento',
  'checkin.data_corrected': 'Cadastro corrigido na entrada',
  'checkin.label_printed': 'Etiqueta do crachá impressa',
  'checkin.label_batch_generated': 'Lote de etiquetas gerado',
  'import.uploaded': 'Planilha enviada',
  'import.mapped': 'Planilha analisada',
  'import.confirmed': 'Importação confirmada',
  'import.completed': 'Importação concluída',
  'import.failed': 'Importação falhou',
  'import.canceled': 'Importação cancelada',
  'event.updated': 'Evento alterado',
  'event.reset': 'Reset para o evento real',
  'event.reset_baseline_set': 'Ponto de partida do reset marcado',
  'product.created': 'Produto cadastrado',
  'product.updated': 'Produto alterado',
  'product.deleted': 'Produto removido',
  'schedule.created': 'Item do cronograma criado',
  'schedule.updated': 'Item do cronograma alterado',
  'schedule.deleted': 'Item do cronograma removido',
  'order.created': 'Pedido criado',
  'order.items_updated': 'Itens do pedido alterados',
  'order.closed': 'Pedido fechado com tag',
  'order.discarded': 'Pedido descartado',
  'order.form_submitted': 'Formulário de fechamento enviado',
  'order.seller_changed': 'Tag do pedido trocada',
  'order.contract_signed': 'Contrato assinado',
  'order.partner_changed': 'Sócio incluído ou retirado do pedido',
  'order.second_seat_changed': 'Segunda cadeira incluída ou retirada do pedido',
  'order.prices_changed': 'Valores negociados do pedido alterados',
  'order.form_link_renewed': 'Validade do link do formulário renovada',
  'order.contract_data_revealed': 'Documentos do contrato exibidos',
  'order.down_payment_confirmed': 'Entrada confirmada (saldo parcelado)',
  'payment.registered': 'Pagamento registrado',
  'payment.approved': 'Pagamento aprovado',
  'order.sent_to_payment_review': 'Venda devolvida para aprovação do pagamento',
  'order.deleted': 'Pedido removido',
  'payment.rejected': 'Pagamento recusado',
  'payment.duplicate_confirmed': 'Pagamento registrado apesar do alerta de duplicidade',
  'payment.reconciled': 'Pagamento conferido',
  'file.receipt_viewed': 'Comprovante visualizado',
  'discount.requested': 'Desconto pedido',
  'discount.approved': 'Desconto aprovado',
  'discount.rejected': 'Desconto recusado',
  'discount.withdrawn': 'Pedido de desconto retirado',
  'cancellation.requested': 'Cancelamento pedido',
  'cancellation.approved': 'Cancelamento aprovado',
  'cancellation.rejected': 'Cancelamento recusado',
  'cancellation.withdrawn': 'Pedido de cancelamento retirado',
  'cancellation.refund_receipt_attached': 'Comprovante de estorno anexado',
  'goal.milestone_created': 'Marco da meta criado',
  'goal.milestone_updated': 'Marco da meta alterado',
  'goal.milestone_deleted': 'Marco da meta removido',
  'goal.milestone_reached': 'Marco da meta atingido',
  'template.created': 'Modelo de mensagem criado',
  'template.updated': 'Modelo de mensagem alterado',
  'announcement.created': 'Comunicado enviado ou agendado',
  'announcement.canceled': 'Comunicado agendado cancelado',
  'assistant.knowledge_updated': 'Base da Atena alterada',
  'report.exported': 'Relatório exportado',
};
