import { INVALID_REASON_MESSAGES } from '@credenciador/shared';
import type {
  CheckinCorrectionResponse,
  CheckinIncident,
  CheckinSummary,
  Paginated,
  TicketDetail,
  TicketListItem,
  ValidatedTicket,
  ValidateTicketResponse,
  ValidationListItem,
  ValidationMethod,
} from '@credenciador/shared';
import { emitir } from './barramento';
import {
  acharUsuario,
  agora,
  combina,
  documentoMascarado,
  ErroLocal,
  exigirUsuario,
  hoje,
  invalido,
  naoEncontrado,
  novoId,
  paginar,
  type Rota,
} from './base';
import { lerBanco, mutar, type BancoLocal, type IngressoLocal } from './db';
import { paraValidacao, tipoDocumento } from './rotas-pessoas';

/**
 * Credenciamento: leitura de QR, check-in por dia, ocorrências e administração de ingressos.
 *
 * A decisão continua sendo do "servidor" (aqui, deste módulo) e nunca do componente de tela:
 * o motor confere o ingresso, grava a validação e devolve o resultado, como no contrato.
 */

/** Ocorrências ficam só na memória desta sessão: não há tabela própria no banco local. */
const ocorrencias: CheckinIncident[] = [];

function paraIngressoValidado(b: BancoLocal, t: IngressoLocal): ValidatedTicket {
  const c = b.clientes.find((x) => x.id === t.customerId);
  const categoria = b.categorias.find((x) => x.id === t.categoryId);
  return {
    id: t.id,
    customerId: t.customerId,
    holderName: c?.name ?? 'Participante',
    documentMasked: documentoMascarado(c?.document ?? null),
    documentType: tipoDocumento(c?.document ?? null),
    category: categoria?.name ?? null,
    tier: categoria?.tier ?? null,
    origin: t.origin,
    company: c?.company ?? null,
    status: t.status,
    source: t.source,
    eventName: b.evento.name,
  };
}

/** Check-in aprovado do ingresso no dia informado (a unicidade é por ingresso e por dia). */
function checkinDoDia(b: BancoLocal, ticketId: string, dia: string) {
  return b.validacoes.find((v) => v.ticketId === ticketId && v.eventDay === dia && v.outcome === 'APPROVED');
}

function registrarValidacao(
  b: BancoLocal,
  t: IngressoLocal,
  method: ValidationMethod,
  outcome: 'APPROVED' | 'DUPLICATE' | 'REVOKED',
  operatorId: string,
): string {
  const c = b.clientes.find((x) => x.id === t.customerId);
  const registro = {
    id: novoId(),
    ticketId: t.id,
    customerName: c?.name ?? 'Participante',
    outcome,
    method,
    eventDay: hoje(),
    operatorId,
    createdAt: agora(),
  };
  b.validacoes.unshift(registro);
  return registro.id;
}

function paraItemIngresso(b: BancoLocal, t: IngressoLocal): TicketListItem {
  const c = b.clientes.find((x) => x.id === t.customerId);
  const categoria = b.categorias.find((x) => x.id === t.categoryId);
  const aprovadas = b.validacoes.filter((v) => v.ticketId === t.id && v.outcome === 'APPROVED');
  const primeira = aprovadas[aprovadas.length - 1];
  return {
    id: t.id,
    status: t.status,
    source: t.source,
    category: categoria?.name ?? null,
    origin: t.origin,
    customer: {
      id: c?.id ?? novoId(),
      name: c?.name ?? 'Participante',
      documentMasked: documentoMascarado(c?.document ?? null),
      documentType: tipoDocumento(c?.document ?? null),
    },
    externalOrderId: null,
    externalTicketId: t.code,
    digitalIssuedAt: null,
    validatedAt: primeira?.createdAt ?? null,
    checkinDays: [...new Set(aprovadas.map((v) => v.eventDay))],
    validatedByName: primeira ? (acharUsuario(b, primeira.operatorId)?.displayName ?? null) : null,
    createdAt: t.createdAt,
  };
}

