import {
  announcementListResponseSchema,
  approvalListResponseSchema,
  assistantKnowledgeSchema,
  assistantStateSchema,
  auditLogListResponseSchema,
  checkinSummarySchema,
  contractListResponseSchema,
  customerListResponseSchema,
  customerSearchResponseSchema,
  doorCustomerListResponseSchema,
  eventListResponseSchema,
  eventSchema,
  goalStatusSchema,
  leaderListResponseSchema,
  messageTemplateListResponseSchema,
  mySalesSchema,
  noticeListResponseSchema,
  orderDetailSchema,
  orderListResponseSchema,
  panelOverviewSchema,
  participantDetailSchema,
  participantListResponseSchema,
  paymentListResponseSchema,
  productListResponseSchema,
  profileSchema,
  publicConfigSchema,
  rankingSchema,
  salesReportSchema,
  scheduleResponseSchema,
  sessionResponseSchema,
  ticketCategoryListResponseSchema,
  ticketDetailSchema,
  ticketListResponseSchema,
  unreadCountSchema,
  userListResponseSchema,
  validationListResponseSchema,
  whatsappComposeSchema,
  whatsappConnectionSchema,
} from '@credenciador/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ZodType } from 'zod';
import { atenderLocal, ErroLocal, lerBanco, reiniciarBanco, rotasAtendidas } from './index';
import { SENHA_VITRINE } from './semente';

/**
 * O backend local tem que responder exatamente as formas do contrato: é o mesmo schema Zod que
 * as telas usam para validar. Sem esta checagem, um campo fora do lugar só apareceria em tela.
 */

/** Entra como alguém da equipe (padrão: a admin da semente). */
function entrar(identifier = 'helena@horsepass.app'): void {
  atenderLocal({ path: '/auth/login', method: 'POST', body: { identifier, password: SENHA_VITRINE } });
}

function obter(path: string, query: Record<string, string> = {}): unknown {
  return atenderLocal({ path, method: 'GET', query }).data;
}

beforeAll(() => {
  reiniciarBanco();
  entrar();
});

describe('backend local: formas do contrato', () => {
  const banco = () => lerBanco();

  const casos: [string, () => string, ZodType][] = [
    ['configuração pública', () => '/public/config', publicConfigSchema],
    ['sessão', () => '/auth/session', sessionResponseSchema],
    ['perfil', () => '/profile', profileSchema],
    ['evento atual', () => '/events/current', eventSchema],
    ['lista de eventos', () => '/events', eventListResponseSchema],
    ['categorias', () => `/events/${banco().evento.id}/categories`, ticketCategoryListResponseSchema],
    ['cardápio', () => '/products', productListResponseSchema],
    ['cronograma', () => '/schedule', scheduleResponseSchema],
    ['meta', () => '/goal', goalStatusSchema],
    ['ranking', () => '/ranking', rankingSchema],
    ['minhas vendas', () => '/sales/mine', mySalesSchema],
    ['avisos', () => '/notices', noticeListResponseSchema],
    ['não lidos', () => '/notices/unread-count', unreadCountSchema],
    ['comunicados', () => '/announcements', announcementListResponseSchema],
    ['participantes', () => '/participants', participantListResponseSchema],
    ['ficha do participante', () => `/participants/${banco().clientes[0]!.id}`, participantDetailSchema],
    ['clientes', () => '/customers', customerListResponseSchema],
    ['lista da porta', () => '/customers/door-list', doorCustomerListResponseSchema],
    ['equipe', () => '/users', userListResponseSchema],
    ['líderes', () => '/users/leaders', leaderListResponseSchema],
    ['pedidos', () => '/orders', orderListResponseSchema],
    ['ficha do pedido', () => `/orders/${banco().pedidos[0]!.id}`, orderDetailSchema],
    ['pagamentos', () => '/payments', paymentListResponseSchema],
    ['aprovações', () => '/approvals', approvalListResponseSchema],
    ['resumo do credenciamento', () => '/checkin/summary', checkinSummarySchema],
    ['validações', () => '/validations', validationListResponseSchema],
    ['ingressos', () => '/tickets', ticketListResponseSchema],
    ['ficha do ingresso', () => `/tickets/${banco().ingressos[0]!.id}`, ticketDetailSchema],
    ['painel', () => '/reports/overview', panelOverviewSchema],
    ['relatório de vendas', () => '/reports/sales', salesReportSchema],
    ['auditoria', () => '/audit-logs', auditLogListResponseSchema],
    ['contratos', () => '/contracts', contractListResponseSchema],
    ['modelos de mensagem', () => '/message-templates', messageTemplateListResponseSchema],
    ['conexão do WhatsApp', () => '/whatsapp/connection', whatsappConnectionSchema],
    ['b.ia', () => '/atena', assistantStateSchema],
    ['base da b.ia', () => '/atena/knowledge', assistantKnowledgeSchema],
  ];

  it.each(casos)('%s responde a forma do contrato', (_nome, caminho, schema) => {
    const resultado = schema.safeParse(obter(caminho()));
    expect(resultado.success ? null : JSON.stringify(resultado.error.issues.slice(0, 4))).toBeNull();
  });

  it('busca de clientes responde a forma do contrato', () => {
    const resultado = customerSearchResponseSchema.safeParse(obter('/customers/search', { q: 'an' }));
    expect(resultado.success ? null : JSON.stringify(resultado.error.issues.slice(0, 4))).toBeNull();
  });

  it('composição de WhatsApp responde a forma do contrato', () => {
    const alvo = lerBanco().clientes[0]!.id;
    const resultado = whatsappComposeSchema.safeParse(obter(`/participants/${alvo}/whatsapp`));
    expect(resultado.success ? null : JSON.stringify(resultado.error.issues.slice(0, 4))).toBeNull();
  });
});

