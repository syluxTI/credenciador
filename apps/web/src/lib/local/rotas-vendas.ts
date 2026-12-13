import type {
  ApprovalItem,
  ContractData,
  ContractDataDocuments,
  ApprovalListResponse,
  CancellationRequest,
  DiscountRequest,
  OrderDetail,
  OrderListItem,
  OrderListResponse,
  OrderPermissions,
  Payment,
  PaymentApproval,
  PaymentListItem,
  PaymentListResponse,
  PaymentMethod,
  RegisterPaymentResponse,
} from '@credenciador/shared';
import { emitir } from './barramento';
import {
  acharUsuario,
  agora,
  combina,
  dentroDoPeriodo,
  documentoMascarado,
  ErroLocal,
  exigirUsuario,
  invalido,
  naoEncontrado,
  novoId,
  pagoDoPedido,
  paginar,
  refPessoa,
  refProduto,
  rotuloItens,
  totalPago,
  type Rota,
} from './base';
import { lerBanco, mutar, type BancoLocal, type PedidoLocal } from './db';
import { recalcularMarcos } from './rotas-evento';

/** Pedidos, pagamentos e aprovações. */

const PERMISSOES_TUDO: OrderPermissions = {
  canEditItems: true,
  canRequestDiscount: true,
  canClose: true,
  canDiscard: true,
  canRegisterPayment: true,
  canRequestCancellation: true,
  canChangeSeller: true,
  canMarkContractSigned: true,
  canEditPartner: true,
  canEditSecondSeat: true,
  canEditPrices: true,
  canRenewFormLink: true,
  canCancelDirectly: true,
  canConfirmDownPayment: true,
  canDecidePayment: true,
};

/** Permissões conforme o estado do pedido (as regras de perfil não bloqueiam na vitrine). */
function permissoes(p: PedidoLocal): OrderPermissions {
  const aberto = p.status === 'OPEN';
  const vivo = p.status !== 'CANCELED';
  const pago = p.status === 'PAID' || p.status === 'CONTRACT_SIGNED';
  return {
    ...PERMISSOES_TUDO,
    canEditItems: aberto,
    canRequestDiscount: aberto,
    canClose: aberto,
    canDiscard: aberto,
    canRegisterPayment: vivo && !pago,
    canRequestCancellation: pago,
    canMarkContractSigned: p.status === 'PAID',
    canEditPartner: aberto || p.status === 'CLOSED' || p.status === 'FORM_FILLED',
    canEditSecondSeat: aberto || p.status === 'CLOSED',
    canEditPrices: aberto || p.status === 'CLOSED' || p.status === 'FORM_FILLED',
    canRenewFormLink: ['CLOSED', 'FORM_FILLED', 'PAID'].includes(p.status),
    canCancelDirectly: aberto,
    canConfirmDownPayment: p.status === 'CLOSED' || p.status === 'FORM_FILLED',
    canDecidePayment: p.status === 'PAYMENT_REVIEW',
  };
}

function paraPagamento(b: BancoLocal, pagamentoId: string): Payment {
  const p = b.pagamentos.find((x) => x.id === pagamentoId)!;
  const quem = acharUsuario(b, p.registeredBy);
  const conferiu = p.reconciliation === 'CHECKED' ? quem : undefined;
  return {
    id: p.id,
    orderId: p.orderId,
    method: p.method,
    amountCents: p.amountCents,
    installments: p.installments ?? 1,
    acquirer: null,
    transactionId: null,
    payerName: null,
    payerDocumentMasked: null,
    receiptUrl: p.receiptFileId ? `/api/v1/files/${p.receiptFileId}` : '',
    receiptMimeType: 'image/jpeg',
    registeredBy: { id: quem?.id ?? novoId(), displayName: quem?.displayName ?? 'Equipe' },
    duplicateConfirmed: false,
    reconciliation: p.reconciliation,
    reconciledBy: conferiu ? { id: conferiu.id, displayName: conferiu.displayName } : null,
    reconciledAt: p.reconciliation === 'CHECKED' ? p.registeredAt : null,
    reconciliationNote: p.note,
    rejectedAt: null,
    createdAt: p.registeredAt,
  };
}

function paraItemLista(b: BancoLocal, p: PedidoLocal): OrderListItem {
  const c = b.clientes.find((x) => x.id === p.customerId);
  const ingresso = b.ingressos.find((t) => t.customerId === p.customerId);
  const categoria = ingresso ? b.categorias.find((x) => x.id === ingresso.categoryId) : undefined;
  return {
    id: p.id,
    number: p.number,
    status: p.status,
    channel: p.channel,
    customer: {
      id: c?.id ?? novoId(),
      name: c?.name ?? 'Participante',
      firstName: (c?.name ?? 'Participante').split(' ')[0]!,
      company: c?.company ?? null,
      category: categoria?.name ?? null,
      tier: categoria?.tier ?? null,
      phone: c?.phone ?? null,
    },
    seller: refPessoa(acharUsuario(b, p.sellerId)),
    itemsLabel: rotuloItens(b, p),
    products: p.items.map((i) => refProduto(b, i.productId)),
    totalCents: p.totalCents,
    paidCents: pagoDoPedido(b, p.id),
    createdAt: p.createdAt,
    closedAt: p.closedAt,
    formFilledAt: p.formFilledAt,
    paidAt: p.paidAt,
    includesPartner: p.partnerName !== null,
    includesSecondSeat: p.secondSeatName !== null,
  };
}

