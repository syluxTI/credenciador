import { ENERGY_SEGMENTS, milestoneSegmentIndex } from '@credenciador/shared';
import type {
  Announcement,
  Event,
  GoalStatus,
  Milestone,
  MySales,
  NoticeListResponse,
  Product,
  ProductListResponse,
  Ranking,
  RankingEntry,
  ReportPeriod,
  ScheduleItem,
  ScheduleResponse,
  TicketCategory,
} from '@credenciador/shared';
import { emitir } from './barramento';
import {
  acharUsuario,
  agora,
  dentroDoPeriodo,
  ErroLocal,
  exigirUsuario,
  hoje,
  invalido,
  naoEncontrado,
  novoId,
  pedidosPagos,
  refProduto,
  rotuloItens,
  totalPago,
  usuarioAtual,
  type Rota,
} from './base';
import { lerBanco, mutar, reiniciarBanco, type BancoLocal } from './db';

/** Evento, cardápio, cronograma, meta, ranking e avisos — tudo lido e gravado no banco local. */

const DIAS_SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

function eventoAtual(b: BancoLocal): Event {
  return { ...b.evento, today: { date: hoje(), dayIndex: b.evento.days.indexOf(hoje()) + 1 || null, isLive: true } };
}

function recalcularMarcos(b: BancoLocal): void {
  const pago = totalPago(b);
  const max = Math.max(...b.marcos.map((m) => m.amountCents), 0);
  for (const m of b.marcos) {
    m.segmentIndex = milestoneSegmentIndex(m.amountCents, max, ENERGY_SEGMENTS);
    if (!m.reachedAt && pago >= m.amountCents) {
      m.reachedAt = agora();
      emitir('meta:marco', {
        milestoneId: m.id,
        amountCents: m.amountCents,
        prize: m.prize,
        reachedAt: m.reachedAt,
        text: `Batemos R$ ${(m.amountCents / 100).toLocaleString('pt-BR')}! ${m.prize} desbloqueado.`,
      });
    }
  }
}

export function estadoDaMeta(): GoalStatus {
  const b = lerBanco();
  const pagos = pedidosPagos(b);
  const pago = totalPago(b);
  const marcos = [...b.marcos].sort((a, c) => a.sortOrder - c.sortOrder);
  const alvo = marcos.length > 0 ? Math.max(...marcos.map((m) => m.amountCents)) : null;
  const proximo = marcos.find((m) => m.amountCents > pago) ?? null;
  const referencia = b.produtos.find((p) => p.id === b.evento.goalReferenceProductId) ?? b.produtos[0] ?? null;
  const unit = referencia ? (referencia.installmentPriceCents ?? referencia.cashPriceCents) : 0;
  const restante = alvo !== null ? Math.max(0, alvo - pago) : null;

  const umaHoraAtras = Date.now() - 3600_000;
  const ultimaHora = pagos
    .filter((p) => p.paidAt && new Date(p.paidAt).getTime() >= umaHoraAtras)
    .reduce((s, p) => s + p.totalCents - p.refundedCents, 0);
  const tresHoras = pagos
    .filter((p) => p.paidAt && new Date(p.paidAt).getTime() >= Date.now() - 3 * 3600_000)
    .reduce((s, p) => s + p.totalCents - p.refundedCents, 0);

  const ultima = [...pagos].sort((a, c) => (c.paidAt ?? '').localeCompare(a.paidAt ?? ''))[0] ?? null;
  const vendedorUltima = ultima ? acharUsuario(b, ultima.sellerId) : undefined;

  return {
    eventId: b.evento.id,
    windowStart: b.evento.goalWindowStart,
    windowEnd: b.evento.goalWindowEnd,
    paidCents: pago,
    paidOrders: pagos.length,
    paidItems: pagos.reduce((s, p) => s + p.items.reduce((t, i) => t + i.quantity, 0), 0),
    targetCents: alvo,
    milestones: marcos,
    nextMilestone: proximo
      ? {
          id: proximo.id,
          amountCents: proximo.amountCents,
          prize: proximo.prize,
          remainingCents: proximo.amountCents - pago,
        }
      : null,
    referenceProduct: referencia
      ? { id: referencia.id, name: referencia.name, logoKey: referencia.logoKey, unitCents: unit }
      : null,
    remainingInReferenceUnits: restante !== null && unit > 0 ? Math.ceil(restante / unit) : null,
    pace: { lastHourCents: ultimaHora, perHourCents: Math.round(tresHoras / 3) },
    projectionCents: pago + Math.round(tresHoras / 3) * 4,
    lastSale:
      ultima && ultima.paidAt
        ? {
            orderId: ultima.id,
            sellerDisplayName: vendedorUltima?.displayName ?? null,
            sellerPhotoUrl: vendedorUltima?.photoUrl ?? null,
            productLabel: rotuloItens(b, ultima),
            totalCents: ultima.totalCents,
            paidAt: ultima.paidAt,
          }
        : null,
    updatedAt: agora(),
  };
}