function fichaIngresso(b: BancoLocal, id: string): TicketDetail {
  const t = b.ingressos.find((x) => x.id === id);
  if (!t) throw naoEncontrado('Ingresso');
  return {
    ...paraItemIngresso(b, t),
    event: { id: b.evento.id, name: b.evento.name },
    importId: null,
    tokenVersion: 1,
    revokedAt: t.status === 'REVOKED' ? t.createdAt : null,
    revokedReason: null,
    updatedAt: t.createdAt,
    validations: b.validacoes
      .filter((v) => v.ticketId === t.id)
      .map((v) => paraValidacao(b, v.id))
      .filter((v): v is ValidationListItem => v !== null),
  };
}

export const rotasPorta: Rota[] = [
  [
    'POST',
    '/tickets/validate',
    (ctx): ValidateTicketResponse => {
      const eu = exigirUsuario();
      const corpo = (ctx.body ?? {}) as {
        method?: 'QR' | 'CODE' | 'MANUAL';
        payload?: string;
        code?: string;
        ticketId?: string;
        confirm?: boolean;
        requestId?: string;
      };
      return mutar((b) => {
        const dia = hoje();

        // Localiza o ingresso pelo caminho usado na leitura.
        let t: IngressoLocal | undefined;
        let metodo: ValidationMethod;
        let externo = false;

        if (corpo.method === 'MANUAL') {
          t = b.ingressos.find((x) => x.id === corpo.ticketId);
          metodo = 'MANUAL_SEARCH';
        } else if (corpo.method === 'CODE') {
          const codigo = (corpo.code ?? '').replace(/[\s-]/g, '').toUpperCase();
          t = b.ingressos.find((x) => x.code.toUpperCase() === codigo);
          metodo = 'SHORT_CODE';
        } else {
          const bruto = (corpo.payload ?? '').trim();
          if (bruto.startsWith('CRD1:')) {
            const alvo = bruto.slice(5);
            t = b.ingressos.find((x) => x.id === alvo || x.code === alvo);
            metodo = 'QR_NATIVE';
            if (!t) {
              return {
                outcome: 'INVALID',
                reason: 'NOT_FOUND',
                message: INVALID_REASON_MESSAGES.NOT_FOUND,
                ticket: null,
              };
            }
          } else {
            t = b.ingressos.find((x) => x.code === bruto);
            metodo = 'QR_EXTERNAL';
            externo = true;
            if (!t) {
              return {
                outcome: 'INVALID',
                reason: 'UNRECOGNIZED',
                message: INVALID_REASON_MESSAGES.UNRECOGNIZED,
                ticket: null,
              };
            }
          }
        }

        if (!t) {
          return {
            outcome: 'INVALID',
            reason: 'NOT_FOUND',
            message: INVALID_REASON_MESSAGES.NOT_FOUND,
            ticket: null,
          };
        }

        if (t.status === 'REVOKED') {
          registrarValidacao(b, t, metodo, 'REVOKED', eu.id);
          return {
            outcome: 'INVALID',
            reason: 'NOT_AUTHORIZED',
            message: INVALID_REASON_MESSAGES.NOT_AUTHORIZED,
            ticket: paraIngressoValidado(b, t),
          };
        }

        // QR externo pede confirmação do documento antes de gravar (regra do doc 06).
        if (externo && b.evento.externalQrRequiresConfirmation && corpo.confirm !== true) {
          return { outcome: 'NEEDS_CONFIRMATION', ticket: paraIngressoValidado(b, t), source: 'EXTERNAL_QR' };
        }

        const jaHoje = checkinDoDia(b, t.id, dia);
        if (jaHoje) {
          registrarValidacao(b, t, metodo, 'DUPLICATE', eu.id);
          const quem = acharUsuario(b, jaHoje.operatorId);
          return {
            outcome: 'ALREADY_USED',
            ticket: paraIngressoValidado(b, t),
            eventDay: dia,
            firstValidatedAt: jaHoje.createdAt,
            firstValidatedByName: quem?.displayName ?? 'Equipe',
            firstValidationMethod: jaHoje.method,
            validatedByYou: jaHoje.operatorId === eu.id,
            secondsSinceFirstValidation: Math.max(
              0,
              Math.round((Date.now() - new Date(jaHoje.createdAt).getTime()) / 1000),
            ),
          };
        }

        registrarValidacao(b, t, metodo, 'APPROVED', eu.id);
        t.status = 'VALIDATED';
        const cliente = b.clientes.find((x) => x.id === t.customerId);
        const categoria = b.categorias.find((x) => x.id === t.categoryId);
        emitir('checkin:novo', {
          eventDay: dia,
          ticketId: t.id,
          customerId: t.customerId,
          name: cliente?.name ?? 'Participante',
          category: categoria?.name ?? null,
          tier: categoria?.tier ?? null,
          at: agora(),
          presentToday: b.validacoes.filter((v) => v.eventDay === dia && v.outcome === 'APPROVED').length,
        });
        return {
          outcome: 'VALID',
          ticket: paraIngressoValidado(b, t),
          eventDay: dia,
          validatedAt: agora(),
          validatedByName: eu.displayName,
          method: metodo,
          replayed: false,
        };
      });
    },
  ],

  [
    'GET',
    '/checkin/summary',
    (): CheckinSummary => {
      const b = lerBanco();
      const eu = exigirUsuario();
      const dia = hoje();
      const aprovadasHoje = b.validacoes.filter((v) => v.eventDay === dia && v.outcome === 'APPROVED');
      return {
        event: {
          id: b.evento.id,
          name: b.evento.name,
          venue: b.evento.venue,
          startsAt: b.evento.startsAt,
          endsAt: b.evento.endsAt,
          timezone: b.evento.timezone,
          days: b.evento.days,
        },
        eventDay: dia,
        presentToday: aprovadasHoje.length,
        expected: b.evento.expectedAttendance ?? b.ingressos.length,
        myCheckinsToday: aprovadasHoje.filter((v) => v.operatorId === eu.id).length,
        recent: b.validacoes
          .slice(0, 12)
          .map((v) => paraValidacao(b, v.id))
          .filter((v): v is ValidationListItem => v !== null),
        generatedAt: agora(),
      };
    },
  ],

  [
    'POST',
    '/checkin/incidents',
    (ctx): CheckinIncident => {
      const eu = exigirUsuario();
      const corpo = (ctx.body ?? {}) as { personName?: string; note?: string; entryPoint?: string };
      if (!corpo.personName) throw invalido('Informe o nome da pessoa', 'personName');
      const registro: CheckinIncident = {
        id: novoId(),
        kind: 'NOT_IN_BASE',
        eventDay: hoje(),
        ticketId: null,
        customer: null,
        personName: corpo.personName,
        note: corpo.note ?? null,
        entryPoint: corpo.entryPoint ?? null,
        reportedBy: { id: eu.id, displayName: eu.displayName },
        createdAt: agora(),
      };
      ocorrencias.unshift(registro);
      return registro;
    },
  ],

  [
    'GET',
    '/checkin/incidents',
    (ctx): Paginated<CheckinIncident> => {
      exigirUsuario();
      return paginar(ocorrencias, ctx.query);
    },
  ],

  [
    'POST',
    '/checkin/corrections',
    (ctx): CheckinCorrectionResponse => {
      const eu = exigirUsuario();
      const corpo = (ctx.body ?? {}) as {
        ticketId?: string;
        name?: string;
        email?: string | null;
        phone?: string;
        company?: string | null;
        jobTitle?: string | null;
        categoryId?: string | null;
        note?: string;
      };
      if (!corpo.ticketId) throw invalido('Ingresso não informado', 'ticketId');
      return mutar((b) => {
        const t = b.ingressos.find((x) => x.id === corpo.ticketId);
        if (!t) throw naoEncontrado('Ingresso');
        const c = b.clientes.find((x) => x.id === t.customerId);
        if (!c) throw naoEncontrado('Participante');
        if (corpo.name) c.name = corpo.name;
        if ('email' in corpo) c.email = corpo.email ?? null;
        if (corpo.phone) c.phone = corpo.phone;
        if ('company' in corpo) c.company = corpo.company ?? null;
        if ('jobTitle' in corpo) c.role = corpo.jobTitle ?? null;
        if (corpo.categoryId) t.categoryId = corpo.categoryId;
        c.needsReview = false;
        const registro: CheckinIncident = {
          id: novoId(),
          kind: 'DATA_CORRECTED',
          eventDay: hoje(),
          ticketId: t.id,
          customer: { id: c.id, name: c.name },
          personName: c.name,
          note: corpo.note ?? null,
          entryPoint: null,
          reportedBy: { id: eu.id, displayName: eu.displayName },
          createdAt: agora(),
        };
        ocorrencias.unshift(registro);
        return { customerId: c.id, name: c.name, company: c.company, jobTitle: c.role, incidentId: registro.id };
      });
    },
  ],

  // ── Validações (painel) ───────────────────────────────────────────────────
  [
    'GET',
    '/validations',
    (ctx): Paginated<ValidationListItem> => {
      const b = lerBanco();
      exigirUsuario();
      const itens = b.validacoes
        .filter((v) => !ctx.query['outcome'] || v.outcome === ctx.query['outcome'])
        .filter((v) => !ctx.query['method'] || v.method === ctx.query['method'])
        .filter((v) => !ctx.query['validatedById'] || v.operatorId === ctx.query['validatedById'])
        .filter((v) => !ctx.query['eventDay'] || v.eventDay === ctx.query['eventDay'])
        .filter((v) => combina(v.customerName, ctx.query['search']))
        .map((v) => paraValidacao(b, v.id))
        .filter((v): v is ValidationListItem => v !== null);
      return paginar(itens, ctx.query);
    },
  ],

  // ── Ingressos (painel) ────────────────────────────────────────────────────
  [
    'GET',
    '/tickets',
    (ctx): Paginated<TicketListItem> => {
      const b = lerBanco();
      exigirUsuario();
      const termo = ctx.query['search'];
      const itens = b.ingressos
        .filter((t) => !ctx.query['status'] || t.status === ctx.query['status'])
        .filter((t) => !ctx.query['source'] || t.source === ctx.query['source'])
        .filter((t) => !ctx.query['categoryId'] || t.categoryId === ctx.query['categoryId'])
        .map((t) => paraItemIngresso(b, t))
        .filter(
          (t) =>
            combina(t.customer.name, termo) ||
            combina(t.externalTicketId, termo) ||
            combina(t.customer.documentMasked, termo),
        )
        .sort((a, c) => c.createdAt.localeCompare(a.createdAt));
      return paginar(itens, ctx.query);
    },
  ],
  ['GET', '/tickets/:id', (ctx) => fichaIngresso(lerBanco(), ctx.params['id']!)],
  [
    'POST',
    '/tickets/:id/revoke',
    (ctx): TicketDetail => {
      exigirUsuario();
      const { reason } = (ctx.body ?? {}) as { reason?: string };
      if (!reason || reason.trim().length < 3) throw invalido('Informe o motivo', 'reason');
      return mutar((b) => {
        const t = b.ingressos.find((x) => x.id === ctx.params['id']);
        if (!t) throw naoEncontrado('Ingresso');
        if (t.status !== 'PENDING')
          throw new ErroLocal(409, 'TICKET_INVALID_STATE', 'Só ingresso sem check-in pode perder a autorização.');
        t.status = 'REVOKED';
        return fichaIngresso(b, t.id);
      });
    },
  ],
  [
    'POST',
    '/tickets/:id/restore',
    (ctx): TicketDetail => {
      exigirUsuario();
      return mutar((b) => {
        const t = b.ingressos.find((x) => x.id === ctx.params['id']);
        if (!t) throw naoEncontrado('Ingresso');
        if (t.status !== 'REVOKED') throw new ErroLocal(409, 'TICKET_INVALID_STATE', 'Este ingresso não está revogado.');
        t.status = 'PENDING';
        return fichaIngresso(b, t.id);
      });
    },
  ],
  [
    'POST',
    '/tickets/:id/reissue',
    (ctx): TicketDetail => {
      exigirUsuario();
      return mutar((b) => {
        const t = b.ingressos.find((x) => x.id === ctx.params['id']);
        if (!t) throw naoEncontrado('Ingresso');
        t.code = `HP${String(Date.now()).slice(-6)}`;
        return fichaIngresso(b, t.id);
      });
    },
  ],
];

export { fichaIngresso, paraIngressoValidado, paraItemIngresso };