function paraDesconto(b: BancoLocal, aprovacaoId: string): DiscountRequest {
  const a = b.aprovacoes.find((x) => x.id === aprovacaoId)!;
  const pedido = b.pedidos.find((p) => p.id === a.orderId)!;
  const bruto = pedido.items.reduce((s, i) => s + i.unitCents * i.quantity, 0);
  const bps = a.basisPoints ?? 0;
  return {
    id: a.id,
    orderId: a.orderId,
    orderNumber: pedido.number,
    percentBps: bps,
    reason: a.reason,
    status: a.status,
    fromCents: bruto,
    toCents: Math.round(bruto * (1 - bps / 10_000)),
    requestedBy: refPessoa(acharUsuario(b, a.requestedBy)) ?? { id: novoId(), displayName: 'Equipe' },
    decidedBy: refPessoa(acharUsuario(b, a.decidedBy)),
    decidedAt: a.decidedAt,
    decisionNote: null,
    createdAt: a.createdAt,
  };
}

function paraCancelamento(b: BancoLocal, aprovacaoId: string): CancellationRequest {
  const a = b.aprovacoes.find((x) => x.id === aprovacaoId)!;
  const pedido = b.pedidos.find((p) => p.id === a.orderId)!;
  return {
    id: a.id,
    orderId: a.orderId,
    orderNumber: pedido.number,
    kind: 'TOTAL',
    reason: a.reason,
    refundCents: pedido.totalCents,
    status: a.status,
    requestedBy: refPessoa(acharUsuario(b, a.requestedBy)) ?? { id: novoId(), displayName: 'Equipe' },
    decidedBy: refPessoa(acharUsuario(b, a.decidedBy)),
    decidedAt: a.decidedAt,
    decisionNote: null,
    refundReceiptUrl: null,
    createdAt: a.createdAt,
  };
}

function paraAprovacaoPagamento(b: BancoLocal, aprovacaoId: string): PaymentApproval {
  const a = b.aprovacoes.find((x) => x.id === aprovacaoId)!;
  const pedido = b.pedidos.find((p) => p.id === a.orderId)!;
  const pagamentos = b.pagamentos.filter((p) => p.orderId === a.orderId);
  return {
    id: a.id,
    orderId: a.orderId,
    orderNumber: pedido.number,
    status: a.status,
    amountCents: pagamentos.reduce((s, p) => s + p.amountCents, 0),
    payments: pagamentos.map((p) => paraPagamento(b, p.id)),
    requestedBy: refPessoa(acharUsuario(b, a.requestedBy)) ?? { id: novoId(), displayName: 'Equipe' },
    decidedBy: refPessoa(acharUsuario(b, a.decidedBy)),
    decidedAt: a.decidedAt,
    decisionNote: null,
    downPayment: null,
    createdAt: a.createdAt,
  };
}

export function fichaPedido(b: BancoLocal, orderId: string): OrderDetail {
  const p = b.pedidos.find((x) => x.id === orderId);
  if (!p) throw naoEncontrado('Pedido');
  const base = paraItemLista(b, p);
  const subtotal = p.items.reduce((s, i) => s + i.unitCents * i.quantity, 0);
  const pago = pagoDoPedido(b, p.id);
  const descontos = b.aprovacoes.filter((a) => a.kind === 'DISCOUNT' && a.orderId === p.id);
  const cancelamentos = b.aprovacoes.filter((a) => a.kind === 'CANCELLATION' && a.orderId === p.id);
  const aprovPagamento = b.aprovacoes.find((a) => a.kind === 'PAYMENT' && a.orderId === p.id);
  const criador = acharUsuario(b, p.sellerId) ?? b.usuarios[0]!;
  const aprovadoDesconto = descontos.find((a) => a.status === 'APPROVED');

  return {
    ...base,
    eventId: b.evento.id,
    ticketId: b.ingressos.find((t) => t.customerId === p.customerId)?.id ?? null,
    createdBy: { id: criador.id, displayName: criador.displayName },
    items: p.items.map((i) => ({
      id: i.productId,
      product: refProduto(b, i.productId),
      condition: i.unitCents === b.produtos.find((x) => x.id === i.productId)?.cashPriceCents ? 'CASH' : 'INSTALLMENTS',
      unitPriceCents: i.unitCents,
      negotiated: p.discountBasisPoints > 0,
    })),
    subtotalCents: subtotal,
    partnerSurchargeCents: 0,
    secondSeatSurchargeCents: 0,
    secondSeatAvailable: p.items.some(
      (i) => b.produtos.find((x) => x.id === i.productId)?.secondSeatEnabled === true,
    ),
    partner: p.partnerName
      ? {
          fullName: p.partnerName,
          documentMasked: '•••.•••.•••-••',
          jobTitle: 'Sócio',
          email: '',
          phone: '',
          customerId: null,
        }
      : null,
    discountBps: p.discountBasisPoints,
    discountApprovedBy: aprovadoDesconto ? refPessoa(acharUsuario(b, aprovadoDesconto.decidedBy)) : null,
    refundedCents: p.refundedCents,
    balanceCents: Math.max(0, p.totalCents - pago),
    contractSignedAt: p.status === 'CONTRACT_SIGNED' ? p.paidAt : null,
    canceledAt: p.canceledAt,
    cancelReason: cancelamentos.find((a) => a.status === 'APPROVED')?.reason ?? null,
    formUrl: p.formToken ? `${window.location.origin}/formulario#${p.formToken}` : null,
    formExpiresAt: null,
    formPending: p.status === 'CLOSED' && p.formFilledAt === null,
    payments: b.pagamentos.filter((x) => x.orderId === p.id).map((x) => paraPagamento(b, x.id)),
    discountRequests: descontos.map((a) => paraDesconto(b, a.id)),
    cancellationRequests: cancelamentos.map((a) => paraCancelamento(b, a.id)),
    paymentApproval: aprovPagamento ? paraAprovacaoPagamento(b, aprovPagamento.id) : null,
    balancePlan: null,
    permissions: permissoes(p),
  };
}

