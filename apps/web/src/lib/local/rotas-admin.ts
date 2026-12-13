import type {
  AccessMessagesOverview,
  AssistantKnowledge,
  AssistantState,
  AskAssistantResponse,
  AuditLog,
  BadgeLabel,
  CheckinReport,
  ContractListItem,
  ContractListResponse,
  ContractStage,
  DoorTicketView,
  FinanceReport,
  Import,
  ImportListItem,
  MessageTemplate,
  MessageTemplateListResponse,
  OrderFormLookupResponse,
  OrderFormPrefill,
  OrderFormSubmitResponse,
  Paginated,
  PanelOverview,
  PrintJob,
  PrintStation,
  PrintStationHeartbeatResponse,
  SalesReport,
  StoredFileMeta,
  WhatsappCompose,
  WhatsappConnection,
  WhatsappContactCreated,
} from '@credenciador/shared';
import {
  acharUsuario,
  agora,
  combina,
  dentroDoPeriodo,
  documentoMascarado,
  ErroLocal,
  exigirUsuario,
  hoje,
  invalido,
  naoEncontrado,
  novoId,
  pagoDoPedido,
  paginar,
  pedidosPagos,
  refProduto,
  rotuloItens,
  type Rota,
} from './base';
import { lerBanco, mutar, type BancoLocal } from './db';
import { estadoDaMeta, montarRanking } from './rotas-evento';
import { tipoDocumento } from './rotas-pessoas';

/**
 * Painel, relatórios, importações, auditoria, b.ia, WhatsApp, arquivos e etiquetas.
 *
 * Os serviços que exigiriam saída de rede (WhatsApp, Anthropic, consulta de CEP/CNPJ, impressora)
 * ficam declarados e respondem "indisponível na vitrine" com o código de erro do contrato, em vez
 * de tentar a chamada. As consultas de CEP/CNPJ respondem com um resultado local de demonstração.
 */

const PERIODOS = ['DAY1', 'DAY2', 'POST', 'ALL'] as const;
type Periodo = (typeof PERIODOS)[number];

function periodoDe(query: Record<string, string>): Periodo {
  const p = query['period'];
  return (PERIODOS as readonly string[]).includes(p ?? '') ? (p as Periodo) : 'ALL';
}

function janela(b: BancoLocal, period: Periodo): { from: string | null; to: string | null } {
  const [d1, d2] = b.evento.days;
  if (period === 'DAY1') return { from: d1 ?? null, to: d1 ?? null };
  if (period === 'DAY2') return { from: d2 ?? null, to: d2 ?? null };
  if (period === 'POST') return { from: d2 ?? null, to: null };
  return { from: d1 ?? null, to: d2 ?? null };
}

function porHora(datas: (string | null)[]): { hour: number; count: number }[] {
  const mapa = new Map<number, number>();
  for (const d of datas) {
    if (!d) continue;
    const h = new Date(d).getHours();
    mapa.set(h, (mapa.get(h) ?? 0) + 1);
  }
  return [...mapa.entries()].map(([hour, count]) => ({ hour, count })).sort((a, c) => a.hour - c.hour);
}

function picoDe(serie: { hour: number; count: number }[]): number | null {
  if (serie.length === 0) return null;
  return serie.reduce((melhor, p) => (p.count > melhor.count ? p : melhor), serie[0]!).hour;
}

/** Etapa do contrato conforme o estado do pedido. */
function etapaContrato(status: string, formFilled: boolean): ContractStage {
  if (status === 'CONTRACT_SIGNED') return 'SIGNED';
  if (status === 'PAID') return 'READY';
  if (formFilled) return 'AWAITING_PAYMENT';
  return 'AWAITING_FORM';
}

function paraImportacaoBase(b: BancoLocal, id: string): ImportListItem {
  const i = b.importacoes.find((x) => x.id === id)!;
  const quem = acharUsuario(b, i.createdBy);
  return {
    id: i.id,
    eventId: b.evento.id,
    fileName: i.fileName,
    fileType: i.fileName.endsWith('.csv') ? 'CSV' : 'XLSX',
    fileSizeBytes: 48_000,
    source: i.mode === 'TICKETS' ? 'EDUZZ' : 'TYPEFORM',
    mode: i.mode,
    status: i.status,
    totalRows: i.totalRows,
    analysis: {
      matchedByDocument: i.okRows,
      matchedByEmail: 0,
      matchedByName: 0,
      notMatched: i.errorRows,
      newCustomers: Math.max(0, i.okRows - 4),
      newTickets: i.okRows,
      updates: 4,
      unchanged: 0,
      duplicatesInFile: 0,
      invalid: i.errorRows,
      rowsWithWarnings: i.warnRows,
      withoutProof: 0,
      revocations: 0,
      restorations: 0,
      holderChanges: 0,
      errorCount: i.errorRows,
      warningCount: i.warnRows,
    },
    result:
      i.status === 'COMPLETED'
        ? {
            createdCustomers: Math.max(0, i.okRows - 4),
            updatedCustomers: 4,
            createdTickets: i.okRows,
            updatedTickets: 0,
            revokedTickets: 0,
            restoredTickets: 0,
            transferredTickets: 0,
            enrichedCustomers: i.mode === 'ENRICH' ? i.okRows : 0,
            skippedRows: i.warnRows,
            failedRows: i.errorRows,
          }
        : null,
    uploadedBy: { id: quem?.id ?? novoId(), name: quem?.name ?? 'Equipe' },
    createdAt: i.createdAt,
    startedAt: i.createdAt,
    finishedAt: i.finishedAt,
  };
}

