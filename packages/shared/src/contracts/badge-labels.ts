import { z } from 'zod';
import {
  badgeLabelPrintKindSchema,
  documentTypeSchema,
  printJobKindSchema,
  printJobStatusSchema,
  ticketTierSchema,
} from '../enums.js';
import { idSchema, isoDateTimeSchema } from '../fields.js';
import { doorTicketSchema } from './customers.js';

/**
 * ETIQUETA DO CRACHÁ (adição /sistemas/adicao, 11_Etiqueta_do_Cracha.md; tela "04b · Etiqueta do crachá").
 * Brother QL-810W / QL-820NWB (antes QL-800), fita DK-11201 de 29 x 90 mm impressa deitada (90 x 29 mm): nome completo em MAIÚSCULAS à esquerda (Sora Bold, 13 pt
 * diminuindo até 6,5 pt para caber em até 3 linhas), tipo do ingresso opcional abaixo e QR de 23 mm à direita.
 * A impressão é do navegador do computador do portão (Chrome com --kiosk-printing, QL-800 como padrão):
 * window.print() com @page { size: 90mm 29mm; margin: 0 }. Celular não imprime na QL-800.
 *
 *   GET  /badge-labels/tickets/:ticketId   CHECKIN (CREDENTIALER|ADMIN) → BadgeLabel
 *                                          (dados para imprimir; não registra nada; ingresso de outro evento → 404)
 *   POST /badge-labels/prints              CHECKIN RecordBadgeLabelPrintsRequest → 201 RecordBadgeLabelPrintsResponse
 *                                          registra a impressão (check-in, reimpressão ou lote); kind BATCH só ADMIN.
 *                                          Auditoria checkin.label_printed (uma linha por chamada: kind, quantidade,
 *                                          ticketIds; NUNCA o conteúdo do QR). Idempotente por (quem, clientRequestId).
 *   POST /badge-labels/batch               ADMIN BatchBadgeLabelsRequest → BatchBadgeLabelsResponse
 *                                          (lote para adiantar crachás, ex.: membros; até BADGE_LABEL_BATCH_MAX; não registra
 *                                          impressão, mas audita checkin.label_batch_generated: filtro e quantidade, sem QR)
 *
 * O QR contém SÓ a credencial nativa do ingresso ("CRD1:<token>", TicketTokenService.present), nunca CPF, telefone ou
 * e-mail. A mesma credencial já é aceita por POST /tickets/validate (porta, inclusive no dia 2) e por
 * POST /participants/lookup-qr ("Ler crachá" do vendedor abre a ficha; só equipe logada). Ingresso sem credencial
 * emitida: a API emite (TicketTokenService.issue) antes de responder; ingresso REVOKED → 409 TICKET_INVALID_STATE.
 * Registro: tabela append-only badge_label_prints (ticket_validations é append-only e não ganha coluna).
 *
 * TELA DO INGRESSO DO CREDENCIADOR (ajuste do teste com o PO, 18/11): ler o QR leva à tela do ingresso, com impressão.
 *
 *   GET  /badge-labels/tickets/:ticketId/view   CHECKIN → DoorTicketView
 *        titular (documento mascarado, sem e-mail/telefone), ingresso como na busca da porta e etiqueta (null quando o
 *        ingresso está REVOKED). Mesma emissão de credencial do GET da etiqueta. Ingresso de outro evento → 404.
 *
 * IMPRESSÃO REMOTA (ajuste do teste com o PO, 18/11): o credenciador lê o QR no celular e a etiqueta sai na QL-800
 * de um computador Windows do portão. "Computador de impressão" = aparelho com "Imprimir etiquetas neste computador"
 * ligado (Chrome com --kiosk-printing e a QL-800 como padrão). Ele se anuncia (heartbeat), recebe os trabalhos pelo
 * SSE (etiqueta:fila) e pela resposta do heartbeat, pega (claim atômico), imprime com window.print() e informa.
 *
 *   PUT    /badge-labels/stations/:stationId    CHECKIN PrintStationHeartbeatRequest → PrintStationHeartbeatResponse
 *          anuncia/renova o computador a cada PRINT_STATION_HEARTBEAT_SECONDS. O id é gerado no aparelho (uuid no
 *          localStorage); o nome é o ponto de entrada do aparelho. Grava quem está logado como dono atual (outro
 *          usuário no mesmo computador assume). A resposta traz os trabalhos PENDING que ele pode pegar (dele ou de
 *          "qualquer computador"), para não depender só do SSE.
 *   DELETE /badge-labels/stations/:stationId    CHECKIN → 204  desligou a impressão no aparelho: fica offline na hora
 *          (a linha fica; só o dono atual; outro → 404).
 *   GET    /badge-labels/stations               CHECKIN → PrintStationListResponse (só os online, por nome)
 *   POST   /badge-labels/print-jobs             CHECKIN CreatePrintJobRequest → 201 PrintJob
 *          manda imprimir no computador escolhido (stationId) ou no primeiro que pegar (null). Escolhido offline, ou
 *          nenhum online → 409 PRINT_STATION_OFFLINE. Ingresso REVOKED → 409 TICKET_INVALID_STATE; de outro evento →
 *          404. Idempotente por (quem pediu, clientRequestId): reenvio devolve o mesmo trabalho (201). Emite etiqueta:fila.
 *   GET    /badge-labels/print-jobs/:jobId      CHECKIN → PrintJob (quem pediu ou ADMIN; outro → 404)
 *   POST   /badge-labels/print-jobs/:jobId/claim   CHECKIN ClaimPrintJobRequest → 200 ClaimPrintJobResponse
 *          o computador (do usuário logado; senão 404) pega o trabalho: UPDATE atômico PENDING → PRINTING, só se for
 *          dele ou de "qualquer computador" e não expirou. Já pego, finalizado, expirado ou de outro computador → 409
 *          PRINT_JOB_UNAVAILABLE. Devolve a etiqueta (com o QR) para imprimir. Emite etiqueta:status.
 *   POST   /badge-labels/print-jobs/:jobId/result  CHECKIN ReportPrintJobResultRequest → 200 PrintJob
 *          só o computador que pegou (e o dono atual dele). PRINTING → PRINTED registra badge_label_prints (kind do
 *          trabalho, printedBy = quem pediu, clientRequestId do trabalho, validationId) e audita checkin.label_printed
 *          (ator: quem pediu; metadados: kind, ticketIds, jobId, nome do computador; nunca o QR). PRINTING → FAILED
 *          guarda o motivo. Reenvio do mesmo resultado → 200 com o trabalho; resultado diferente → 409. Emite etiqueta:status.
 *
 * VÁRIAS IMPRESSORAS POR COMPUTADOR (QL-820NWB / QL-810W; 19/11): o atalho do Windows abre um Chrome separado
 * por impressora (cada perfil fixado na sua), e cada um é um "computador de impressão" com o mesmo nome (o
 * computador, ex.: "Portão A") e o campo printer (a impressora, ex.: "QL-820NWB 1"). Estações com o mesmo nome
 * (sem diferenciar maiúsculas) formam um grupo: trabalho mandado para qualquer uma delas pode ser pego por qualquer
 * outra do grupo (a que estiver livre pega primeiro; o agente só pega um trabalho por vez). O pedido só dá
 * PRINT_STATION_OFFLINE se nenhuma do grupo estiver online. O trabalho informa printerName (a impressora que pegou)
 * e o SSE etiqueta:fila leva stationName (o grupo) para cada estação filtrar.
 *
 * Expiração preguiçosa: ao ler, listar, pegar ou anunciar, PENDING com mais de PRINT_JOB_PENDING_TTL_SECONDS vira
 * EXPIRED (computador que volta depois não imprime fila velha). PRINTING sem resultado fica PRINTING (a PWA mostra
 * "sem confirmação" depois do mesmo prazo). Nada de QR em log; o SSE leva só ids.
 */