function avisarPedido(b: BancoLocal, p: PedidoLocal): void {
  const c = b.clientes.find((x) => x.id === p.customerId);
  emitir('pedido:atualizado', {
    orderId: p.id,
    number: p.number,
    status: p.status,
    sellerId: p.sellerId,
    customerId: p.customerId,
    customerName: c?.name ?? 'Participante',
    totalCents: p.totalCents,
    updatedAt: agora(),
  });
}

function marcarPago(b: BancoLocal, p: PedidoLocal): void {
  p.status = 'PAID';
  p.paidAt = agora();
  const vendedor = acharUsuario(b, p.sellerId);
  const rotulo = rotuloItens(b, p);
  emitir('venda:paga', {
    orderId: p.id,
    number: p.number,
    sellerId: p.sellerId,
    sellerDisplayName: vendedor?.displayName ?? null,
    sellerPhotoUrl: vendedor?.photoUrl ?? null,
    productLabel: rotulo,
    totalCents: p.totalCents,
    paidAt: p.paidAt,
    text: vendedor ? `Nova venda de ${rotulo} com a tag de ${vendedor.displayName}` : `Nova venda de ${rotulo} no caixa`,
  });
  const aviso = {
    id: novoId(),
    kind: 'SALE' as const,
    title: null,
    body: vendedor ? `Nova venda de ${rotulo} com a tag de ${vendedor.displayName}` : `Nova venda de ${rotulo} no caixa`,
    author: null,
    sentAt: agora(),
    read: false,
    metadata: { orderId: p.id },
    targetUserIds: [],
  };
  b.avisos.unshift(aviso);
  const { targetUserIds: _alvo, ...semAlvo } = aviso;
  emitir('aviso:novo', { notice: semAlvo });
  recalcularMarcos(b);
  emitir('meta:atualizada', { paidCents: totalPago(b), updatedAt: agora() });
}