export function montarRanking(query: Record<string, string>): Ranking {
  const b = lerBanco();
  const eu = usuarioAtual();
  const period = (query['period'] ?? 'ALL') as ReportPeriod;
  const sort = (query['sort'] ?? 'VALUE') as 'VALUE' | 'QUANTITY';
  const limite = Math.min(100, Math.max(1, Number(query['limit'] ?? 50) || 50));

  const porVendedor = new Map<string, { cents: number; itens: number; pedidos: number }>();
  for (const p of pedidosPagos(b)) {
    if (!p.sellerId || !dentroDoPeriodo(b, p.paidAt, period)) continue;
    const atual = porVendedor.get(p.sellerId) ?? { cents: 0, itens: 0, pedidos: 0 };
    atual.cents += p.totalCents - p.refundedCents;
    atual.itens += p.items.reduce((s, i) => s + i.quantity, 0);
    atual.pedidos += 1;
    porVendedor.set(p.sellerId, atual);
  }

  const ordenadas = [...porVendedor.entries()]
    .map(([userId, v]) => ({ userId, ...v }))
    .sort((a, c) => (sort === 'VALUE' ? c.cents - a.cents : c.itens - a.itens));

  const entries: RankingEntry[] = ordenadas.slice(0, limite).map((linha, i) => {
    const u = acharUsuario(b, linha.userId);
    return {
      position: i + 1,
      userId: linha.userId,
      displayName: u?.displayName ?? 'Equipe',
      photoUrl: u?.photoUrl ?? null,
      paidCents: linha.cents,
      itemCount: linha.itens,
      orderCount: linha.pedidos,
      isMe: linha.userId === eu?.id,
    };
  });

  const lider = entries[0] ?? null;
  const indiceEu = ordenadas.findIndex((l) => l.userId === eu?.id);
  const me: RankingEntry | null =
    indiceEu >= 0
      ? {
          position: indiceEu + 1,
          userId: ordenadas[indiceEu]!.userId,
          displayName: eu?.displayName ?? 'Você',
          photoUrl: eu?.photoUrl ?? null,
          paidCents: ordenadas[indiceEu]!.cents,
          itemCount: ordenadas[indiceEu]!.itens,
          orderCount: ordenadas[indiceEu]!.pedidos,
          isMe: true,
        }
      : null;

  const gap =
    me && lider && me.userId !== lider.userId
      ? sort === 'VALUE'
        ? lider.paidCents - me.paidCents
        : lider.itemCount - me.itemCount
      : null;

  return { period, sort, entries, me, leader: lider, gapToLeader: gap, generatedAt: agora() };
}