describe('backend local: comportamento', () => {
  it('nega leitura autenticada sem sessão e volta a atender depois do login', () => {
    reiniciarBanco();
    expect(() => obter('/goal')).toThrowError(ErroLocal);
    entrar();
    expect(() => obter('/goal')).not.toThrow();
  });

  it('caminho desconhecido responde 404 com mensagem em pt-BR', () => {
    try {
      obter('/rota/que/nao/existe');
      throw new Error('deveria ter lançado');
    } catch (erro) {
      expect(erro).toBeInstanceOf(ErroLocal);
      expect((erro as ErroLocal).status).toBe(404);
      expect((erro as ErroLocal).message).toContain('vitrine local');
    }
  });

  it('o check-in grava a validação e o segundo do mesmo dia vira repetido', () => {
    reiniciarBanco();
    entrar();
    const pendente = lerBanco().ingressos.find((t) => t.status === 'PENDING')!;
    const primeira = atenderLocal({
      path: '/tickets/validate',
      method: 'POST',
      body: { method: 'MANUAL', ticketId: pendente.id, requestId: crypto.randomUUID() },
    }).data as { outcome: string };
    expect(primeira.outcome).toBe('VALID');

    const segunda = atenderLocal({
      path: '/tickets/validate',
      method: 'POST',
      body: { method: 'MANUAL', ticketId: pendente.id, requestId: crypto.randomUUID() },
    }).data as { outcome: string };
    expect(segunda.outcome).toBe('ALREADY_USED');
    expect(lerBanco().ingressos.find((t) => t.id === pendente.id)!.status).toBe('VALIDATED');
  });

  it('o desconto aprovado abate o total do pedido (quem pede não aprova)', () => {
    reiniciarBanco();
    const aberto = lerBanco().pedidos.find((p) => p.status === 'OPEN')!;
    const antes = aberto.totalCents;

    // Quem pede é o vendedor dono do pedido...
    const vendedor = lerBanco().usuarios.find((u) => u.id === aberto.sellerId)!;
    entrar(vendedor.email!);
    const pedido = atenderLocal({
      path: `/orders/${aberto.id}/discount-requests`,
      method: 'POST',
      body: { percentBps: 1000, reason: 'Cliente antigo' },
    }).data as { id: string };

    // ...e quem decide é outra pessoa: o motor recusa a autoaprovação.
    entrar();
    atenderLocal({
      path: `/approvals/discounts/${pedido.id}/decision`,
      method: 'POST',
      body: { approve: true },
    });

    const depois = lerBanco().pedidos.find((p) => p.id === aberto.id)!;
    expect(depois.discountBasisPoints).toBe(1000);
    expect(depois.totalCents).toBe(Math.round(antes * 0.9));
  });

  it('grava no localStorage e lê de volta o mesmo estado', () => {
    reiniciarBanco();
    entrar();
    atenderLocal({
      path: '/goal/milestones',
      method: 'POST',
      body: { amountCents: 20_000_000, prize: 'Marco da vitrine' },
    });
    const cru = window.localStorage.getItem('horsepass:banco');
    expect(cru).toContain('Marco da vitrine');
  });

  it('declara todas as rotas que as telas consomem', () => {
    const atendidas = rotasAtendidas();
    expect(atendidas.length).toBeGreaterThan(90);
    for (const esperada of [
      'GET /goal',
      'GET /orders',
      'POST /tickets/validate',
      'GET /reports/overview',
      'POST /auth/login',
    ]) {
      expect(atendidas).toContain(esperada);
    }
  });
});