export const rotasVendas: Rota[] = [
  [
    'GET',
    '/orders',
    (ctx): OrderListResponse => {
      const b = lerBanco();
      const eu = exigirUsuario();
      const escopo = ctx.query['scope'] ?? 'MINE';
      const estado = ctx.query['status'];
      const termo = ctx.query['q'];
      const period = ctx.query['period'];

      let pedidos = b.pedidos.slice();
      if (escopo === 'MINE') pedidos = pedidos.filter((p) => p.sellerId === eu.id);
      if (escopo === 'CASHIER_QUEUE')
        pedidos = pedidos.filter((p) => ['CLOSED', 'FORM_FILLED', 'PAYMENT_REVIEW'].includes(p.status));
      if (estado) pedidos = pedidos.filter((p) => p.status === estado);
      if (ctx.query['customerId']) pedidos = pedidos.filter((p) => p.customerId === ctx.query['customerId']);
      if (ctx.query['sellerId']) pedidos = pedidos.filter((p) => p.sellerId === ctx.query['sellerId']);
      pedidos = pedidos.filter((p) => dentroDoPeriodo(b, p.closedAt ?? p.createdAt, period));
      if (termo) {
        pedidos = pedidos.filter((p) => {
          const c = b.clientes.find((x) => x.id === p.customerId);
          return combina(c?.name, termo) || String(p.number).includes(termo);
        });
      }
      pedidos.sort((a, c) => c.createdAt.localeCompare(a.createdAt));

      const fila = b.pedidos.filter((p) => ['CLOSED', 'FORM_FILLED', 'PAYMENT_REVIEW'].includes(p.status));
      const porProduto = new Map<string, { count: number; total: number; pago: number }>();
      for (const p of pedidos) {
        for (const i of p.items) {
          const atual = porProduto.get(i.productId) ?? { count: 0, total: 0, pago: 0 };
          atual.count += i.quantity;
          atual.total += i.unitCents * i.quantity;
          if (p.status === 'PAID' || p.status === 'CONTRACT_SIGNED') atual.pago += i.unitCents * i.quantity;
          porProduto.set(i.productId, atual);
        }
      }

      return {
        ...paginar(
          pedidos.map((p) => paraItemLista(b, p)),
          ctx.query,
        ),
        queueCount: fila.length,
        queueCents: fila.reduce((s, p) => s + p.totalCents, 0),
        productTotals: [...porProduto.entries()].map(([productId, v]) => ({
          product: refProduto(b, productId),
          count: v.count,
          totalCents: v.total,
          paidCents: v.pago,
        })),
        totalCents: pedidos.reduce((s, p) => s + p.totalCents, 0),
      };
    },
  ],
  ['GET', '/orders/:id', (ctx) => fichaPedido(lerBanco(), ctx.params['id']!)],

  [
    'POST',
    '/orders',
    (ctx): OrderDetail => {
      const eu = exigirUsuario();
      const corpo = (ctx.body ?? {}) as {
        customerId?: string;
        newCustomer?: { name?: string; document?: string; phone?: string | null };
        items?: { productId: string; condition: 'CASH' | 'INSTALLMENTS'; unitPriceCents?: number }[];
        direct?: boolean;
        manual?: boolean;
        sellerId?: string | null;
      };
      if (!corpo.items || corpo.items.length === 0) throw invalido('Escolha ao menos um produto', 'items');
      return mutar((b) => {
        let customerId = corpo.customerId ?? null;
        if (!customerId && corpo.newCustomer?.name) {
          customerId = novoId();
          b.clientes.push({
            id: customerId,
            name: corpo.newCustomer.name,
            document: corpo.newCustomer.document ?? null,
            email: null,
            phone: corpo.newCustomer.phone ?? null,
            phoneOriginal: corpo.newCustomer.phone ?? null,
            phoneUpdatedAt: null,
            phoneUpdatedBy: null,
            company: null,
            role: null,
            revenue: null,
            employees: null,
            cnpj: null,
            needsReview: false,
            createdAt: agora(),
          });
        }
        if (!customerId) throw invalido('Escolha o participante ou cadastre um novo', 'customerId');

        // Bloqueio do segundo vendedor: um participante não pode ter duas negociações abertas.
        const emAberto = b.pedidos.find(
          (p) => p.customerId === customerId && p.status === 'OPEN' && p.sellerId !== eu.id,
        );
        if (emAberto)
          throw new ErroLocal(409, 'PRODUCT_ALREADY_CLAIMED', 'Este participante já está em negociação com outra pessoa.');

        const itens = corpo.items!.map((i) => {
          const produto = b.produtos.find((x) => x.id === i.productId);
          if (!produto) throw naoEncontrado('Produto');
          const unit =
            i.unitPriceCents ??
            (i.condition === 'CASH' ? produto.cashPriceCents : (produto.installmentPriceCents ?? produto.cashPriceCents));
          return { productId: i.productId, quantity: 1, unitCents: unit };
        });
        const total = itens.reduce((s, i) => s + i.unitCents * i.quantity, 0);
        const novo: PedidoLocal = {
          id: novoId(),
          number: b.proximoPedido++,
          status: corpo.manual ? 'CLOSED' : 'OPEN',
          channel: corpo.direct || corpo.manual ? 'CASHIER' : 'SELLER',
          customerId,
          sellerId: corpo.manual ? (corpo.sellerId ?? null) : eu.id,
          items: itens,
          discountBasisPoints: 0,
          totalCents: total,
          refundedCents: 0,
          partnerName: null,
          secondSeatName: null,
          formToken: `tok${novoId().replace(/-/g, '').slice(0, 20)}`,
          formFilledAt: null,
          createdAt: agora(),
          closedAt: corpo.manual ? agora() : null,
          paidAt: null,
          canceledAt: null,
        };
        b.pedidos.unshift(novo);
        avisarPedido(b, novo);
        return fichaPedido(b, novo.id);
      });
    },
  ],

  [
    'PUT',
    '/orders/:id/items',
    (ctx): OrderDetail => {
      exigirUsuario();
      const corpo = (ctx.body ?? {}) as {
        items?: { productId: string; condition: 'CASH' | 'INSTALLMENTS'; unitPriceCents?: number }[];
      };
      if (!corpo.items || corpo.items.length === 0) throw invalido('Escolha ao menos um produto', 'items');
      return mutar((b) => {
        const p = b.pedidos.find((x) => x.id === ctx.params['id']);
        if (!p) throw naoEncontrado('Pedido');
        if (p.status !== 'OPEN') throw new ErroLocal(409, 'ORDER_INVALID_STATE', 'Só pedido aberto pode ser alterado.');
        p.items = corpo.items!.map((i) => {
          const produto = b.produtos.find((x) => x.id === i.productId);
          if (!produto) throw naoEncontrado('Produto');
          const unit =
            i.unitPriceCents ??
            (i.condition === 'CASH' ? produto.cashPriceCents : (produto.installmentPriceCents ?? produto.cashPriceCents));
          return { productId: i.productId, quantity: 1, unitCents: unit };
        });
        p.discountBasisPoints = 0;
        p.totalCents = p.items.reduce((s, i) => s + i.unitCents * i.quantity, 0);
        avisarPedido(b, p);
        return fichaPedido(b, p.id);
      });
    },
  ],

  [
    'POST',
    '/orders/:id/close',
    (ctx): OrderDetail =>
      mutar((b) => {
        exigirUsuario();
        const p = b.pedidos.find((x) => x.id === ctx.params['id']);
        if (!p) throw naoEncontrado('Pedido');
        if (p.status !== 'OPEN') throw new ErroLocal(409, 'ORDER_INVALID_STATE', 'Este pedido já foi fechado.');
        if (b.aprovacoes.some((a) => a.orderId === p.id && a.kind === 'DISCOUNT' && a.status === 'PENDING'))
          throw new ErroLocal(409, 'DISCOUNT_PENDING', 'Há um desconto aguardando aprovação.');
        p.status = 'CLOSED';
        p.closedAt = agora();
        avisarPedido(b, p);
        return fichaPedido(b, p.id);
      }),
  ],

  [
    'POST',
    '/orders/:id/discard',
    (ctx): OrderDetail =>
      mutar((b) => {
        exigirUsuario();
        const p = b.pedidos.find((x) => x.id === ctx.params['id']);
        if (!p) throw naoEncontrado('Pedido');
        if (p.status !== 'OPEN') throw new ErroLocal(409, 'ORDER_INVALID_STATE', 'Só pedido aberto pode ser descartado.');
        p.status = 'CANCELED';
        p.canceledAt = agora();
        avisarPedido(b, p);
        return fichaPedido(b, p.id);
      }),
  ],

  [
    'POST',
    '/orders/:id/contract-signed',
    (ctx): OrderDetail =>
      mutar((b) => {
        exigirUsuario();
        const p = b.pedidos.find((x) => x.id === ctx.params['id']);
        if (!p) throw naoEncontrado('Pedido');
        if (p.status !== 'PAID') throw new ErroLocal(409, 'ORDER_INVALID_STATE', 'O pedido precisa estar pago.');
        p.status = 'CONTRACT_SIGNED';
        avisarPedido(b, p);
        return fichaPedido(b, p.id);
      }),
  ],

  [
    'PATCH',
    '/orders/:id/seller',
    (ctx): OrderDetail => {
      exigirUsuario();
      const { sellerId, reason } = (ctx.body ?? {}) as { sellerId?: string | null; reason?: string };
      if (!reason || reason.trim().length < 3) throw invalido('Informe o motivo da troca', 'reason');
      return mutar((b) => {
        const p = b.pedidos.find((x) => x.id === ctx.params['id']);
        if (!p) throw naoEncontrado('Pedido');
        p.sellerId = sellerId ?? null;
        avisarPedido(b, p);
        return fichaPedido(b, p.id);
      });
    },
  ],

  [
    'PUT',
    '/orders/:id/prices',
    (ctx): OrderDetail => {
      exigirUsuario();
      const corpo = (ctx.body ?? {}) as { items?: { id: string; unitPriceCents: number }[]; reason?: string };
      if (!corpo.reason || corpo.reason.trim().length < 3) throw invalido('Informe o motivo', 'reason');
      return mutar((b) => {
        const p = b.pedidos.find((x) => x.id === ctx.params['id']);
        if (!p) throw naoEncontrado('Pedido');
        for (const alvo of corpo.items ?? []) {
          const item = p.items.find((i) => i.productId === alvo.id);
          if (item) item.unitCents = alvo.unitPriceCents;
        }
        p.totalCents = p.items.reduce((s, i) => s + i.unitCents * i.quantity, 0);
        avisarPedido(b, p);
        return fichaPedido(b, p.id);
      });
    },
  ],

  [
    'PUT',
    '/orders/:id/partner',
    (ctx): OrderDetail => {
      exigirUsuario();
      const { includesPartner } = (ctx.body ?? {}) as { includesPartner?: boolean };
      return mutar((b) => {
        const p = b.pedidos.find((x) => x.id === ctx.params['id']);
        if (!p) throw naoEncontrado('Pedido');
        p.partnerName = includesPartner ? 'Sócio convidado' : null;
        return fichaPedido(b, p.id);
      });
    },
  ],

  [
    'PUT',
    '/orders/:id/second-seat',
    (ctx): OrderDetail => {
      exigirUsuario();
      const { includesSecondSeat } = (ctx.body ?? {}) as { includesSecondSeat?: boolean };
      return mutar((b) => {
        const p = b.pedidos.find((x) => x.id === ctx.params['id']);
        if (!p) throw naoEncontrado('Pedido');
        p.secondSeatName = includesSecondSeat ? 'Segunda cadeira' : null;
        return fichaPedido(b, p.id);
      });
    },
  ],

  [
    'POST',
    '/orders/:id/form-link/renew',
    (ctx): OrderDetail =>
      mutar((b) => {
        exigirUsuario();
        const p = b.pedidos.find((x) => x.id === ctx.params['id']);
        if (!p) throw naoEncontrado('Pedido');
        p.formToken = `tok${novoId().replace(/-/g, '').slice(0, 20)}`;
        return fichaPedido(b, p.id);
      }),
  ],

  // ── Pagamentos ────────────────────────────────────────────────────────────
  [
    'POST',
    '/orders/:id/payments',
    (ctx): RegisterPaymentResponse => {
      const eu = exigirUsuario();
      const corpo = (ctx.body ?? {}) as {
        method?: PaymentMethod;
        amountCents?: number;
        installments?: number;
        receiptFileId?: string;
      };
      if (!corpo.method) throw invalido('Escolha a forma de pagamento', 'method');
      if (!corpo.amountCents) throw invalido('Informe o valor', 'amountCents');
      if (!corpo.receiptFileId) throw new ErroLocal(422, 'RECEIPT_REQUIRED', 'Anexe o comprovante.');
      return mutar((b) => {
        const p = b.pedidos.find((x) => x.id === ctx.params['id']);
        if (!p) throw naoEncontrado('Pedido');
        const pagamento = {
          id: novoId(),
          orderId: p.id,
          method: corpo.method!,
          amountCents: corpo.amountCents!,
          installments: corpo.installments ?? 1,
          receiptFileId: corpo.receiptFileId!,
          reconciliation: 'REGISTERED' as const,
          registeredBy: eu.id,
          registeredAt: agora(),
          note: null,
        };
        b.pagamentos.unshift(pagamento);
        const pago = pagoDoPedido(b, p.id);
        const quitou = pago >= p.totalCents;
        if (quitou) marcarPago(b, p);
        avisarPedido(b, p);
        return {
          payment: paraPagamento(b, pagamento.id),
          order: {
            id: p.id,
            number: p.number,
            status: p.status,
            totalCents: p.totalCents,
            paidCents: pago,
            sentToReview: false,
            downPayment: !quitou,
          },
          replayed: false,
        };
      });
    },
  ],

  [
    'POST',
    '/orders/:id/down-payment',
    (ctx): OrderDetail =>
      mutar((b) => {
        exigirUsuario();
        const p = b.pedidos.find((x) => x.id === ctx.params['id']);
        if (!p) throw naoEncontrado('Pedido');
        marcarPago(b, p);
        avisarPedido(b, p);
        return fichaPedido(b, p.id);
      }),
  ],

  [
    'GET',
    '/payments',
    (ctx): PaymentListResponse => {
      const b = lerBanco();
      exigirUsuario();
      const conciliacao = ctx.query['reconciliation'];
      const metodo = ctx.query['method'];
      const termo = ctx.query['search'];
      const itens: PaymentListItem[] = b.pagamentos
        .filter((p) => !conciliacao || p.reconciliation === conciliacao)
        .filter((p) => !metodo || p.method === metodo)
        .filter((p) => dentroDoPeriodo(b, p.registeredAt, ctx.query['period']))
        .map((p) => {
          const pedido = b.pedidos.find((x) => x.id === p.orderId)!;
          const cliente = b.clientes.find((c) => c.id === pedido.customerId);
          return {
            ...paraPagamento(b, p.id),
            order: {
              id: pedido.id,
              number: pedido.number,
              status: pedido.status,
              customerName: cliente?.name ?? 'Participante',
              sellerDisplayName: acharUsuario(b, pedido.sellerId)?.displayName ?? null,
              totalCents: pedido.totalCents,
            },
          };
        })
        .filter((p) => combina(p.order.customerName, termo) || String(p.order.number).includes(termo ?? ''));

      const comSaldo = b.pedidos.filter(
        (p) => p.status !== 'CANCELED' && pagoDoPedido(b, p.id) > 0 && pagoDoPedido(b, p.id) < p.totalCents,
      );
      return {
        ...paginar(itens, ctx.query),
        totals: {
          amountCents: itens.reduce((s, p) => s + p.amountCents, 0),
          registeredCount: b.pagamentos.filter((p) => p.reconciliation === 'REGISTERED').length,
          checkedCount: b.pagamentos.filter((p) => p.reconciliation === 'CHECKED').length,
          divergentCount: b.pagamentos.filter((p) => p.reconciliation === 'DIVERGENT').length,
          balanceReceivableCents: comSaldo.reduce((s, p) => s + (p.totalCents - pagoDoPedido(b, p.id)), 0),
          balanceReceivableOrders: comSaldo.length,
        },
      };
    },
  ],

  [
    'POST',
    '/payments/:id/reconcile',
    (ctx): Payment => {
      exigirUsuario();
      const { status, note } = (ctx.body ?? {}) as { status?: 'CHECKED' | 'DIVERGENT'; note?: string };
      if (!status) throw invalido('Escolha o resultado da conferência', 'status');
      return mutar((b) => {
        const p = b.pagamentos.find((x) => x.id === ctx.params['id']);
        if (!p) throw naoEncontrado('Pagamento');
        p.reconciliation = status;
        p.note = note ?? null;
        return paraPagamento(b, p.id);
      });
    },
  ],

  // ── Aprovações ────────────────────────────────────────────────────────────
  [
    'GET',
    '/approvals',
    (ctx): ApprovalListResponse => {
      const b = lerBanco();
      const eu = exigirUsuario();
      const estado = ctx.query['status'] ?? 'PENDING';
      const tipo = ctx.query['kind'];
      const lista = b.aprovacoes
        .filter((a) => (estado === 'PENDING' ? a.status === 'PENDING' : a.status !== 'PENDING'))
        .filter((a) => !tipo || a.kind === tipo)
        .sort((a, c) => c.createdAt.localeCompare(a.createdAt));

      const itens: ApprovalItem[] = lista.map((a) => {
        const pedido = b.pedidos.find((p) => p.id === a.orderId)!;
        const contexto = {
          id: pedido.id,
          number: pedido.number,
          customerName: b.clientes.find((c) => c.id === pedido.customerId)?.name ?? 'Participante',
          itemsLabel: rotuloItens(b, pedido),
          sellerDisplayName: acharUsuario(b, pedido.sellerId)?.displayName ?? null,
          totalCents: pedido.totalCents,
        };
        if (a.kind === 'DISCOUNT') return { kind: 'DISCOUNT', request: paraDesconto(b, a.id), order: contexto };
        if (a.kind === 'CANCELLATION')
          return { kind: 'CANCELLATION', request: paraCancelamento(b, a.id), order: contexto };
        return { kind: 'PAYMENT', request: paraAprovacaoPagamento(b, a.id), order: contexto };
      });

      return {
        items: itens,
        teamLabel: eu.teamName,
        pendingCount: b.aprovacoes.filter((a) => a.status === 'PENDING').length,
      };
    },
  ],

  [
    'POST',
    '/orders/:id/discount-requests',
    (ctx): DiscountRequest => {
      const eu = exigirUsuario();
      const { percentBps, reason } = (ctx.body ?? {}) as { percentBps?: number; reason?: string };
      if (!percentBps) throw invalido('Informe o desconto', 'percentBps');
      if (!reason || reason.trim().length < 3) throw invalido('Informe o motivo', 'reason');
      return mutar((b) => {
        const p = b.pedidos.find((x) => x.id === ctx.params['id']);
        if (!p) throw naoEncontrado('Pedido');
        if (b.aprovacoes.some((a) => a.orderId === p.id && a.kind === 'DISCOUNT' && a.status === 'PENDING'))
          throw new ErroLocal(409, 'APPROVAL_PENDING', 'Já existe um desconto aguardando aprovação.');
        const a = {
          id: novoId(),
          kind: 'DISCOUNT' as const,
          orderId: p.id,
          requestedBy: eu.id,
          status: 'PENDING' as const,
          basisPoints: percentBps,
          reason: reason.trim(),
          decidedBy: null,
          decidedAt: null,
          createdAt: agora(),
        };
        b.aprovacoes.unshift(a);
        emitir('aprovacao:nova', {
          kind: 'DISCOUNT',
          id: a.id,
          orderId: p.id,
          orderNumber: p.number,
          requestedByDisplayName: eu.displayName,
          text: `${eu.displayName} pediu ${percentBps / 100}% no pedido ${p.number}`,
        });
        return paraDesconto(b, a.id);
      });
    },
  ],

  [
    'POST',
    '/orders/:id/cancellation-requests',
    (ctx): CancellationRequest => {
      const eu = exigirUsuario();
      const { reason } = (ctx.body ?? {}) as { reason?: string };
      if (!reason || reason.trim().length < 3) throw invalido('Informe o motivo', 'reason');
      return mutar((b) => {
        const p = b.pedidos.find((x) => x.id === ctx.params['id']);
        if (!p) throw naoEncontrado('Pedido');
        const a = {
          id: novoId(),
          kind: 'CANCELLATION' as const,
          orderId: p.id,
          requestedBy: eu.id,
          status: 'PENDING' as const,
          basisPoints: null,
          reason: reason.trim(),
          decidedBy: null,
          decidedAt: null,
          createdAt: agora(),
        };
        b.aprovacoes.unshift(a);
        emitir('aprovacao:nova', {
          kind: 'CANCELLATION',
          id: a.id,
          orderId: p.id,
          orderNumber: p.number,
          requestedByDisplayName: eu.displayName,
          text: `${eu.displayName} pediu cancelamento do pedido ${p.number}`,
        });
        return paraCancelamento(b, a.id);
      });
    },
  ],

  [
    'POST',
    '/approvals/discounts/:id/decision',
    (ctx): DiscountRequest => {
      const eu = exigirUsuario();
      const { approve } = (ctx.body ?? {}) as { approve?: boolean; note?: string };
      return mutar((b) => {
        const a = b.aprovacoes.find((x) => x.id === ctx.params['id'] && x.kind === 'DISCOUNT');
        if (!a) throw naoEncontrado('Pedido de desconto');
        if (a.status !== 'PENDING') throw new ErroLocal(409, 'APPROVAL_ALREADY_DECIDED', 'Já decidido.');
        if (a.requestedBy === eu.id)
          throw new ErroLocal(422, 'SELF_APPROVAL_FORBIDDEN', 'Você não pode aprovar o seu próprio pedido.');
        a.status = approve ? 'APPROVED' : 'REJECTED';
        a.decidedBy = eu.id;
        a.decidedAt = agora();
        const p = b.pedidos.find((x) => x.id === a.orderId)!;
        if (approve && a.basisPoints) {
          p.discountBasisPoints = a.basisPoints;
          const bruto = p.items.reduce((s, i) => s + i.unitCents * i.quantity, 0);
          p.totalCents = Math.round(bruto * (1 - a.basisPoints / 10_000));
        }
        emitir('aprovacao:decidida', {
          kind: 'DISCOUNT',
          id: a.id,
          orderId: p.id,
          approved: Boolean(approve),
          text: approve ? `Desconto aprovado no pedido ${p.number}` : `Desconto recusado no pedido ${p.number}`,
        });
        return paraDesconto(b, a.id);
      });
    },
  ],

  [
    'POST',
    '/approvals/cancellations/:id/decision',
    (ctx): CancellationRequest => {
      const eu = exigirUsuario();
      const { approve } = (ctx.body ?? {}) as { approve?: boolean; note?: string };
      return mutar((b) => {
        const a = b.aprovacoes.find((x) => x.id === ctx.params['id'] && x.kind === 'CANCELLATION');
        if (!a) throw naoEncontrado('Pedido de cancelamento');
        if (a.status !== 'PENDING') throw new ErroLocal(409, 'APPROVAL_ALREADY_DECIDED', 'Já decidido.');
        a.status = approve ? 'APPROVED' : 'REJECTED';
        a.decidedBy = eu.id;
        a.decidedAt = agora();
        const p = b.pedidos.find((x) => x.id === a.orderId)!;
        if (approve) {
          p.refundedCents = p.totalCents;
          p.status = 'CANCELED';
          p.canceledAt = agora();
          recalcularMarcos(b);
          emitir('meta:atualizada', { paidCents: totalPago(b), updatedAt: agora() });
        }
        emitir('aprovacao:decidida', {
          kind: 'CANCELLATION',
          id: a.id,
          orderId: p.id,
          approved: Boolean(approve),
          text: approve ? `Cancelamento aprovado no pedido ${p.number}` : `Cancelamento recusado no pedido ${p.number}`,
        });
        return paraCancelamento(b, a.id);
      });
    },
  ],

  [
    'POST',
    '/approvals/payments/:id/decision',
    (ctx): PaymentApproval => {
      const eu = exigirUsuario();
      const { approve } = (ctx.body ?? {}) as { approve?: boolean; note?: string };
      return mutar((b) => {
        const a = b.aprovacoes.find((x) => x.id === ctx.params['id'] && x.kind === 'PAYMENT');
        if (!a) throw naoEncontrado('Aprovação de pagamento');
        if (a.status !== 'PENDING') throw new ErroLocal(409, 'APPROVAL_ALREADY_DECIDED', 'Já decidido.');
        a.status = approve ? 'APPROVED' : 'REJECTED';
        a.decidedBy = eu.id;
        a.decidedAt = agora();
        const p = b.pedidos.find((x) => x.id === a.orderId)!;
        if (approve) marcarPago(b, p);
        emitir('aprovacao:decidida', {
          kind: 'PAYMENT',
          id: a.id,
          orderId: p.id,
          approved: Boolean(approve),
          text: approve ? `Pagamento aprovado no pedido ${p.number}` : `Pagamento recusado no pedido ${p.number}`,
        });
        return paraAprovacaoPagamento(b, a.id);
      });
    },
  ],

  ...(['discount-requests', 'cancellation-requests'] as const).map(
    (recurso): Rota => [
      'POST',
      `/${recurso}/:id/withdraw`,
      (ctx) => {
        exigirUsuario();
        return mutar((b) => {
          const a = b.aprovacoes.find((x) => x.id === ctx.params['id']);
          if (!a) throw naoEncontrado('Solicitação');
          a.status = 'WITHDRAWN';
          return a.kind === 'DISCOUNT' ? paraDesconto(b, a.id) : paraCancelamento(b, a.id);
        });
      },
    ],
  ),

  [
    'POST',
    '/cancellation-requests/:id/refund-receipt',
    (ctx): CancellationRequest => {
      exigirUsuario();
      return mutar((b) => {
        const a = b.aprovacoes.find((x) => x.id === ctx.params['id']);
        if (!a) throw naoEncontrado('Solicitação');
        return paraCancelamento(b, a.id);
      });
    },
  ],

  // ── Dados de contrato (formas exatas de contracts.ts) ─────────────────────
  [
    'GET',
    '/orders/:id/contract-data',
    (ctx): ContractData => {
      const b = lerBanco();
      exigirUsuario();
      const p = b.pedidos.find((x) => x.id === ctx.params['id']);
      if (!p) throw naoEncontrado('Pedido');
      const c = b.clientes.find((x) => x.id === p.customerId);
      return {
        orderId: p.id,
        orderNumber: p.number,
        submittedAt: p.formFilledAt ?? p.createdAt,
        updatedAt: p.formFilledAt ?? p.createdAt,
        company: {
          legalName: c?.company ?? 'Empresa',
          documentMasked: documentoMascarado(c?.cnpj ?? null),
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
        representative: {
          fullName: c?.name ?? 'Participante',
          documentMasked: documentoMascarado(c?.document ?? null),
          jobTitle: c?.role ?? 'Representante',
          email: c?.email ?? '',
          phone: c?.phone ?? '',
        },
        partner: p.partnerName
          ? {
              fullName: p.partnerName,
              documentMasked: '•••.•••.•••-••',
              jobTitle: 'Sócio',
              email: '',
              phone: '',
            }
          : null,
        includesSecondSeat: p.secondSeatName !== null,
      };
    },
  ],
  [
    'POST',
    '/orders/:id/contract-data/reveal',
    (ctx): ContractDataDocuments => {
      const b = lerBanco();
      exigirUsuario();
      const p = b.pedidos.find((x) => x.id === ctx.params['id']);
      if (!p) throw naoEncontrado('Pedido');
      const c = b.clientes.find((x) => x.id === p.customerId);
      return {
        companyDocument: c?.cnpj ?? '',
        representativeDocument: c?.document ?? null,
        partnerDocument: null,
      };
    },
  ],
];
