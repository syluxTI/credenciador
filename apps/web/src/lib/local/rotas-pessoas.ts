import { isValidCnpj, onlyDigits } from '@credenciador/shared';
import type {
  AccessDay,
  CreateCustomerResponse,
  CustomerDetail,
  CustomerListItem,
  CustomerSearchResponse,
  CustomerSearchResult,
  CustomerTicket,
  DoorCustomerListResponse,
  DoorTicket,
  InviteLink,
  Negotiation,
  Paginated,
  ParticipantDetail,
  ParticipantListItem,
  ParticipantListResponse,
  RevealDocumentResponse,
  StaffUser,
  StaffUserDetail,
  StaffUserRef,
  UserListResponse,
  ValidationListItem,
} from '@credenciador/shared';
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
  refEquipe,
  type Rota,
} from './base';
import { lerBanco, mutar, type BancoLocal, type ClienteLocal, type UsuarioLocal } from './db';
import { linkConviteLocal } from './rotas-acesso';

/** Participantes, fichas de cliente e cadastro da equipe. */

function tipoDocumento(doc: string | null): 'CPF' | 'CNPJ' {
  return doc && onlyDigits(doc).length === 14 ? 'CNPJ' : 'CPF';
}

function validacoesDoCliente(b: BancoLocal, customerId: string): ValidationListItem[] {
  const meus = b.ingressos.filter((t) => t.customerId === customerId).map((t) => t.id);
  return b.validacoes
    .filter((v) => v.ticketId && meus.includes(v.ticketId))
    .slice()
    .sort((a, c) => c.createdAt.localeCompare(a.createdAt))
    .map((v) => paraValidacao(b, v.id)!)
    .filter((v): v is ValidationListItem => v !== null);
}

export function paraValidacao(b: BancoLocal, id: string): ValidationListItem | null {
  const v = b.validacoes.find((x) => x.id === id);
  if (!v) return null;
  const ingresso = b.ingressos.find((t) => t.id === v.ticketId);
  const cliente = ingresso ? b.clientes.find((c) => c.id === ingresso.customerId) : undefined;
  const operador = acharUsuario(b, v.operatorId);
  const categoria = ingresso ? b.categorias.find((c) => c.id === ingresso.categoryId) : undefined;
  return {
    id: v.id,
    outcome: v.outcome,
    method: v.method,
    createdAt: v.createdAt,
    eventDay: v.eventDay,
    entryPoint: null,
    ticket: { id: ingresso?.id ?? v.ticketId ?? novoId(), category: categoria?.name ?? null },
    customer: {
      id: cliente?.id ?? novoId(),
      name: cliente?.name ?? v.customerName,
      documentMasked: documentoMascarado(cliente?.document ?? null),
      documentType: tipoDocumento(cliente?.document ?? null),
    },
    validatedBy: { id: operador?.id ?? novoId(), name: operador?.displayName ?? 'Equipe' },
  };
}

function ingressoDaPorta(b: BancoLocal, ticketId: string): DoorTicket {
  const t = b.ingressos.find((x) => x.id === ticketId)!;
  const categoria = b.categorias.find((c) => c.id === t.categoryId);
  const ultima = b.validacoes
    .filter((v) => v.ticketId === t.id && v.outcome === 'APPROVED')
    .sort((a, c) => c.createdAt.localeCompare(a.createdAt))[0];
  return {
    id: t.id,
    status: t.status,
    category: categoria?.name ?? null,
    categoryId: t.categoryId,
    area: null,
    source: t.source,
    externalTicketId: t.code,
    externalOrderId: null,
    holderName: b.clientes.find((c) => c.id === t.customerId)?.name ?? null,
    validatedAt: ultima?.createdAt ?? null,
    validatedByName: ultima ? (acharUsuario(b, ultima.operatorId)?.displayName ?? null) : null,
  };
}

function resultadoBusca(b: BancoLocal, cliente: ClienteLocal): CustomerSearchResult {
  return {
    id: cliente.id,
    name: cliente.name,
    documentMasked: documentoMascarado(cliente.document),
    documentType: tipoDocumento(cliente.document),
    company: cliente.company,
    tickets: b.ingressos.filter((t) => t.customerId === cliente.id).map((t) => ingressoDaPorta(b, t.id)),
  };
}