function paraImportacao(b: BancoLocal, id: string): Import {
  const base = paraImportacaoBase(b, id);
  return {
    ...base,
    sheetName: 'Página1',
    sheetNames: ['Página1'],
    columns: [
      { index: 0, header: 'CPF', samples: ['12345678901'], filledCount: base.totalRows, distinctValues: null, suggestedField: 'document' },
      { index: 1, header: 'Nome', samples: ['Ana Ribeiro'], filledCount: base.totalRows, distinctValues: null, suggestedField: 'name' },
      { index: 2, header: 'E-mail', samples: ['ana@empresa.com.br'], filledCount: base.totalRows, distinctValues: null, suggestedField: 'email' },
      { index: 3, header: 'Tipo', samples: ['VIP', 'Gold'], filledCount: base.totalRows, distinctValues: null, suggestedField: 'category' },
    ],
    suggestedMapping: {
      document: 0,
      name: 1,
      email: 2,
      category: 3,
      phone: null,
      orderId: null,
      externalTicketId: null,
      externalQrId: null,
      authorization: null,
      origin: null,
      company: null,
      jobTitle: null,
      revenueRange: null,
      employeeCount: null,
      companyDocument: null,
    },
    mapping: null,
    options: null,
    progress: { processed: base.totalRows, total: base.totalRows },
    duplicateOfImportId: null,
    errorMessage: null,
  };
}

function paraModelo(b: BancoLocal, id: string): MessageTemplate {
  const m = b.modelosMensagem.find((x) => x.id === id)!;
  return {
    id: m.id,
    name: m.name,
    body: m.body,
    suggestion: (m.suggestion ?? null) as MessageTemplate['suggestion'],
    isLocked: false,
    isActive: m.isActive,
    sortOrder: b.modelosMensagem.indexOf(m),
    updatedAt: m.updatedAt,
  };
}

const INDISPONIVEL_WHATSAPP = () =>
  new ErroLocal(503, 'WHATSAPP_NOT_CONFIGURED', 'O envio pelo WhatsApp não funciona na vitrine local.');