export const BADGE_LABEL_BATCH_MAX = 500;

export const badgeLabelSchema = z.object({
  ticketId: z.uuid(),
  customerId: z.uuid(),
  /** Nome completo do titular, como cadastrado (a etiqueta põe em maiúsculas). */
  name: z.string(),
  /** VIP | GOLD | SILVER, quando o ingresso tem tier; a linha pequena abaixo do nome. */
  tier: ticketTierSchema.nullable(),
  /** Nome da categoria (fallback quando não há tier). */
  category: z.string().nullable(),
  area: z.string().nullish(),
  /** Conteúdo do QR: "CRD1:<token>". Não registrar em log. */
  qrPayload: z.string(),
  /** Quantas impressões já foram registradas para este ingresso (0 = nunca). */
  printCount: z.number().int().nonnegative(),
  lastPrintedAt: isoDateTimeSchema.nullable(),
});
export type BadgeLabel = z.infer<typeof badgeLabelSchema>;

export const recordBadgeLabelPrintsRequestSchema = z.object({
  kind: badgeLabelPrintKindSchema,
  ticketIds: z.array(idSchema).min(1).max(BADGE_LABEL_BATCH_MAX),
  /**
   * Check-in que disparou a impressão. Opcional: sem ele, em kind CHECKIN a API liga cada ingresso ao check-in
   * APROVADO de hoje (se houver). Informado, precisa ser do mesmo ingresso (senão 422 VALIDATION_ERROR).
   */
  validationId: idSchema.optional(),
  /** Idempotência: reenvio com o mesmo id devolve o resultado anterior sem gravar de novo. */
  clientRequestId: z.uuid({ error: 'Identificador da requisição inválido' }),
});
export type RecordBadgeLabelPrintsRequest = z.infer<typeof recordBadgeLabelPrintsRequestSchema>;