function ingressoDoCliente(b: BancoLocal, ticketId: string): CustomerTicket {
  const t = b.ingressos.find((x) => x.id === ticketId)!;
  const categoria = b.categorias.find((c) => c.id === t.categoryId);
  const ultima = b.validacoes
    .filter((v) => v.ticketId === t.id && v.outcome === 'APPROVED')
    .sort((a, c) => c.createdAt.localeCompare(a.createdAt))[0];
  return {
    id: t.id,
    event: { id: b.evento.id, name: b.evento.name },
    status: t.status,
    source: t.source,
    category: categoria?.name ?? null,
    externalOrderId: null,
    externalTicketId: t.code,
    digitalIssuedAt: null,
    validatedAt: ultima?.createdAt ?? null,
    validatedByName: ultima ? (acharUsuario(b, ultima.operatorId)?.displayName ?? null) : null,
    revokedAt: t.status === 'REVOKED' ? t.createdAt : null,
    revokedReason: null,
    importId: null,
    createdAt: t.createdAt,
  };
}

function fichaCliente(b: BancoLocal, id: string): CustomerDetail {
  const c = b.clientes.find((x) => x.id === id);
  if (!c) throw naoEncontrado('Participante');
  return {
    id: c.id,
    name: c.name,
    nameMissing: c.name.trim() === '',
    documentMasked: documentoMascarado(c.document),
    documentType: tipoDocumento(c.document),
    email: c.email,
    phone: c.phone,
    phoneOriginal: c.phoneOriginal,
    company: c.company,
    jobTitle: c.role,
    revenueRange: c.revenue,
    employeeCount: c.employees,
    companyDocument: c.cnpj,
    needsReview: c.needsReview,
    reviewReason: c.needsReview ? 'Dados vindos de complemento: confirmar com a pessoa.' : null,
    enrichedAt: null,
    tickets: b.ingressos.filter((t) => t.customerId === c.id).map((t) => ingressoDoCliente(b, t.id)),
    validations: validacoesDoCliente(b, c.id),
    createdAt: c.createdAt,
    updatedAt: c.createdAt,
  };
}

/** Estado da negociação do participante: livre, em aberto, fechada ou paga. */
function negociacao(b: BancoLocal, customerId: string): Negotiation {
  const pedidos = b.pedidos
    .filter((p) => p.customerId === customerId && p.status !== 'CANCELED')
    .sort((a, c) => c.createdAt.localeCompare(a.createdAt));
  const pedido = pedidos[0];
  if (!pedido) return { state: 'FREE', sellerDisplayName: null, sellerId: null, orderId: null, orderNumber: null };
  const vendedor = acharUsuario(b, pedido.sellerId);
  const estado =
    pedido.status === 'PAID' || pedido.status === 'CONTRACT_SIGNED'
      ? 'PAID'
      : pedido.status === 'OPEN'
        ? 'OPEN'
        : 'CLOSED';
  return {
    state: estado,
    sellerDisplayName: vendedor?.displayName ?? null,
    sellerId: vendedor?.id ?? null,
    orderId: pedido.id,
    orderNumber: pedido.number,
  };
}