function minhasVendas(query: Record<string, string>): MySales {
  const b = lerBanco();
  const eu = exigirUsuario();
  const period = (query['period'] ?? 'ALL') as ReportPeriod;

  const meus = b.pedidos.filter((p) => p.sellerId === eu.id && p.status !== 'CANCELED');
  const fechados = meus.filter((p) => p.closedAt && dentroDoPeriodo(b, p.closedAt, period));
  const pagos = meus.filter(
    (p) => (p.status === 'PAID' || p.status === 'CONTRACT_SIGNED') && dentroDoPeriodo(b, p.paidAt, period),
  );

  const horaAtual = new Date().getHours();
  const series = Array.from({ length: 12 }, (_, i) => {
    const h = 8 + i;
    const cents = fechados
      .filter((p) => p.closedAt && new Date(p.closedAt).getHours() === h)
      .reduce((s, p) => s + p.totalCents, 0);
    return { label: `${h}h`, hour: h, date: null, soldCents: cents, isCurrent: h === horaAtual };
  });

  const porProduto = new Map<string, { count: number; cents: number }>();
  for (const p of fechados) {
    for (const i of p.items) {
      const atual = porProduto.get(i.productId) ?? { count: 0, cents: 0 };
      atual.count += i.quantity;
      atual.cents += i.unitCents * i.quantity;
      porProduto.set(i.productId, atual);
    }
  }

  const posicao = montarRanking({ period, sort: 'VALUE', limit: '100' }).entries.find((e) => e.isMe)?.position ?? null;

  return {
    period,
    soldCents: fechados.reduce((s, p) => s + p.totalCents, 0),
    paidCents: pagos.reduce((s, p) => s + p.totalCents - p.refundedCents, 0),
    soldItems: fechados.reduce((s, p) => s + p.items.reduce((t, i) => t + i.quantity, 0), 0),
    paidItems: pagos.reduce((s, p) => s + p.items.reduce((t, i) => t + i.quantity, 0), 0),
    rankingPosition: posicao,
    series,
    products: [...porProduto.entries()].map(([productId, v]) => ({
      product: refProduto(b, productId),
      count: v.count,
      soldCents: v.cents,
    })),
    orders: meus
      .slice()
      .sort((a, c) => (c.closedAt ?? c.createdAt).localeCompare(a.closedAt ?? a.createdAt))
      .map((p) => ({
        id: p.id,
        number: p.number,
        status: p.status,
        customerName: b.clientes.find((c) => c.id === p.customerId)?.name ?? 'Participante',
        itemsLabel: rotuloItens(b, p),
        totalCents: p.totalCents,
        closedAt: p.closedAt,
        paidAt: p.paidAt,
      })),
    generatedAt: agora(),
  };
}

function cronogramaMontado(): ScheduleResponse {
  const b = lerBanco();
  const agoraHm = new Date().toTimeString().slice(0, 5);
  const hojeStr = hoje();
  return {
    eventName: b.evento.name,
    info: {
      venue: b.evento.venue,
      capacity: b.evento.capacity,
      cashierLocation: b.evento.cashierLocation,
      ticketTypes: b.categorias.map((c) => c.name),
    },
    days: b.evento.days.map((date, i) => {
      const d = new Date(`${date}T12:00:00`);
      return {
        date,
        label: `Dia ${i + 1}`,
        weekdayLabel: DIAS_SEMANA[d.getDay()]!,
        isToday: date === hojeStr,
        items: b.cronograma
          .filter((item) => item.day === date)
          .sort((a, c) => a.startTime.localeCompare(c.startTime))
          .map((item) => ({
            ...item,
            isNow:
              date === hojeStr && item.startTime <= agoraHm && (item.endTime === null || item.endTime > agoraHm),
          })),
      };
    }),
  };
}

function avisosMontados(query: Record<string, string>): NoticeListResponse {
  const b = lerBanco();
  exigirUsuario();
  const kind = query['kind'];
  const todos = b.avisos
    .filter((a) => !kind || a.kind === kind)
    .slice()
    .sort((a, c) => c.sentAt.localeCompare(a.sentAt));
  const page = Math.max(1, Number(query['page'] ?? 1) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(query['pageSize'] ?? 20) || 20));
  const inicio = (page - 1) * pageSize;
  return {
    items: todos.slice(inicio, inicio + pageSize).map(({ targetUserIds: _alvo, ...resto }) => resto),
    page,
    pageSize,
    total: todos.length,
    totalPages: Math.max(1, Math.ceil(todos.length / pageSize)),
    unreadCount: b.avisos.filter((a) => !a.read).length,
  };
}