export const badgeLabelPrintStatusSchema = z.object({
  ticketId: z.uuid(),
  printCount: z.number().int().positive(),
  lastPrintedAt: isoDateTimeSchema,
});
export type BadgeLabelPrintStatus = z.infer<typeof badgeLabelPrintStatusSchema>;

export const recordBadgeLabelPrintsResponseSchema = z.object({
  recorded: z.number().int().nonnegative(),
  replayed: z.boolean(),
  items: z.array(badgeLabelPrintStatusSchema),
});
export type RecordBadgeLabelPrintsResponse = z.infer<typeof recordBadgeLabelPrintsResponseSchema>;

export const batchBadgeLabelsRequestSchema = z
  .object({
    /** Ingressos escolhidos um a um (ex.: seleção na lista). */
    ticketIds: z.array(idSchema).min(1).max(BADGE_LABEL_BATCH_MAX).optional(),
    /** Ou todos os ingressos não revogados (PENDING/VALIDATED) de uma categoria do evento atual. */
    categoryId: idSchema.optional(),
    /** Pular quem já tem etiqueta impressa. */
    onlyNotPrinted: z.boolean().default(false),
  })
  .refine((data) => (data.ticketIds === undefined) !== (data.categoryId === undefined), {
    path: ['ticketIds'],
    error: 'Escolha os ingressos ou uma categoria',
  });
export type BatchBadgeLabelsRequest = z.input<typeof batchBadgeLabelsRequestSchema>;

export const batchBadgeLabelsResponseSchema = z.object({
  items: z.array(badgeLabelSchema),
  /** Total encontrado antes do limite (se > items.length, o lote foi cortado em BADGE_LABEL_BATCH_MAX). */
  total: z.number().int().nonnegative(),
});
export type BatchBadgeLabelsResponse = z.infer<typeof batchBadgeLabelsResponseSchema>;

// ── Tela do ingresso do credenciador ────────────────────────────────────────
export const doorTicketViewSchema = z.object({
  customer: z.object({
    id: z.uuid(),
    name: z.string(),
    documentMasked: z.string(),
    documentType: documentTypeSchema,
    company: z.string().nullable(),
  }),
  ticket: doorTicketSchema,
  /** Dados da etiqueta (com o QR de credenciamento); null quando o ingresso está REVOKED. */
  label: badgeLabelSchema.nullable(),
});
export type DoorTicketView = z.infer<typeof doorTicketViewSchema>;

// ── Impressão remota ────────────────────────────────────────────────────────
/** O computador de impressão se anuncia a cada tanto. */
export const PRINT_STATION_HEARTBEAT_SECONDS = 20;
/**
 * Visto há no máximo isto = online. Folga sobre o heartbeat: com a janela do Chrome minimizada ou coberta, o
 * navegador limita os timers a 1 por minuto (e o computador não pode "piscar" offline para os celulares).
 */
export const PRINT_STATION_ONLINE_SECONDS = 90;
/** Trabalho na fila que ninguém pegou neste prazo vira EXPIRED. */
export const PRINT_JOB_PENDING_TTL_SECONDS = 120;
export const PRINTER_NAME_MAX = 60;

export const printStationSchema = z.object({
  id: z.uuid(),
  /** Ponto de entrada do computador (ex.: "Portão A"). */
  name: z.string(),
  /** Impressora deste Chrome quando o computador tem várias (ex.: "QL-820NWB 1"); null = uma só. */
  printer: z.string().nullable(),
  printers: z.array(z.string()).default([]),
  /** Quem está logado no computador agora. */
  userName: z.string(),
  lastSeenAt: isoDateTimeSchema,
  online: z.boolean(),
});
export type PrintStation = z.infer<typeof printStationSchema>;