function fichaParticipante(b: BancoLocal, customerId: string): ParticipantDetail {
  const c = b.clientes.find((x) => x.id === customerId);
  if (!c) throw naoEncontrado('Participante');
  const ingresso = b.ingressos.find((t) => t.customerId === c.id);
  const categoria = ingresso ? b.categorias.find((x) => x.id === ingresso.categoryId) : undefined;
  const checkins = b.validacoes
    .filter((v) => v.ticketId && v.ticketId === ingresso?.id && v.outcome === 'APPROVED')
    .map((v) => v.eventDay);
  return {
    customerId: c.id,
    ticketId: ingresso?.id ?? null,
    name: c.name,
    documentMasked: documentoMascarado(c.document),
    documentType: tipoDocumento(c.document),
    category: categoria ? { id: categoria.id, name: categoria.name, tier: categoria.tier } : null,
    origin: ingresso?.origin ?? null,
    dataSource: c.needsReview ? 'TYPEFORM' : 'EDUZZ',
    activeSince: ingresso?.status === 'VALIDATED' ? ingresso.createdAt : null,
    checkinDays: [...new Set(checkins)],
    company: c.company,
    jobTitle: c.role,
    revenueRange: c.revenue,
    employeeCount: c.employees,
    companyDocument: c.cnpj,
    email: c.email,
    phone: c.phone,
    phoneOriginal: c.phoneOriginal,
    phoneChangedAt: c.phoneUpdatedAt,
    phoneChangedByDisplayName: c.phoneUpdatedBy
      ? (acharUsuario(b, c.phoneUpdatedBy)?.displayName ?? null)
      : null,
    negotiation: negociacao(b, c.id),
    orders: b.pedidos
      .filter((p) => p.customerId === c.id)
      .map((p) => ({
        id: p.id,
        number: p.number,
        status: p.status,
        sellerDisplayName: acharUsuario(b, p.sellerId)?.displayName ?? null,
        productNames: p.items.map((i) => b.produtos.find((x) => x.id === i.productId)?.name ?? 'Produto'),
        totalCents: p.totalCents,
        closedAt: p.closedAt,
      })),
  };
}

function paraEquipe(b: BancoLocal, u: UsuarioLocal): StaffUser {
  return {
    id: u.id,
    roles: u.roles,
    status: u.status,
    name: u.name,
    displayName: u.displayName,
    cpf: documentoMascarado(u.cpf),
    whatsapp: u.whatsapp,
    email: u.email,
    photoUrl: u.photoUrl,
    teamName: u.teamName,
    leader: refEquipe(acharUsuario(b, u.leaderId)),
    pendingInviteExpiresAt: u.status === 'INVITED' ? agora() : null,
    lastLoginAt: u.lastLoginAt,
    lastAccessMessage: null,
    createdAt: u.createdAt,
    updatedAt: u.createdAt,
  };
}

function diariasDe(b: BancoLocal, userId: string): AccessDay[] {
  return b.evento.days
    .filter((_, i) => i === 0 || userId.charCodeAt(5) % 2 === 0)
    .map((day) => ({
      day,
      firstSeenAt: `${day}T11:05:00.000Z`,
      lastSeenAt: `${day}T21:40:00.000Z`,
      device: 'Celular',
    }));
}