export const rotasEvento: Rota[] = [
  ['GET', '/events/current', () => eventoAtual(lerBanco())],
  ['GET', '/events', () => ({ items: [eventoAtual(lerBanco())] })],
  [
    'PATCH',
    '/events/:id',
    (ctx): Event => {
      exigirUsuario();
      const corpo = (ctx.body ?? {}) as Partial<Event>;
      return mutar((b) => {
        b.evento = { ...b.evento, ...corpo, updatedAt: agora() };
        return eventoAtual(b);
      });
    },
  ],
  [
    'GET',
    '/events/:id/categories',
    (): { items: TicketCategory[] } => {
      const b = lerBanco();
      return {
        items: b.categorias.map((c) => ({
          ...c,
          ticketCount: b.ingressos.filter((t) => t.categoryId === c.id).length,
          activeTodayCount: b.ingressos.filter((t) => t.categoryId === c.id && t.status === 'VALIDATED').length,
        })),
      };
    },
  ],

  // ── Cardápio ──────────────────────────────────────────────────────────────
  [
    'GET',
    '/products',
    (ctx): ProductListResponse => {
      const b = lerBanco();
      const incluirInativos = ctx.query['includeInactive'] === 'true';
      return {
        items: b.produtos
          .filter((p) => incluirInativos || p.isActive)
          .slice()
          .sort((a, c) => a.sortOrder - c.sortOrder),
        validFrom: b.evento.startsAt,
        validTo: b.evento.endsAt,
      };
    },
  ],
  [
    'GET',
    '/products/:id',
    (ctx): Product => {
      const p = lerBanco().produtos.find((x) => x.id === ctx.params['id']);
      if (!p) throw naoEncontrado('Produto');
      return p;
    },
  ],
  [
    'POST',
    '/products',
    (ctx): Product => {
      exigirUsuario();
      const corpo = (ctx.body ?? {}) as Partial<Product> & { name?: string; cashPriceCents?: number };
      if (!corpo.name) throw invalido('Informe o nome do produto', 'name');
      return mutar((b) => {
        const novo: Product = {
          id: novoId(),
          name: corpo.name!,
          logoKey: corpo.logoKey ?? null,
          logoFileId: null,
          logoUrl: null,
          logoLightFileId: null,
          logoLightUrl: null,
          description: corpo.description ?? null,
          cashPriceCents: corpo.cashPriceCents ?? 0,
          installmentPriceCents: corpo.installmentPriceCents ?? null,
          maxInstallments: corpo.maxInstallments ?? null,
          listCashPriceCents: corpo.listCashPriceCents ?? null,
          listInstallmentPriceCents: corpo.listInstallmentPriceCents ?? null,
          deliverables: corpo.deliverables ?? [],
          seats: corpo.seats ?? null,
          seatsRemaining: corpo.seats ?? null,
          validUntil: corpo.validUntil ?? null,
          isActive: corpo.isActive ?? true,
          isAvailable: true,
          secondSeatEnabled: corpo.secondSeatEnabled ?? false,
          sortOrder: corpo.sortOrder ?? b.produtos.length,
          updatedAt: agora(),
        };
        b.produtos.push(novo);
        return novo;
      });
    },
  ],
  [
    'PATCH',
    '/products/:id',
    (ctx): Product => {
      exigirUsuario();
      const corpo = (ctx.body ?? {}) as Partial<Product>;
      return mutar((b) => {
        const p = b.produtos.find((x) => x.id === ctx.params['id']);
        if (!p) throw naoEncontrado('Produto');
        Object.assign(p, corpo, { updatedAt: agora() });
        p.isAvailable = p.isActive && (p.seatsRemaining === null || p.seatsRemaining > 0);
        return p;
      });
    },
  ],

  // ── Cronograma ────────────────────────────────────────────────────────────
  ['GET', '/schedule', () => cronogramaMontado()],
  [
    'POST',
    '/schedule',
    (ctx): ScheduleItem => {
      exigirUsuario();
      const corpo = (ctx.body ?? {}) as Partial<ScheduleItem>;
      if (!corpo.title || !corpo.day || !corpo.startTime) throw invalido('Informe dia, horário e atividade');
      return mutar((b) => {
        const item: ScheduleItem = {
          id: novoId(),
          day: corpo.day!,
          startTime: corpo.startTime!,
          endTime: corpo.endTime ?? null,
          title: corpo.title!,
          speaker: corpo.speaker ?? null,
          location: corpo.location ?? null,
          isHighlight: corpo.isHighlight ?? false,
          sortOrder: corpo.sortOrder ?? b.cronograma.length,
          isNow: false,
          updatedAt: agora(),
        };
        b.cronograma.push(item);
        return item;
      });
    },
  ],
  [
    'PATCH',
    '/schedule/:id',
    (ctx): ScheduleItem => {
      exigirUsuario();
      const corpo = (ctx.body ?? {}) as Partial<ScheduleItem>;
      return mutar((b) => {
        const item = b.cronograma.find((x) => x.id === ctx.params['id']);
        if (!item) throw naoEncontrado('Atividade');
        Object.assign(item, corpo, { updatedAt: agora() });
        return item;
      });
    },
  ],
  [
    'DELETE',
    '/schedule/:id',
    (ctx) => {
      exigirUsuario();
      mutar((b) => {
        b.cronograma = b.cronograma.filter((x) => x.id !== ctx.params['id']);
      });
      return undefined;
    },
  ],

  // ── Meta ──────────────────────────────────────────────────────────────────
  [
    'GET',
    '/goal',
    () => {
      exigirUsuario();
      return estadoDaMeta();
    },
  ],
  [
    'POST',
    '/goal/milestones',
    (ctx): Milestone => {
      exigirUsuario();
      const corpo = (ctx.body ?? {}) as { amountCents?: number; prize?: string; sortOrder?: number };
      if (!corpo.amountCents) throw invalido('Informe o valor do marco', 'amountCents');
      if (!corpo.prize) throw invalido('Informe o prêmio', 'prize');
      return mutar((b) => {
        const m: Milestone = {
          id: novoId(),
          amountCents: corpo.amountCents!,
          prize: corpo.prize!,
          sortOrder: corpo.sortOrder ?? b.marcos.length,
          reachedAt: null,
          segmentIndex: 0,
        };
        b.marcos.push(m);
        recalcularMarcos(b);
        emitir('meta:atualizada', { paidCents: totalPago(b), updatedAt: agora() });
        return b.marcos.find((x) => x.id === m.id)!;
      });
    },
  ],
  [
    'PATCH',
    '/goal/milestones/:id',
    (ctx): Milestone => {
      exigirUsuario();
      const corpo = (ctx.body ?? {}) as Partial<Milestone>;
      return mutar((b) => {
        const m = b.marcos.find((x) => x.id === ctx.params['id']);
        if (!m) throw naoEncontrado('Marco');
        if (m.reachedAt && (corpo.amountCents !== undefined || corpo.sortOrder !== undefined))
          throw new ErroLocal(409, 'MILESTONE_REACHED', 'Marco já atingido: só o prêmio pode mudar.');
        Object.assign(m, corpo);
        recalcularMarcos(b);
        return m;
      });
    },
  ],
  [
    'DELETE',
    '/goal/milestones/:id',
    (ctx) => {
      exigirUsuario();
      mutar((b) => {
        const m = b.marcos.find((x) => x.id === ctx.params['id']);
        if (!m) throw naoEncontrado('Marco');
        if (m.reachedAt) throw new ErroLocal(409, 'MILESTONE_REACHED', 'Marco já atingido não pode ser apagado.');
        b.marcos = b.marcos.filter((x) => x.id !== m.id);
        recalcularMarcos(b);
      });
      return undefined;
    },
  ],

  // ── Ranking e minhas vendas ───────────────────────────────────────────────
  [
    'GET',
    '/ranking',
    (ctx) => {
      exigirUsuario();
      return montarRanking(ctx.query);
    },
  ],
  ['GET', '/sales/mine', (ctx) => minhasVendas(ctx.query)],

  // ── Avisos ────────────────────────────────────────────────────────────────
  ['GET', '/notices', (ctx) => avisosMontados(ctx.query)],
  [
    'GET',
    '/notices/unread-count',
    () => {
      exigirUsuario();
      return { unreadCount: lerBanco().avisos.filter((a) => !a.read).length };
    },
  ],
  [
    'POST',
    '/notices/read',
    (ctx) => {
      exigirUsuario();
      const corpo = (ctx.body ?? {}) as { ids?: string[]; all?: boolean };
      return mutar((b) => {
        for (const a of b.avisos) {
          if (corpo.all || corpo.ids?.includes(a.id)) a.read = true;
        }
        return { unreadCount: b.avisos.filter((a) => !a.read).length };
      });
    },
  ],

  // ── Comunicados ───────────────────────────────────────────────────────────
  [
    'GET',
    '/announcements',
    (): { items: Announcement[] } => {
      exigirUsuario();
      return {
        items: lerBanco()
          .comunicados.slice()
          .sort((a, c) => c.createdAt.localeCompare(a.createdAt)),
      };
    },
  ],
  [
    'GET',
    '/announcements/audience-count',
    (ctx) => {
      exigirUsuario();
      const b = lerBanco();
      const perfis = (ctx.query['roles'] ?? '').split(',').filter((r) => r !== '');
      const ativos = b.usuarios.filter((u) => u.status === 'ACTIVE');
      return {
        count: perfis.length === 0 ? ativos.length : ativos.filter((u) => u.roles.some((r) => perfis.includes(r))).length,
      };
    },
  ],
  [
    'POST',
    '/announcements',
    (ctx): Announcement => {
      const eu = exigirUsuario();
      const corpo = (ctx.body ?? {}) as { body?: string; audienceRoles?: string[]; scheduledFor?: string };
      if (!corpo.body || corpo.body.trim().length < 3) throw invalido('Mensagem muito curta', 'body');
      return mutar((b) => {
        const ativos = b.usuarios.filter((u) => u.status === 'ACTIVE');
        const perfis = (corpo.audienceRoles ?? []) as Announcement['audienceRoles'];
        const destinatarios =
          perfis.length === 0 ? ativos : ativos.filter((u) => u.roles.some((r) => perfis.includes(r)));
        const c: Announcement = {
          id: novoId(),
          body: corpo.body!.trim(),
          audienceRoles: perfis,
          author: { id: eu.id, displayName: eu.displayName },
          scheduledFor: corpo.scheduledFor ?? null,
          sentAt: corpo.scheduledFor ? null : agora(),
          canceledAt: null,
          recipientCount: destinatarios.length,
          readCount: 0,
          createdAt: agora(),
        };
        b.comunicados.unshift(c);
        if (c.sentAt) {
          const aviso = {
            id: novoId(),
            kind: 'ANNOUNCEMENT' as const,
            title: 'Comunicado',
            body: c.body,
            author: { id: eu.id, displayName: eu.displayName, photoUrl: eu.photoUrl },
            sentAt: c.sentAt,
            read: false,
            metadata: {},
            targetUserIds: [],
          };
          b.avisos.unshift(aviso);
          const { targetUserIds: _alvo, ...semAlvo } = aviso;
          emitir('aviso:novo', { notice: semAlvo });
        }
        return c;
      });
    },
  ],
  [
    'POST',
    '/announcements/:id/cancel',
    (ctx): Announcement =>
      mutar((b) => {
        exigirUsuario();
        const c = b.comunicados.find((x) => x.id === ctx.params['id']);
        if (!c) throw naoEncontrado('Comunicado');
        if (c.sentAt) throw new ErroLocal(409, 'CONFLICT', 'Comunicado já enviado não pode ser cancelado.');
        c.canceledAt = agora();
        return c;
      }),
  ],

  // ── Reset do evento (só mexe no banco local) ──────────────────────────────
  [
    'GET',
    '/events/current/reset',
    () => {
      exigirUsuario();
      const b = lerBanco();
      return {
        baselineAt: null,
        deadlineAt: null,
        canReset: true,
        counts: {
          orders: b.pedidos.length,
          payments: b.pagamentos.length,
          validations: b.validacoes.length,
          notices: b.avisos.length,
        },
      };
    },
  ],
  [
    'PUT',
    '/events/current/reset-baseline',
    () => {
      exigirUsuario();
      return { baselineAt: agora(), deadlineAt: null };
    },
  ],
  [
    'POST',
    '/events/current/reset',
    (ctx) => {
      exigirUsuario();
      const { confirm } = (ctx.body ?? {}) as { confirm?: string };
      if (confirm !== 'RESETAR') throw invalido('Digite RESETAR para confirmar', 'confirm');
      reiniciarBanco();
      emitir('evento:resetado', { at: agora() });
      return { at: agora(), removed: { orders: 0, payments: 0, validations: 0 } };
    },
  ],
];

export { recalcularMarcos };