export const rotasAdmin: Rota[] = [
  // ── Painel e relatórios ───────────────────────────────────────────────────
  [
    'GET',
    '/reports/overview',
    (ctx): PanelOverview => {
      const b = lerBanco();
      exigirUsuario();
      const period = periodoDe(ctx.query);
      const aprovadas = b.validacoes.filter((v) => v.outcome === 'APPROVED');
      const pagos = pedidosPagos(b).filter((p) => dentroDoPeriodo(b, p.paidAt, period));
      const fila = b.pedidos.filter((p) => ['CLOSED', 'FORM_FILLED', 'PAYMENT_REVIEW'].includes(p.status));
      const chegadas = porHora(aprovadas.map((v) => v.createdAt));
      const porQr = aprovadas.filter((v) => v.method === 'QR_NATIVE' || v.method === 'QR_EXTERNAL').length;
      const meta = estadoDaMeta();
      return {
        period,
        range: janela(b, period),
        checkins: { present: aprovadas.length, expected: b.evento.expectedAttendance ?? b.ingressos.length },
        sales: {
          paidCents: pagos.reduce((s, p) => s + p.totalCents - p.refundedCents, 0),
          paidItems: pagos.reduce((s, p) => s + p.items.reduce((t, i) => t + i.quantity, 0), 0),
          awaitingPaymentCount: fila.length,
          awaitingPaymentCents: fila.reduce((s, p) => s + p.totalCents, 0),
          directPaidCents: pagos
            .filter((p) => p.sellerId === null)
            .reduce((s, p) => s + p.totalCents - p.refundedCents, 0),
        },
        goal: meta,
        arrivalsByHour: chegadas,
        peakHour: picoDe(chegadas),
        qrShare: aprovadas.length > 0 ? porQr / aprovadas.length : 0,
        manualShare: aprovadas.length > 0 ? (aprovadas.length - porQr) / aprovadas.length : 0,
        ranking: montarRanking({ period, sort: 'VALUE', limit: '5' }).entries,
        generatedAt: agora(),
      };
    },
  ],

  [
    'GET',
    '/reports/checkins',
    (ctx): CheckinReport => {
      const b = lerBanco();
      exigirUsuario();
      const period = periodoDe(ctx.query);
      const aprovadas = b.validacoes.filter((v) => v.outcome === 'APPROVED');
      const chegadas = porHora(aprovadas.map((v) => v.createdAt));
      const porCredenciador = new Map<string, number>();
      for (const v of aprovadas) porCredenciador.set(v.operatorId, (porCredenciador.get(v.operatorId) ?? 0) + 1);
      const porMetodo = new Map<string, number>();
      for (const v of aprovadas) porMetodo.set(v.method, (porMetodo.get(v.method) ?? 0) + 1);
      const [d1, d2] = b.evento.days;
      return {
        period,
        range: janela(b, period),
        present: aprovadas.length,
        expected: b.evento.expectedAttendance ?? b.ingressos.length,
        arrivalsByHour: chegadas,
        peakHour: picoDe(chegadas),
        byCredentialer: [...porCredenciador.entries()].map(([userId, count]) => ({
          userId,
          displayName: acharUsuario(b, userId)?.displayName ?? 'Equipe',
          count,
        })),
        byEntryPoint: [{ entryPoint: null, count: aprovadas.length }],
        byMethod: [...porMetodo.entries()].map(([method, count]) => ({
          method: method as CheckinReport['byMethod'][number]['method'],
          count,
        })),
        incidents: [],
        noShow: b.categorias.map((c) => {
          const total = b.ingressos.filter((t) => t.categoryId === c.id);
          const presentes = total.filter((t) => t.status === 'VALIDATED');
          return {
            category: c.name,
            tier: c.tier,
            origin: 'SALE' as const,
            expected: total.length,
            present: presentes.length,
            absent: total.length - presentes.length,
          };
        }),
        retention: {
          day1: aprovadas.filter((v) => v.eventDay === d1).length,
          day2: aprovadas.filter((v) => v.eventDay === d2).length,
          both: 0,
        },
        generatedAt: agora(),
      };
    },
  ],

  [
    'GET',
    '/reports/sales',
    (ctx): SalesReport => {
      const b = lerBanco();
      const eu = exigirUsuario();
      const period = periodoDe(ctx.query);
      const fechados = b.pedidos.filter(
        (p) => p.status !== 'CANCELED' && p.closedAt && dentroDoPeriodo(b, p.closedAt, period),
      );
      const pagos = pedidosPagos(b).filter((p) => dentroDoPeriodo(b, p.paidAt, period));
      const porProduto = new Map<string, { items: number; sold: number; paid: number }>();
      for (const p of fechados) {
        for (const i of p.items) {
          const atual = porProduto.get(i.productId) ?? { items: 0, sold: 0, paid: 0 };
          atual.items += i.quantity;
          atual.sold += i.unitCents * i.quantity;
          if (p.status === 'PAID' || p.status === 'CONTRACT_SIGNED') atual.paid += i.unitCents * i.quantity;
          porProduto.set(i.productId, atual);
        }
      }
      const vendido = fechados.reduce((s, p) => s + p.totalCents, 0);
      return {
        period,
        range: janela(b, period),
        scopeLabel: eu.teamName,
        totals: {
          soldCents: vendido,
          paidCents: pagos.reduce((s, p) => s + p.totalCents - p.refundedCents, 0),
          orders: fechados.length,
          items: fechados.reduce((s, p) => s + p.items.reduce((t, i) => t + i.quantity, 0), 0),
          averageTicketCents: fechados.length > 0 ? Math.round(vendido / fechados.length) : 0,
        },
        bySellerVsDirect: {
          sellerPaidCents: pagos.filter((p) => p.sellerId).reduce((s, p) => s + p.totalCents, 0),
          directPaidCents: pagos.filter((p) => !p.sellerId).reduce((s, p) => s + p.totalCents, 0),
        },
        byProduct: [...porProduto.entries()].map(([productId, v]) => ({
          product: refProduto(b, productId),
          items: v.items,
          soldCents: v.sold,
          paidCents: v.paid,
        })),
        funnel: {
          open: b.pedidos.filter((p) => p.status === 'OPEN').length,
          closed: b.pedidos.filter((p) => p.status === 'CLOSED').length,
          formFilled: b.pedidos.filter((p) => p.status === 'FORM_FILLED').length,
          paid: b.pedidos.filter((p) => p.status === 'PAID').length,
          contractSigned: b.pedidos.filter((p) => p.status === 'CONTRACT_SIGNED').length,
          canceled: b.pedidos.filter((p) => p.status === 'CANCELED').length,
        },
        conversionByCategory: b.categorias.map((c) => {
          const ativos = b.ingressos.filter((t) => t.categoryId === c.id && t.status === 'VALIDATED');
          const compradores = ativos.filter((t) =>
            b.pedidos.some((p) => p.customerId === t.customerId && p.status !== 'CANCELED'),
          );
          return {
            category: c.name,
            tier: c.tier,
            active: ativos.length,
            buyers: compradores.length,
            rate: ativos.length > 0 ? compradores.length / ativos.length : 0,
          };
        }),
        ranking: montarRanking({ period, sort: 'VALUE', limit: '10' }).entries,
        generatedAt: agora(),
      };
    },
  ],

  [
    'GET',
    '/reports/finance',
    (ctx): FinanceReport => {
      const b = lerBanco();
      exigirUsuario();
      const period = periodoDe(ctx.query);
      const pagamentos = b.pagamentos.filter((p) => dentroDoPeriodo(b, p.registeredAt, period));
      const porMetodo = new Map<string, { count: number; cents: number }>();
      for (const p of pagamentos) {
        const atual = porMetodo.get(p.method) ?? { count: 0, cents: 0 };
        atual.count += 1;
        atual.cents += p.amountCents;
        porMetodo.set(p.method, atual);
      }
      const soma = (estado: string) =>
        pagamentos
          .filter((p) => p.reconciliation === estado)
          .reduce((acc, p) => ({ count: acc.count + 1, amountCents: acc.amountCents + p.amountCents }), {
            count: 0,
            amountCents: 0,
          });
      const cancelados = b.pedidos.filter((p) => p.status === 'CANCELED');
      return {
        period,
        range: janela(b, period),
        byMethod: [...porMetodo.entries()].map(([method, v]) => ({
          method: method as FinanceReport['byMethod'][number]['method'],
          count: v.count,
          amountCents: v.cents,
        })),
        reconciliation: { registered: soma('REGISTERED'), checked: soma('CHECKED'), divergent: soma('DIVERGENT') },
        pendingCents: b.pedidos
          .filter((p) => p.status !== 'CANCELED')
          .reduce((s, p) => s + Math.max(0, p.totalCents - pagoDoPedido(b, p.id)), 0),
        cancellations: {
          count: cancelados.length,
          canceledCents: cancelados.reduce((s, p) => s + p.totalCents, 0),
          refundedCents: cancelados.reduce((s, p) => s + p.refundedCents, 0),
        },
        generatedAt: agora(),
      };
    },
  ],

  // ── Auditoria ─────────────────────────────────────────────────────────────
  [
    'GET',
    '/audit-logs',
    (ctx): Paginated<AuditLog> => {
      const b = lerBanco();
      exigirUsuario();
      const itens: AuditLog[] = b.auditoria
        .filter((r) => combina(r.action, ctx.query['action']) && combina(r.actorName, ctx.query['search']))
        .map((r) => ({
          id: r.id,
          occurredAt: r.createdAt,
          action: r.action,
          outcome: r.outcome,
          actor: {
            userId: r.actorId,
            roles: acharUsuario(b, r.actorId)?.roles ?? [],
            label: r.actorName,
          },
          entityType: r.targetType,
          entityId: r.targetId,
          ip: null,
          userAgent: null,
          requestId: null,
          metadata: r.metadata,
        }));
      return paginar(itens, ctx.query);
    },
  ],

  // ── Importações ───────────────────────────────────────────────────────────
  [
    'GET',
    '/imports',
    (ctx): Paginated<ImportListItem> => {
      const b = lerBanco();
      exigirUsuario();
      return paginar(
        b.importacoes.map((i) => paraImportacaoBase(b, i.id)),
        ctx.query,
      );
    },
  ],
  ['GET', '/imports/:id', (ctx) => paraImportacao(lerBanco(), ctx.params['id']!)],
  [
    'POST',
    '/imports',
    (ctx): Import => {
      const eu = exigirUsuario();
      const arquivo = ctx.form?.get('file');
      if (!(arquivo instanceof File)) throw new ErroLocal(422, 'IMPORT_FILE_INVALID', 'Escolha a planilha.');
      return mutar((b) => {
        const nova = {
          id: novoId(),
          fileName: arquivo.name,
          mode: 'TICKETS' as const,
          status: 'UPLOADED' as const,
          totalRows: 12,
          okRows: 12,
          warnRows: 0,
          errorRows: 0,
          createdBy: eu.id,
          createdAt: agora(),
          finishedAt: null,
        };
        b.importacoes.unshift(nova);
        return paraImportacao(b, nova.id);
      });
    },
  ],
  [
    'PUT',
    '/imports/:id/mapping',
    (ctx): Import =>
      mutar((b) => {
        exigirUsuario();
        const i = b.importacoes.find((x) => x.id === ctx.params['id']);
        if (!i) throw naoEncontrado('Importação');
        i.status = 'VALIDATED';
        return paraImportacao(b, i.id);
      }),
  ],
  [
    'POST',
    '/imports/:id/confirm',
    (ctx): Import =>
      mutar((b) => {
        exigirUsuario();
        const i = b.importacoes.find((x) => x.id === ctx.params['id']);
        if (!i) throw naoEncontrado('Importação');
        if (i.status !== 'VALIDATED')
          throw new ErroLocal(409, 'IMPORT_INVALID_STATE', 'A importação precisa estar pronta para confirmar.');
        i.status = 'COMPLETED';
        i.finishedAt = agora();
        return paraImportacao(b, i.id);
      }),
  ],
  [
    'POST',
    '/imports/:id/cancel',
    (ctx): Import =>
      mutar((b) => {
        exigirUsuario();
        const i = b.importacoes.find((x) => x.id === ctx.params['id']);
        if (!i) throw naoEncontrado('Importação');
        i.status = 'CANCELED';
        i.finishedAt = agora();
        return paraImportacao(b, i.id);
      }),
  ],
  [
    'GET',
    '/imports/:id/rows',
    (ctx) => {
      exigirUsuario();
      return paginar([], ctx.query);
    },
  ],

  // ── b.ia ─────────────────────────────────────────────────────────────────
  [
    'GET',
    '/atena',
    (): AssistantState => {
      const b = lerBanco();
      const eu = exigirUsuario();
      return {
        available: true,
        unavailableMessage: null,
        messages: b.mensagensAtena
          .filter((m) => m.userId === eu.id)
          .map((m) => ({ id: m.id, role: m.role, content: m.content, createdAt: m.createdAt })),
        suggestions: [
          'Onde fica o caixa?',
          'Qual o horário da abertura?',
          'Quais produtos estão no cardápio?',
          'Como faço o check-in de quem está fora da base?',
        ],
      };
    },
  ],
  [
    'POST',
    '/atena/messages',
    (ctx): AskAssistantResponse => {
      const eu = exigirUsuario();
      const { question } = (ctx.body ?? {}) as { question?: string };
      if (!question || question.trim().length < 2) throw invalido('Escreva sua pergunta', 'question');
      return mutar((b) => {
        const pergunta = {
          id: novoId(),
          userId: eu.id,
          role: 'USER' as const,
          content: question.trim(),
          createdAt: agora(),
        };
        // Sem chamada ao modelo: a resposta vem da própria base de conhecimento local.
        const resposta = {
          id: novoId(),
          userId: eu.id,
          role: 'ASSISTANT' as const,
          content:
            `Na vitrine local a b.ia responde a partir da base cadastrada, sem consultar o modelo.\n\n` +
            b.baseAtena.content,
          createdAt: agora(),
        };
        b.mensagensAtena.push(pergunta, resposta);
        return {
          question: { id: pergunta.id, role: pergunta.role, content: pergunta.content, createdAt: pergunta.createdAt },
          answer: { id: resposta.id, role: resposta.role, content: resposta.content, createdAt: resposta.createdAt },
        };
      });
    },
  ],
  [
    'DELETE',
    '/atena/messages',
    () => {
      const eu = exigirUsuario();
      mutar((b) => {
        b.mensagensAtena = b.mensagensAtena.filter((m) => m.userId !== eu.id);
      });
      return undefined;
    },
  ],
  [
    'GET',
    '/atena/knowledge',
    (): AssistantKnowledge => {
      const b = lerBanco();
      exigirUsuario();
      return {
        content: b.baseAtena.content,
        characterCount: b.baseAtena.content.length,
        updatedAt: b.baseAtena.updatedAt,
        updatedBy: b.baseAtena.updatedBy
          ? { id: b.baseAtena.updatedBy, displayName: acharUsuario(b, b.baseAtena.updatedBy)?.displayName ?? 'Equipe' }
          : null,
        apiKeyConfigured: false,
        model: 'vitrine-local',
      };
    },
  ],
  [
    'PUT',
    '/atena/knowledge',
    (ctx): AssistantKnowledge => {
      const eu = exigirUsuario();
      const { content } = (ctx.body ?? {}) as { content?: string };
      if (content === undefined) throw invalido('Escreva a base de conhecimento', 'content');
      return mutar((b) => {
        b.baseAtena = { content, updatedAt: agora(), updatedBy: eu.id };
        return {
          content,
          characterCount: content.length,
          updatedAt: b.baseAtena.updatedAt,
          updatedBy: { id: eu.id, displayName: eu.displayName },
          apiKeyConfigured: false,
          model: 'vitrine-local',
        };
      });
    },
  ],

  // ── Modelos de mensagem e WhatsApp ────────────────────────────────────────
  [
    'GET',
    '/message-templates',
    (ctx): MessageTemplateListResponse => {
      const b = lerBanco();
      exigirUsuario();
      const incluirInativos = ctx.query['includeInactive'] === 'true';
      return {
        items: b.modelosMensagem.filter((m) => incluirInativos || m.isActive).map((m) => paraModelo(b, m.id)),
      };
    },
  ],
  [
    'POST',
    '/message-templates',
    (ctx): MessageTemplate => {
      exigirUsuario();
      const corpo = (ctx.body ?? {}) as { name?: string; body?: string; suggestion?: string | null };
      if (!corpo.name) throw invalido('Informe o nome do modelo', 'name');
      if (!corpo.body) throw invalido('Escreva a mensagem', 'body');
      return mutar((b) => {
        const m = {
          id: novoId(),
          name: corpo.name!,
          body: corpo.body!,
          suggestion: corpo.suggestion ?? null,
          isActive: true,
          updatedAt: agora(),
        };
        b.modelosMensagem.push(m);
        return paraModelo(b, m.id);
      });
    },
  ],
  [
    'PATCH',
    '/message-templates/:id',
    (ctx): MessageTemplate => {
      exigirUsuario();
      const corpo = (ctx.body ?? {}) as { name?: string; body?: string; isActive?: boolean };
      return mutar((b) => {
        const m = b.modelosMensagem.find((x) => x.id === ctx.params['id']);
        if (!m) throw naoEncontrado('Modelo');
        if (corpo.name !== undefined) m.name = corpo.name;
        if (corpo.body !== undefined) m.body = corpo.body;
        if (corpo.isActive !== undefined) m.isActive = corpo.isActive;
        m.updatedAt = agora();
        return paraModelo(b, m.id);
      });
    },
  ],
  [
    'GET',
    '/participants/:id/whatsapp',
    (ctx): WhatsappCompose => {
      const b = lerBanco();
      exigirUsuario();
      const c = b.clientes.find((x) => x.id === ctx.params['id']);
      if (!c) throw naoEncontrado('Participante');
      const orderId = ctx.query['orderId'] ?? null;
      const pedido = orderId ? b.pedidos.find((p) => p.id === orderId) : undefined;
      const primeiroNome = c.name.split(' ')[0]!;
      return {
        recipient: { customerId: c.id, name: c.name, firstName: primeiroNome, phone: c.phone },
        orderId: pedido?.id ?? null,
        templates: b.modelosMensagem
          .filter((m) => m.isActive)
          .map((m) => {
            const texto = m.body
              .replace(/\{\{nome\}\}/g, primeiroNome)
              .replace(/\{\{vendedor\}\}/g, 'a equipe')
              .replace(/\{\{produto\}\}/g, pedido ? rotuloItens(b, pedido) : 'o programa')
              .replace(
                /\{\{link\}\}/g,
                pedido?.formToken ? `${window.location.origin}/formulario#${pedido.formToken}` : '',
              );
            const faltando = [...texto.matchAll(/\{\{(\w+)\}\}/g)].map((m2) => m2[1]!);
            return {
              id: m.id,
              name: m.name,
              suggestion: (m.suggestion ?? null) as WhatsappCompose['templates'][number]['suggestion'],
              whenLabel: null,
              isLocked: false,
              isSuggested: m.suggestion === 'NO_ORDER' && !pedido,
              renderedText: texto,
              missingVariables: faltando,
              waUrl: c.phone ? `https://wa.me/${c.phone}?text=${encodeURIComponent(texto)}` : null,
            };
          }),
        lastContact: null,
      };
    },
  ],
  [
    'POST',
    '/whatsapp-contacts',
    (ctx): WhatsappContactCreated => {
      exigirUsuario();
      const { customerId } = (ctx.body ?? {}) as { customerId?: string };
      return mutar((b) => {
        const registro = { id: novoId(), customerId: customerId ?? '', createdAt: agora() };
        b.contatosWhatsapp.unshift(registro);
        return { id: registro.id, createdAt: registro.createdAt };
      });
    },
  ],
  [
    'GET',
    '/whatsapp/connection',
    (): WhatsappConnection => {
      exigirUsuario();
      return {
        configured: false,
        source: null,
        baseUrl: null,
        tokenHint: null,
        state: 'disconnected',
        connected: false,
        error: 'A vitrine local não abre conexão com o WhatsApp.',
        updatedAt: null,
      };
    },
  ],
  [
    'PUT',
    '/whatsapp/connection',
    () => {
      exigirUsuario();
      throw INDISPONIVEL_WHATSAPP();
    },
  ],
  [
    'DELETE',
    '/whatsapp/connection',
    (): WhatsappConnection => {
      exigirUsuario();
      return {
        configured: false,
        source: null,
        baseUrl: null,
        tokenHint: null,
        state: 'disconnected',
        connected: false,
        error: null,
        updatedAt: null,
      };
    },
  ],
  [
    'GET',
    '/users/access-messages',
    (): AccessMessagesOverview => {
      exigirUsuario();
      return {
        configured: false,
        pendingTargets: lerBanco().usuarios.filter((u) => u.status === 'INVITED').length,
        queue: { queued: 0, sending: 0 },
        last24h: { sent: 0, failed: 0 },
      };
    },
  ],

  // ── Arquivos ──────────────────────────────────────────────────────────────
  [
    'POST',
    '/files',
    (ctx): StoredFileMeta => {
      exigirUsuario();
      const arquivo = ctx.form?.get('file');
      const finalidade = ctx.form?.get('purpose');
      const purpose = typeof finalidade === 'string' ? finalidade : 'PAYMENT_RECEIPT';
      if (!(arquivo instanceof File)) throw invalido('Escolha o arquivo', 'file');
      return mutar((b) => {
        const id = novoId();
        b.arquivos.unshift({
          id,
          name: arquivo.name,
          type: arquivo.type || 'image/jpeg',
          dataUrl: '',
          purpose,
          createdAt: agora(),
        });
        return {
          id,
          purpose: purpose as StoredFileMeta['purpose'],
          mimeType: (arquivo.type || 'image/jpeg') as StoredFileMeta['mimeType'],
          sizeBytes: arquivo.size,
          sha256: id.replace(/-/g, '').padEnd(64, '0'),
          url: `/api/v1/files/${id}`,
          createdAt: agora(),
        };
      });
    },
  ],

  // ── Contratos ─────────────────────────────────────────────────────────────
  [
    'GET',
    '/contracts',
    (ctx): ContractListResponse => {
      const b = lerBanco();
      exigirUsuario();
      const etapa = ctx.query['stage'];
      const todos = b.pedidos.filter((p) => p.status !== 'OPEN' && p.status !== 'CANCELED');
      const itens: ContractListItem[] = todos
        .map((p) => {
          const c = b.clientes.find((x) => x.id === p.customerId);
          return {
            orderId: p.id,
            orderNumber: p.number,
            orderStatus: p.status,
            stage: etapaContrato(p.status, p.formFilledAt !== null),
            customerName: c?.name ?? 'Participante',
            sellerDisplayName: acharUsuario(b, p.sellerId)?.displayName ?? null,
            totalCents: p.totalCents,
            products: p.items.map((i) => refProduto(b, i.productId)),
            companyLegalName: c?.company ?? null,
            representativeName: c?.name ?? null,
            includesPartner: p.partnerName !== null,
            closedAt: p.closedAt,
            formSubmittedAt: p.formFilledAt,
            paidAt: p.paidAt,
            contractSignedAt: p.status === 'CONTRACT_SIGNED' ? p.paidAt : null,
          };
        })
        .filter((i) => !etapa || i.stage === etapa);

      const contagem: Record<ContractStage, number> = {
        AWAITING_FORM: 0,
        AWAITING_PAYMENT: 0,
        READY: 0,
        SIGNED: 0,
      };
      for (const p of todos) contagem[etapaContrato(p.status, p.formFilledAt !== null)] += 1;

      return { ...paginar(itens, ctx.query), counts: contagem };
    },
  ],

  // ── Formulário público de fechamento ──────────────────────────────────────
  [
    'POST',
    '/public/order-form/inspect',
    (ctx): OrderFormPrefill => {
      const b = lerBanco();
      const { token } = (ctx.body ?? {}) as { token?: string };
      const p = b.pedidos.find((x) => x.formToken === token);
      if (!p) throw new ErroLocal(404, 'ORDER_FORM_INVALID', 'Este link não é válido.');
      if (p.status === 'CANCELED') throw new ErroLocal(409, 'ORDER_FORM_CLOSED', 'Este pedido foi cancelado.');
      const c = b.clientes.find((x) => x.id === p.customerId);
      const subtotal = p.items.reduce((s, i) => s + i.unitCents * i.quantity, 0);
      return {
        eventName: b.evento.name,
        orderNumber: p.number,
        status: p.status,
        sellerDisplayName: acharUsuario(b, p.sellerId)?.displayName ?? null,
        items: p.items.map((i) => {
          const produto = b.produtos.find((x) => x.id === i.productId);
          return {
            productName: produto?.name ?? 'Produto',
            logoKey: produto?.logoKey ?? null,
            logoUrl: null,
            logoLightUrl: null,
            condition: i.unitCents === produto?.cashPriceCents ? ('CASH' as const) : ('INSTALLMENTS' as const),
            unitPriceCents: i.unitCents,
          };
        }),
        subtotalCents: subtotal,
        discountBps: p.discountBasisPoints,
        totalWithoutPartnerCents: p.totalCents,
        totalWithPartnerCents: p.totalCents,
        totalCents: p.totalCents,
        includesPartner: p.partnerName !== null,
        includesSecondSeat: p.secondSeatName !== null,
        secondSeatSurchargeCents: 0,
        partnerLocked: pagoDoPedido(b, p.id) > 0,
        pendingPartnerData: false,
        prefill: {
          company: {
            document: c?.cnpj ?? null,
            legalName: c?.company ?? null,
            address: null,
          },
          representative: {
            fullName: c?.name ?? null,
            documentMasked: documentoMascarado(c?.document ?? null),
            hasDocumentOnFile: Boolean(c?.document),
            jobTitle: c?.role ?? null,
            email: c?.email ?? null,
            phone: c?.phone ?? null,
          },
          partner: null,
        },
        submittedAt: p.formFilledAt,
        editable: p.formFilledAt === null,
        expiresAt: null,
      };
    },
  ],
  [
    'POST',
    '/public/order-form/lookup',
    (ctx): OrderFormLookupResponse => {
      const { kind, value } = (ctx.body ?? {}) as { kind?: 'CEP' | 'CNPJ'; value?: string };
      // Sem consulta externa: a vitrine devolve um resultado local de demonstração.
      if (kind === 'CNPJ') {
        return {
          kind: 'CNPJ',
          company: {
            document: value ?? '',
            legalName: 'Empresa de demonstração LTDA',
            tradeName: 'Demonstração',
            registrationStatus: 'ATIVA',
            address: {
              zipCode: '01310100',
              street: 'Avenida Paulista',
              number: '1000',
              complement: null,
              district: 'Bela Vista',
              city: 'São Paulo',
              state: 'SP',
            },
          },
        };
      }
      return {
        kind: 'CEP',
        address: {
          zipCode: value ?? '',
          street: 'Avenida Paulista',
          number: null,
          complement: null,
          district: 'Bela Vista',
          city: 'São Paulo',
          state: 'SP',
        },
      };
    },
  ],
  [
    'POST',
    '/public/order-form/submit',
    (ctx): OrderFormSubmitResponse => {
      const { token } = (ctx.body ?? {}) as { token?: string };
      return mutar((b) => {
        const p = b.pedidos.find((x) => x.formToken === token);
        if (!p) throw new ErroLocal(404, 'ORDER_FORM_INVALID', 'Este link não é válido.');
        p.formFilledAt = agora();
        if (p.status === 'CLOSED') p.status = 'FORM_FILLED';
        const aviso = {
          id: novoId(),
          kind: 'FORM_FILLED' as const,
          title: null,
          body: `Formulário do pedido ${p.number} foi preenchido.`,
          author: null,
          sentAt: agora(),
          read: false,
          metadata: { orderId: p.id },
          targetUserIds: p.sellerId ? [p.sellerId] : [],
        };
        b.avisos.unshift(aviso);
        return {
          orderNumber: p.number,
          submittedAt: p.formFilledAt,
          totalCents: p.totalCents,
          includesPartner: p.partnerName !== null,
          paid: p.status === 'PAID' || p.status === 'CONTRACT_SIGNED',
          paymentOptions: ['CASHIER'],
        };
      });
    },
  ],

  // ── Etiquetas de crachá ───────────────────────────────────────────────────
  [
    'GET',
    '/badge-labels/tickets/:id',
    (ctx): BadgeLabel => {
      const b = lerBanco();
      exigirUsuario();
      const t = b.ingressos.find((x) => x.id === ctx.params['id']);
      if (!t) throw naoEncontrado('Ingresso');
      const c = b.clientes.find((x) => x.id === t.customerId);
      const categoria = b.categorias.find((x) => x.id === t.categoryId);
      return {
        ticketId: t.id,
        customerId: t.customerId,
        name: c?.name ?? 'Participante',
        tier: categoria?.tier ?? null,
        category: categoria?.name ?? null,
        area: null,
        qrPayload: `CRD1:${t.code}`,
        printCount: 0,
        lastPrintedAt: null,
      };
    },
  ],
  [
    'GET',
    '/badge-labels/tickets/:id/view',
    (ctx): DoorTicketView => {
      const b = lerBanco();
      exigirUsuario();
      const t = b.ingressos.find((x) => x.id === ctx.params['id']);
      if (!t) throw naoEncontrado('Ingresso');
      const c = b.clientes.find((x) => x.id === t.customerId);
      const categoria = b.categorias.find((x) => x.id === t.categoryId);
      return {
        customer: {
          id: c?.id ?? novoId(),
          name: c?.name ?? 'Participante',
          documentMasked: documentoMascarado(c?.document ?? null),
          documentType: tipoDocumento(c?.document ?? null),
          company: c?.company ?? null,
        },
        ticket: {
          id: t.id,
          status: t.status,
          category: categoria?.name ?? null,
          categoryId: t.categoryId,
          area: null,
          source: t.source,
          externalTicketId: t.code,
          externalOrderId: null,
          holderName: c?.name ?? null,
          validatedAt: null,
          validatedByName: null,
        },
        label: {
          ticketId: t.id,
          customerId: t.customerId,
          name: c?.name ?? 'Participante',
          tier: categoria?.tier ?? null,
          category: categoria?.name ?? null,
          area: null,
          qrPayload: `CRD1:${t.code}`,
          printCount: 0,
          lastPrintedAt: null,
        },
      };
    },
  ],
  ['GET', '/badge-labels/stations', (): { items: PrintStation[] } => ({ items: [] })],
  [
    'PUT',
    '/badge-labels/stations/:id',
    (ctx): PrintStationHeartbeatResponse => {
      const eu = exigirUsuario();
      const corpo = (ctx.body ?? {}) as { name?: string; printer?: string | null; printers?: string[] };
      return {
        station: {
          id: ctx.params['id']!,
          name: corpo.name ?? 'Estação local',
          printer: corpo.printer ?? null,
          printers: corpo.printers ?? [],
          userName: eu.displayName,
          lastSeenAt: agora(),
          online: true,
        },
        pendingJobIds: [],
      };
    },
  ],
  ['DELETE', '/badge-labels/stations/:id', () => undefined],
  [
    'POST',
    '/badge-labels/print-jobs',
    () => {
      exigirUsuario();
      throw new ErroLocal(503, 'PRINT_STATION_OFFLINE', 'Nenhuma impressora está ligada na vitrine local.');
    },
  ],
  [
    'GET',
    '/badge-labels/print-jobs/:id',
    (): PrintJob => {
      exigirUsuario();
      throw new ErroLocal(404, 'PRINT_JOB_UNAVAILABLE', 'Trabalho de impressão não encontrado.');
    },
  ],
  [
    'POST',
    '/badge-labels/print-jobs/:id/claim',
    () => {
      exigirUsuario();
      throw new ErroLocal(404, 'PRINT_JOB_UNAVAILABLE', 'Trabalho de impressão não encontrado.');
    },
  ],
  [
    'POST',
    '/badge-labels/print-jobs/:id/result',
    () => {
      exigirUsuario();
      throw new ErroLocal(404, 'PRINT_JOB_UNAVAILABLE', 'Trabalho de impressão não encontrado.');
    },
  ],
  [
    'POST',
    '/badge-labels/prints',
    (ctx) => {
      exigirUsuario();
      const corpo = (ctx.body ?? {}) as { items?: { ticketId: string }[] };
      return { recorded: corpo.items?.length ?? 0 };
    },
  ],
  [
    'POST',
    '/badge-labels/batch',
    (ctx) => {
      exigirUsuario();
      const b = lerBanco();
      const corpo = (ctx.body ?? {}) as { ticketIds?: string[] };
      const ids = corpo.ticketIds ?? b.ingressos.map((t) => t.id);
      return {
        labels: ids
          .map((id) => b.ingressos.find((t) => t.id === id))
          .filter((t): t is NonNullable<typeof t> => Boolean(t))
          .map((t) => {
            const c = b.clientes.find((x) => x.id === t.customerId);
            const categoria = b.categorias.find((x) => x.id === t.categoryId);
            return {
              ticketId: t.id,
              customerId: t.customerId,
              name: c?.name ?? 'Participante',
              tier: categoria?.tier ?? null,
              category: categoria?.name ?? null,
              area: null,
              qrPayload: `CRD1:${t.code}`,
              printCount: 0,
              lastPrintedAt: null,
            };
          }),
        eventDay: hoje(),
      };
    },
  ],
];