export const rotasPessoas: Rota[] = [
  // ── Participantes (balcão de vendas) ──────────────────────────────────────
  [
    'GET',
    '/participants',
    (ctx): ParticipantListResponse => {
      const b = lerBanco();
      exigirUsuario();
      const termo = ctx.query['q'];
      const escopo = ctx.query['scope'] ?? 'ACTIVE_TODAY';
      const categoria = ctx.query['categoryId'];
      const estado = ctx.query['negotiation'];

      let itens: ParticipantListItem[] = b.ingressos
        .filter((t) => escopo === 'ALL' || t.status === 'VALIDATED')
        .filter((t) => !categoria || t.categoryId === categoria)
        .map((t) => {
          const c = b.clientes.find((x) => x.id === t.customerId)!;
          const cat = b.categorias.find((x) => x.id === t.categoryId);
          return {
            customerId: c.id,
            ticketId: t.id,
            name: c.name,
            company: c.company,
            jobTitle: c.role,
            category: cat ? { id: cat.id, name: cat.name, tier: cat.tier } : null,
            origin: t.origin,
            activeSince: t.status === 'VALIDATED' ? t.createdAt : null,
            negotiation: negociacao(b, c.id),
          };
        })
        .filter((p) => combina(p.name, termo) || combina(p.company, termo));

      if (estado) itens = itens.filter((p) => p.negotiation.state === estado);
      itens.sort((a, c) => a.name.localeCompare(c.name, 'pt-BR'));

      return {
        ...paginar(itens, ctx.query),
        activeTodayCount: b.ingressos.filter((t) => t.status === 'VALIDATED').length,
        eventDay: hoje(),
      };
    },
  ],
  ['GET', '/participants/:id', (ctx) => fichaParticipante(lerBanco(), ctx.params['id']!)],
  [
    'PATCH',
    '/participants/:id/phone',
    (ctx): ParticipantDetail => {
      const eu = exigirUsuario();
      const { phone } = (ctx.body ?? {}) as { phone?: string };
      if (!phone) throw invalido('Informe o WhatsApp com DDD', 'phone');
      return mutar((b) => {
        const c = b.clientes.find((x) => x.id === ctx.params['id']);
        if (!c) throw naoEncontrado('Participante');
        if (c.phoneOriginal === null) c.phoneOriginal = c.phone;
        c.phone = phone;
        c.phoneUpdatedAt = agora();
        c.phoneUpdatedBy = eu.id;
        return fichaParticipante(b, c.id);
      });
    },
  ],
  [
    'POST',
    '/participants/:id/reveal-document',
    (ctx): RevealDocumentResponse => {
      const eu = exigirUsuario();
      return mutar((b) => {
        const c = b.clientes.find((x) => x.id === ctx.params['id']);
        if (!c) throw naoEncontrado('Participante');
        b.auditoria.unshift({
          id: novoId(),
          action: 'customer.document_revealed',
          actorId: eu.id,
          actorName: eu.displayName,
          outcome: 'SUCCESS',
          targetType: 'customer',
          targetId: c.id,
          metadata: {},
          createdAt: agora(),
        });
        return { document: c.document ?? '', documentType: tipoDocumento(c.document) };
      });
    },
  ],
  [
    'POST',
    '/participants/lookup-qr',
    (ctx): ParticipantDetail => {
      exigirUsuario();
      const { payload } = (ctx.body ?? {}) as { payload?: string };
      const b = lerBanco();
      const codigo = (payload ?? '').replace(/^CRD1:/, '').trim();
      const ingresso = b.ingressos.find((t) => t.code === codigo || t.id === codigo);
      if (!ingresso) throw naoEncontrado('Ingresso');
      return fichaParticipante(b, ingresso.customerId);
    },
  ],

  // ── Fichas de cliente (painel) ────────────────────────────────────────────
  [
    'GET',
    '/customers',
    (ctx): Paginated<CustomerListItem> => {
      const b = lerBanco();
      exigirUsuario();
      const termo = ctx.query['search'];
      const revisao = ctx.query['needsReview'];
      const itens: CustomerListItem[] = b.clientes
        .filter((c) => combina(c.name, termo) || combina(c.document, termo) || combina(c.email, termo))
        .filter((c) => revisao === undefined || c.needsReview === (revisao === 'true'))
        .map((c) => {
          const ingressos = b.ingressos.filter((t) => t.customerId === c.id);
          return {
            id: c.id,
            name: c.name,
            nameMissing: c.name.trim() === '',
            documentMasked: documentoMascarado(c.document),
            documentType: tipoDocumento(c.document),
            email: c.email,
            phone: c.phone,
            company: c.company,
            needsReview: c.needsReview,
            ticketCount: ingressos.length,
            validatedCount: ingressos.filter((t) => t.status === 'VALIDATED').length,
            pendingCount: ingressos.filter((t) => t.status === 'PENDING').length,
            revokedCount: ingressos.filter((t) => t.status === 'REVOKED').length,
            createdAt: c.createdAt,
          };
        })
        .sort((a, c) => a.name.localeCompare(c.name, 'pt-BR'));
      return paginar(itens, ctx.query);
    },
  ],
  ['GET', '/customers/:id', (ctx) => fichaCliente(lerBanco(), ctx.params['id']!)],
  [
    'PATCH',
    '/customers/:id',
    (ctx): CustomerDetail => {
      exigirUsuario();
      const corpo = (ctx.body ?? {}) as Record<string, string | boolean | null>;
      return mutar((b) => {
        const c = b.clientes.find((x) => x.id === ctx.params['id']);
        if (!c) throw naoEncontrado('Participante');
        if (typeof corpo['name'] === 'string') c.name = corpo['name'];
        if ('email' in corpo) c.email = (corpo['email'] as string | null) ?? null;
        if ('phone' in corpo) c.phone = (corpo['phone'] as string | null) ?? null;
        if ('company' in corpo) c.company = (corpo['company'] as string | null) ?? null;
        if ('jobTitle' in corpo) c.role = (corpo['jobTitle'] as string | null) ?? null;
        if ('revenueRange' in corpo) c.revenue = (corpo['revenueRange'] as string | null) ?? null;
        if ('employeeCount' in corpo) c.employees = (corpo['employeeCount'] as string | null) ?? null;
        if ('companyDocument' in corpo) {
          const cnpj = (corpo['companyDocument'] as string | null) ?? null;
          if (cnpj && !isValidCnpj(onlyDigits(cnpj))) throw invalido('CNPJ inválido', 'companyDocument');
          c.cnpj = cnpj;
        }
        if (corpo['needsReview'] === false) c.needsReview = false;
        return fichaCliente(b, c.id);
      });
    },
  ],
  [
    'POST',
    '/customers/:id/reveal-document',
    (ctx): RevealDocumentResponse => {
      const eu = exigirUsuario();
      return mutar((b) => {
        const c = b.clientes.find((x) => x.id === ctx.params['id']);
        if (!c) throw naoEncontrado('Participante');
        b.auditoria.unshift({
          id: novoId(),
          action: 'customer.document_revealed',
          actorId: eu.id,
          actorName: eu.displayName,
          outcome: 'SUCCESS',
          targetType: 'customer',
          targetId: c.id,
          metadata: {},
          createdAt: agora(),
        });
        return { document: c.document ?? '', documentType: tipoDocumento(c.document) };
      });
    },
  ],
  [
    'GET',
    '/customers/search',
    (ctx): CustomerSearchResponse => {
      const b = lerBanco();
      exigirUsuario();
      const termo = (ctx.query['q'] ?? '').trim();
      if (termo.length < 2) throw invalido('Digite ao menos 2 caracteres', 'q');
      const achados = b.clientes.filter(
        (c) => combina(c.name, termo) || combina(c.document, termo) || combina(c.phone, termo),
      );
      return { items: achados.slice(0, 20).map((c) => resultadoBusca(b, c)), truncated: achados.length > 20 };
    },
  ],
  [
    'GET',
    '/customers/door-list',
    (ctx): DoorCustomerListResponse => {
      const b = lerBanco();
      exigirUsuario();
      const termo = ctx.query['q'];
      const presenca = ctx.query['presence'] ?? 'ALL';
      const itens = b.clientes
        .filter((c) => combina(c.name, termo) || combina(c.document, termo))
        .filter((c) => {
          if (presenca === 'ALL') return true;
          const presente = b.ingressos.some((t) => t.customerId === c.id && t.status === 'VALIDATED');
          return presenca === 'PRESENT_TODAY' ? presente : !presente;
        })
        .sort((a, c) => a.name.localeCompare(c.name, 'pt-BR'))
        .map((c) => resultadoBusca(b, c));
      return paginar(itens, ctx.query);
    },
  ],
  [
    'GET',
    '/customers/participants',
    (ctx): Paginated<CustomerListItem> => {
      const b = lerBanco();
      exigirUsuario();
      const itens: CustomerListItem[] = b.clientes.map((c) => {
        const ingressos = b.ingressos.filter((t) => t.customerId === c.id);
        return {
          id: c.id,
          name: c.name,
          nameMissing: false,
          documentMasked: documentoMascarado(c.document),
          documentType: tipoDocumento(c.document),
          email: c.email,
          phone: c.phone,
          company: c.company,
          needsReview: c.needsReview,
          ticketCount: ingressos.length,
          validatedCount: ingressos.filter((t) => t.status === 'VALIDATED').length,
          pendingCount: ingressos.filter((t) => t.status === 'PENDING').length,
          revokedCount: ingressos.filter((t) => t.status === 'REVOKED').length,
          createdAt: c.createdAt,
        };
      });
      return paginar(itens, ctx.query);
    },
  ],
  [
    'POST',
    '/customers',
    (ctx): CreateCustomerResponse => {
      exigirUsuario();
      const corpo = (ctx.body ?? {}) as {
        name?: string;
        document?: string;
        email?: string | null;
        phone?: string | null;
        company?: string | null;
        jobTitle?: string | null;
        checkIn?: boolean;
      };
      if (!corpo.name) throw invalido('Informe o nome', 'name');
      if (!corpo.document) throw invalido('Informe o CPF', 'document');
      return mutar((b) => {
        const digitos = onlyDigits(corpo.document!);
        const existente = b.clientes.find((c) => c.document && onlyDigits(c.document) === digitos);
        const cliente =
          existente ??
          ({
            id: novoId(),
            name: corpo.name!,
            document: digitos,
            email: corpo.email ?? null,
            phone: corpo.phone ?? null,
            phoneOriginal: corpo.phone ?? null,
            phoneUpdatedAt: null,
            phoneUpdatedBy: null,
            company: corpo.company ?? null,
            role: corpo.jobTitle ?? null,
            revenue: null,
            employees: null,
            cnpj: null,
            needsReview: false,
            createdAt: agora(),
          } satisfies ClienteLocal);
        if (!existente) b.clientes.push(cliente);
        let ingresso = b.ingressos.find((t) => t.customerId === cliente.id);
        if (!ingresso) {
          ingresso = {
            id: novoId(),
            code: `HP${String(Date.now()).slice(-6)}`,
            customerId: cliente.id,
            categoryId: b.categorias[b.categorias.length - 1]!.id,
            status: corpo.checkIn === false ? 'PENDING' : 'VALIDATED',
            origin: 'COURTESY',
            source: 'MANUAL',
            createdAt: agora(),
          };
          b.ingressos.push(ingresso);
        }
        return {
          customerId: cliente.id,
          ticketId: ingresso.id,
          existingCustomer: Boolean(existente),
          checkedIn: ingresso.status === 'VALIDATED',
        };
      });
    },
  ],

  // ── Equipe ────────────────────────────────────────────────────────────────
  [
    'GET',
    '/users',
    (ctx): UserListResponse => {
      const b = lerBanco();
      exigirUsuario();
      const termo = ctx.query['search'];
      const perfil = ctx.query['role'];
      const estado = ctx.query['status'];
      const lider = ctx.query['leaderId'];
      const itens = b.usuarios
        .filter((u) => combina(u.name, termo) || combina(u.cpf, termo) || combina(u.whatsapp, termo))
        .filter((u) => !perfil || u.roles.includes(perfil as UsuarioLocal['roles'][number]))
        .filter((u) => !estado || u.status === estado)
        .filter((u) => !lider || u.leaderId === lider)
        .sort((a, c) => a.name.localeCompare(c.name, 'pt-BR'))
        .map((u) => paraEquipe(b, u));
      return {
        ...paginar(itens, ctx.query),
        counts: {
          active: b.usuarios.filter((u) => u.status === 'ACTIVE').length,
          invited: b.usuarios.filter((u) => u.status === 'INVITED').length,
          blocked: b.usuarios.filter((u) => u.status === 'BLOCKED').length,
          deactivated: b.usuarios.filter((u) => u.status === 'DEACTIVATED').length,
        },
      };
    },
  ],
  [
    'GET',
    '/users/leaders',
    (): { items: StaffUserRef[] } => {
      const b = lerBanco();
      exigirUsuario();
      return {
        items: b.usuarios
          .filter((u) => u.roles.includes('LEADER'))
          .map((u) => ({ id: u.id, displayName: u.displayName, photoUrl: u.photoUrl })),
      };
    },
  ],
  [
    'GET',
    '/users/access-messages',
    () => {
      exigirUsuario();
      return { queued: 0, sent: 0, failed: 0, items: [] };
    },
  ],
  [
    'GET',
    '/users/:id',
    (ctx): StaffUserDetail => {
      const b = lerBanco();
      exigirUsuario();
      const u = b.usuarios.find((x) => x.id === ctx.params['id']);
      if (!u) throw naoEncontrado('Pessoa');
      const pagos = b.pedidos.filter(
        (p) => p.sellerId === u.id && (p.status === 'PAID' || p.status === 'CONTRACT_SIGNED'),
      );
      return {
        ...paraEquipe(b, u),
        accessDays: diariasDe(b, u.id),
        stats: {
          checkins: b.validacoes.filter((v) => v.operatorId === u.id).length,
          paidOrders: pagos.length,
          paidCents: pagos.reduce((s, p) => s + p.totalCents - p.refundedCents, 0),
        },
      };
    },
  ],
  [
    'GET',
    '/users/:id/access-days',
    (ctx): { items: AccessDay[] } => {
      exigirUsuario();
      return { items: diariasDe(lerBanco(), ctx.params['id']!) };
    },
  ],
  [
    'POST',
    '/users',
    (ctx) => {
      exigirUsuario();
      const corpo = (ctx.body ?? {}) as {
        name?: string;
        displayName?: string;
        cpf?: string;
        whatsapp?: string;
        email?: string | null;
        roles?: UsuarioLocal['roles'];
        teamName?: string | null;
        leaderId?: string | null;
      };
      if (!corpo.name) throw invalido('Informe o nome', 'name');
      if (!corpo.cpf) throw invalido('Informe o CPF', 'cpf');
      if (!corpo.roles || corpo.roles.length === 0) throw invalido('Escolha ao menos um perfil', 'roles');
      return mutar((b) => {
        const digitos = onlyDigits(corpo.cpf!);
        if (b.usuarios.some((u) => u.cpf && onlyDigits(u.cpf) === digitos))
          throw new ErroLocal(409, 'CPF_IN_USE', 'Este CPF já está cadastrado.');
        const nova: UsuarioLocal = {
          id: novoId(),
          name: corpo.name!,
          displayName: corpo.displayName ?? corpo.name!.split(' ')[0]!,
          firstName: corpo.name!.split(' ')[0]!,
          roles: corpo.roles!,
          status: 'INVITED',
          cpf: digitos,
          whatsapp: corpo.whatsapp ?? null,
          email: corpo.email ?? null,
          leaderId: corpo.leaderId ?? null,
          teamName: corpo.teamName ?? null,
          photoUrl: null,
          senha: '',
          mustChangePassword: false,
          passwordChangedAt: null,
          lastLoginAt: null,
          createdAt: agora(),
          preferences: { notifyEachSale: true, notifyMilestone: true },
        };
        b.usuarios.push(nova);
        return { user: paraEquipe(b, nova), invite: linkConviteLocal() };
      });
    },
  ],
  [
    'PATCH',
    '/users/:id',
    (ctx): StaffUser => {
      exigirUsuario();
      const corpo = (ctx.body ?? {}) as Partial<UsuarioLocal>;
      return mutar((b) => {
        const u = b.usuarios.find((x) => x.id === ctx.params['id']);
        if (!u) throw naoEncontrado('Pessoa');
        Object.assign(u, corpo);
        return paraEquipe(b, u);
      });
    },
  ],
  [
    'POST',
    '/users/:id/invite',
    (): InviteLink => {
      exigirUsuario();
      return linkConviteLocal();
    },
  ],
  ...(
    [
      ['block', 'BLOCKED'],
      ['unblock', 'ACTIVE'],
      ['deactivate', 'DEACTIVATED'],
      ['reactivate', 'ACTIVE'],
    ] as const
  ).map(
    ([acao, estado]): Rota => [
      'POST',
      `/users/:id/${acao}`,
      (ctx): StaffUser => {
        const eu = exigirUsuario();
        return mutar((b) => {
          const u = b.usuarios.find((x) => x.id === ctx.params['id']);
          if (!u) throw naoEncontrado('Pessoa');
          if (u.id === eu.id)
            throw new ErroLocal(422, 'SELF_ACTION_FORBIDDEN', 'Você não pode fazer isso com o seu próprio acesso.');
          u.status = estado;
          return paraEquipe(b, u);
        });
      },
    ],
  ),
  [
    'POST',
    '/users/:id/access-message',
    () => {
      exigirUsuario();
      throw new ErroLocal(503, 'WHATSAPP_NOT_CONFIGURED', 'Envio por WhatsApp não funciona na vitrine local.');
    },
  ],
  [
    'POST',
    '/users/access-messages/bulk',
    () => {
      exigirUsuario();
      throw new ErroLocal(503, 'WHATSAPP_NOT_CONFIGURED', 'Envio por WhatsApp não funciona na vitrine local.');
    },
  ],
  ['POST', '/users/access-messages/cancel', () => ({ canceled: 0 })],
  [
    'POST',
    '/users/batch',
    () => {
      exigirUsuario();
      throw new ErroLocal(422, 'IMPORT_FILE_INVALID', 'Carga em lote não está disponível na vitrine local.');
    },
  ],
];

export { fichaCliente, fichaParticipante, negociacao, paraEquipe, resultadoBusca, tipoDocumento };