export const printStationIdParamSchema = z.object({ stationId: idSchema });
export type PrintStationIdParam = z.infer<typeof printStationIdParamSchema>;

export const printStationHeartbeatRequestSchema = z.object({
  name: z.string().trim().min(1, 'Informe o nome do computador').max(60, 'Nome muito longo'),
  /** Impressora deste Chrome (vem do atalho do Windows); ausente/null = o computador tem uma só. */
  printer: z.string().trim().max(60, 'Nome da impressora muito longo').nullish(),
  printers: z.array(z.string().trim().min(1).max(60, 'Nome da impressora muito longo')).max(10).optional(),
});
export type PrintStationHeartbeatRequest = z.infer<typeof printStationHeartbeatRequestSchema>;

export const printStationHeartbeatResponseSchema = z.object({
  station: printStationSchema,
  /** Trabalhos PENDING que este computador pode pegar agora (mais antigos primeiro). */
  pendingJobIds: z.array(z.uuid()),
});
export type PrintStationHeartbeatResponse = z.infer<typeof printStationHeartbeatResponseSchema>;

export const printStationListResponseSchema = z.object({ items: z.array(printStationSchema) });
export type PrintStationListResponse = z.infer<typeof printStationListResponseSchema>;

export const printJobSchema = z.object({
  id: z.uuid(),
  ticketId: z.uuid(),
  /** Nome do titular (para quem pediu acompanhar). */
  name: z.string(),
  kind: printJobKindSchema,
  status: printJobStatusSchema,
  /** Computador escolhido; null = o primeiro que pegar. */
  stationId: z.uuid().nullable(),
  /** Computador que pegou; enquanto ninguém pegou, o escolhido; null = "qualquer computador" ainda na fila. */
  stationName: z.string().nullable(),
  /** Impressora do computador que pegou (quando ele tem várias); null enquanto ninguém pegou ou se tem uma só. */
  printerName: z.string().nullable(),
  requestedPrinter: z.string().nullish(),
  requestedByName: z.string(),
  /** Motivo da falha informado pelo computador (FAILED). */
  error: z.string().nullable(),
  createdAt: isoDateTimeSchema,
  claimedAt: isoDateTimeSchema.nullable(),
  finishedAt: isoDateTimeSchema.nullable(),
});
export type PrintJob = z.infer<typeof printJobSchema>;

export const printJobIdParamSchema = z.object({ jobId: idSchema });
export type PrintJobIdParam = z.infer<typeof printJobIdParamSchema>;

export const createPrintJobRequestSchema = z.object({
  ticketId: idSchema,
  /** Computador escolhido; null = o primeiro computador online que pegar. */
  stationId: idSchema.nullable(),
  kind: printJobKindSchema,
  /** Check-in que motivou (kind CHECKIN); precisa ser do mesmo ingresso (senão 422 VALIDATION_ERROR). */
  validationId: idSchema.optional(),
  printerName: z.string().trim().min(1).max(60, 'Nome da impressora muito longo').nullish(),
  clientRequestId: z.uuid({ error: 'Identificador da requisição inválido' }),
});
export type CreatePrintJobRequest = z.infer<typeof createPrintJobRequestSchema>;

export const claimPrintJobRequestSchema = z.object({ stationId: idSchema });
export type ClaimPrintJobRequest = z.infer<typeof claimPrintJobRequestSchema>;

export const claimPrintJobResponseSchema = z.object({
  job: printJobSchema,
  /** Etiqueta para imprimir. Não registrar em log (tem o QR). */
  label: badgeLabelSchema,
});
export type ClaimPrintJobResponse = z.infer<typeof claimPrintJobResponseSchema>;

export const reportPrintJobResultRequestSchema = z
  .object({
    stationId: idSchema,
    ok: z.boolean(),
    /** Motivo curto quando ok = false (ex.: "A impressão não foi enviada"). */
    error: z.string().trim().max(200).optional(),
    printerName: z.string().trim().min(1).max(PRINTER_NAME_MAX).optional(),
  })
  .refine((data) => data.ok || (data.error !== undefined && data.error !== ''), {
    path: ['error'],
    error: 'Informe o motivo da falha',
  });
export type ReportPrintJobResultRequest = z.infer<typeof reportPrintJobResultRequestSchema>;
