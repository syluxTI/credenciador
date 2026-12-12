import { Injectable } from '@nestjs/common';
import {
  buildPaginated,
  createStaffUserRequestSchema,
  deriveDisplayName,
  fileUrl,
  normalizeKey,
  onlyDigits,
  ROLE_LABELS,
  ROLES,
  USER_BATCH_MAX_ROWS,
  type AccessDay,
  type AccessDayListResponse,
  type BatchCreateUsersResponse,
  type CreateStaffUserRequest,
  type CreateStaffUserResponse,
  type InviteLink,
  type LeaderListResponse,
  type ListUsersQuery,
  type Role,
  type StaffUser,
  type StaffUserDetail,
  type UpdateStaffUserRequest,
  type UserListResponse,
} from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { RealtimeService } from '../../core/realtime/realtime.service.js';
import { Prisma, type AccessMessageStatus, type User } from '../../generated/prisma/client.js';
import { type DbClient, PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { AuthService } from '../auth/auth.service.js';
import { InviteService } from '../auth/invite.service.js';
import { SessionService } from '../auth/session.service.js';
import { readSpreadsheet } from '../imports/spreadsheet-reader.js';

/** Chave do bloqueio consultivo que serializa mudanças capazes de reduzir o número de administradores. */
const ADMIN_GUARD_LOCK = 'mirante:users:admin-guard';

type UserRow = User & {
  leader: { id: string; displayName: string; photoFileId: string | null } | null;
  invites: { expiresAt: Date }[];
  accessMessages: { status: AccessMessageStatus; createdAt: Date; finishedAt: Date | null; error: string | null }[];
};

const INCLUDE = (now: Date) =>
  ({
    leader: { select: { id: true, displayName: true, photoFileId: true } },
    invites: {
      where: { usedAt: null, revokedAt: null, expiresAt: { gt: now } },
      select: { expiresAt: true },
      orderBy: { expiresAt: 'desc' },
      take: 1,
    },
    accessMessages: {
      select: { status: true, createdAt: true, finishedAt: true, error: true },
      orderBy: { createdAt: 'desc' },
      take: 1,
    },
  }) satisfies Prisma.UserInclude;

export function toStaffUser(user: UserRow): StaffUser {
  return {
    id: user.id,
    roles: user.roles,
    status: user.status,
    name: user.name,
    displayName: user.displayName,
    cpf: user.cpf,
    whatsapp: user.whatsapp,
    email: user.email,
    photoUrl: user.photoFileId ? fileUrl(user.photoFileId) : null,
    teamName: user.teamName,
    leader: user.leader
      ? {
          id: user.leader.id,
          displayName: user.leader.displayName,
          photoUrl: user.leader.photoFileId ? fileUrl(user.leader.photoFileId) : null,
        }
      : null,
    pendingInviteExpiresAt: user.invites[0]?.expiresAt.toISOString() ?? null,
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    lastAccessMessage: user.accessMessages[0]
      ? {
          status: user.accessMessages[0].status,
          at: (user.accessMessages[0].finishedAt ?? user.accessMessages[0].createdAt).toISOString(),
          error: user.accessMessages[0].error,
        }
      : null,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

const actorOf = (actor: AuthUser) => ({ userId: actor.id, roles: actor.roles, label: actor.name });

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sessions: SessionService,
    private readonly auth: AuthService,
    private readonly invites: InviteService,
    private readonly realtime: RealtimeService,
  ) {}

  // ── Consulta ──────────────────────────────────────────────────────────────

  async list(query: ListUsersQuery): Promise<UserListResponse> {
    const search = query.search?.trim();
    const digits = search ? onlyDigits(search) : '';
    const where: Prisma.UserWhereInput = {
      ...(query.role ? { roles: { has: query.role } } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.teamName ? { teamName: { equals: query.teamName, mode: 'insensitive' } } : {}),
      ...(query.leaderId ? { leaderId: query.leaderId } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { displayName: { contains: search, mode: 'insensitive' } },
              ...(digits.length >= 3
                ? [{ cpf: { startsWith: digits } }, { whatsapp: { contains: digits } }]
                : []),
            ],
          }
        : {}),
    };
    const direction = query.direction;
    const orderBy: Prisma.UserOrderByWithRelationInput[] =
      query.sort === 'lastLoginAt'
        ? [{ lastLoginAt: { sort: direction, nulls: 'last' } }, { id: 'asc' }]
        : [{ [query.sort]: direction }, { id: 'asc' }];
    const [total, rows, grouped] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        orderBy,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: INCLUDE(new Date()),
      }),
      this.prisma.user.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);
    const count = (status: User['status']): number => grouped.find((g) => g.status === status)?._count._all ?? 0;
    return {
      ...buildPaginated(rows.map(toStaffUser), total, query.page, query.pageSize),
      counts: {
        active: count('ACTIVE'),
        invited: count('INVITED'),
        blocked: count('BLOCKED'),
        deactivated: count('DEACTIVATED'),
      },
    };
  }

  async leaders(): Promise<LeaderListResponse> {
    const rows = await this.prisma.user.findMany({
      where: { roles: { has: 'LEADER' }, status: { in: ['ACTIVE', 'INVITED'] } },
      orderBy: { displayName: 'asc' },
      select: { id: true, displayName: true, photoFileId: true },
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        displayName: row.displayName,
        photoUrl: row.photoFileId ? fileUrl(row.photoFileId) : null,
      })),
    };
  }

  async get(id: string): Promise<StaffUserDetail> {
    const user = await this.load(id);
    const [accessDays, checkins, paid] = await Promise.all([
      this.accessDayList(id),
      this.prisma.ticketValidation.count({ where: { validatedById: id, outcome: 'APPROVED' } }),
      this.prisma.order.aggregate({
        where: { sellerId: id, status: { in: ['PAID', 'CONTRACT_SIGNED'] } },
        _count: { _all: true },
        _sum: { totalCents: true, refundedCents: true },
      }),
    ]);
    return {
      ...toStaffUser(user),
      accessDays,
      stats: {
        checkins,
        paidOrders: paid._count._all,
        paidCents: (paid._sum.totalCents ?? 0) - (paid._sum.refundedCents ?? 0),
      },
    };
  }

  async accessDays(id: string): Promise<AccessDayListResponse> {
    await this.load(id);
    return { items: await this.accessDayList(id) };
  }

  private async accessDayList(userId: string): Promise<AccessDay[]> {
    const rows = await this.prisma.staffAccessDay.findMany({ where: { userId }, orderBy: { day: 'desc' } });
    return rows.map((row) => ({
      day: row.day.toISOString().slice(0, 10),
      firstSeenAt: row.firstSeenAt.toISOString(),
      lastSeenAt: row.lastSeenAt.toISOString(),
      device: row.device,
    }));
  }

  // ── Cadastro ──────────────────────────────────────────────────────────────

  async create(input: CreateStaffUserRequest, actor: AuthUser, request: Request): Promise<CreateStaffUserResponse> {
    try {
      const { created, invite } = await this.prisma.$transaction(async (tx) => {
        await this.assertUnique(input, null, tx);
        await this.assertLeader(input.leaderId ?? null, null, tx);
        const row = await tx.user.create({
          data: {
            roles: input.roles,
            status: 'INVITED',
            name: input.name,
            displayName: input.displayName ?? deriveDisplayName(input.name),
            cpf: input.cpf,
            whatsapp: input.whatsapp,
            email: input.email ?? null,
            teamName: input.teamName ?? null,
            leaderId: input.leaderId ?? null,
            createdById: actor.id,
          },
        });
        const issued = await this.invites.issue(row, actor.id, tx);
        await this.audit.record(
          {
            action: 'user.created',
            outcome: 'SUCCESS',
            actor: actorOf(actor),
            entityType: 'user',
            entityId: row.id,
            metadata: { roles: row.roles, teamName: row.teamName },
            request,
          },
          tx,
        );
        await this.audit.record(
          {
            action: 'user.invited',
            outcome: 'SUCCESS',
            actor: actorOf(actor),
            entityType: 'user',
            entityId: row.id,
            metadata: { expiresAt: issued.expiresAt.toISOString() },
            request,
          },
          tx,
        );
        return { created: row, invite: issued };
      });
      return { user: await this.present(created.id), invite: this.toInviteLink(invite) };
    } catch (error) {
      this.rethrowUnique(error);
      throw error;
    }
  }

  async batch(file: Buffer, fileName: string, actor: AuthUser, request: Request): Promise<BatchCreateUsersResponse> {
    const sheet = await readSpreadsheet(file, fileName);
    const [header, ...rows] = sheet.rows;
    if (!header) throw new AppException('VALIDATION_ERROR', 422, 'A planilha está vazia.');
    if (rows.length > USER_BATCH_MAX_ROWS) {
      throw new AppException('VALIDATION_ERROR', 422, `A planilha tem mais de ${USER_BATCH_MAX_ROWS} linhas. Divida em partes.`);
    }
    const column = (name: string): number => header.cells.findIndex((cell) => normalizeKey(cell) === name);
    const index = { nome: column('nome'), cpf: column('cpf'), whatsapp: column('whatsapp'), perfil: column('perfil'), time: column('time'), email: column('email') };
    if (index.nome < 0 || index.cpf < 0 || index.whatsapp < 0 || index.perfil < 0) {
      throw new AppException('VALIDATION_ERROR', 422, 'Cabeçalhos esperados: Nome, CPF, WhatsApp, Perfil e Time (e-mail opcional).');
    }
    const result: BatchCreateUsersResponse = { created: 0, skipped: 0, errors: [], users: [] };
    for (const row of rows) {
      const cell = (i: number): string => (i >= 0 ? (row.cells[i] ?? '').trim() : '');
      const parsedRoles = this.parseRoles(cell(index.perfil));
      const parsed = createStaffUserRequestSchema.safeParse({
        name: cell(index.nome),
        cpf: cell(index.cpf),
        whatsapp: cell(index.whatsapp),
        email: cell(index.email) || null,
        roles: parsedRoles,
        teamName: cell(index.time) || null,
      });
      if (!parsed.success) {
        result.errors.push({ rowNumber: row.rowNumber, message: parsed.error.issues[0]?.message ?? 'Linha inválida' });
        continue;
      }
      try {
        const created = await this.prisma.$transaction(async (tx) => {
          const existing = await tx.user.findUnique({ where: { cpf: parsed.data.cpf }, select: { id: true } });
          if (existing) return null;
          await this.assertUnique(parsed.data, null, tx);
          // O time do líder é definido por leaderId: a coluna Time precisa casar com um líder cadastrado.
          let leaderId: string | null = null;
          if (parsed.data.teamName && !parsed.data.roles.includes('LEADER')) {
            leaderId = await this.findLeaderByTeam(parsed.data.teamName, tx);
            if (!leaderId) {
              throw new AppException('VALIDATION_ERROR', 422, `Não há líder cadastrado para o time "${parsed.data.teamName}". Cadastre o líder antes.`);
            }
          }
          return tx.user.create({
            data: {
              roles: parsed.data.roles,
              status: 'INVITED',
              name: parsed.data.name,
              displayName: deriveDisplayName(parsed.data.name),
              cpf: parsed.data.cpf,
              whatsapp: parsed.data.whatsapp,
              email: parsed.data.email ?? null,
              teamName: parsed.data.teamName ?? null,
              leaderId,
              createdById: actor.id,
            },
          });
        });
        if (!created) result.skipped += 1;
        else {
          result.created += 1;
          result.users.push(await this.present(created.id));
        }
      } catch (error) {
        const message = error instanceof AppException ? error.message : 'Não foi possível cadastrar esta linha.';
        result.errors.push({ rowNumber: row.rowNumber, message });
      }
    }
    await this.audit.record({
      action: 'user.batch_imported',
      outcome: 'SUCCESS',
      actor: actorOf(actor),
      entityType: 'user',
      metadata: { created: result.created, skipped: result.skipped, errors: result.errors.length },
      request,
    });
    return result;
  }

  /** Líder ativo cujo nome do time ou nome de exibição casa com o texto (sem acento e caixa; aceita o prefixo "Time"). */
  private async findLeaderByTeam(text: string, tx: DbClient): Promise<string | null> {
    const wanted = normalizeKey(text).replace(/^time /, '');
    const leaders = await tx.user.findMany({
      where: { roles: { has: 'LEADER' }, status: { not: 'DEACTIVATED' } },
      select: { id: true, name: true, displayName: true, teamName: true },
    });
    const keys = (l: (typeof leaders)[number]) =>
      [l.teamName, l.displayName, l.name].filter((v): v is string => Boolean(v)).map((v) => normalizeKey(v).replace(/^time /, ''));
    return leaders.find((l) => keys(l).includes(wanted))?.id ?? null;
  }

  private parseRoles(text: string): Role[] {
    const found = new Set<Role>();
    for (const part of text.split(/[,;/|]|\se\s/i)) {
      const key = normalizeKey(part);
      if (!key) continue;
      const role = ROLES.find((r) => normalizeKey(r) === key || normalizeKey(ROLE_LABELS[r]) === key || normalizeKey(`${ROLE_LABELS[r]}es`) === key || normalizeKey(`${ROLE_LABELS[r]}s`) === key);
      if (role) found.add(role);
    }
    return [...found];
  }

  // ── Edição ────────────────────────────────────────────────────────────────

  async update(id: string, input: UpdateStaffUserRequest, actor: AuthUser, request: Request): Promise<StaffUser> {
    try {
      const rolesChanged = await this.prisma.$transaction(async (tx) => {
        await this.lockAdmins(tx);
        const current = await this.loadRaw(id, tx);
        const losingAdmin =
          input.roles !== undefined && current.roles.includes('ADMIN') && !input.roles.includes('ADMIN');
        if (losingAdmin) {
          if (current.id === actor.id) throw this.selfForbidden('Você não pode tirar o seu próprio perfil de admin.');
          await this.assertNotLastAdmin(current, tx);
        }
        await this.assertUnique(input, current.id, tx);
        if (input.leaderId !== undefined) await this.assertLeader(input.leaderId, current.id, tx);
        const updated = await tx.user.update({
          where: { id },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
            ...(input.cpf !== undefined ? { cpf: input.cpf } : {}),
            ...(input.whatsapp !== undefined ? { whatsapp: input.whatsapp } : {}),
            ...(input.email !== undefined ? { email: input.email } : {}),
            ...(input.roles !== undefined ? { roles: input.roles } : {}),
            ...(input.teamName !== undefined ? { teamName: input.teamName } : {}),
            ...(input.leaderId !== undefined ? { leaderId: input.leaderId } : {}),
          },
        });
        const changed = (['name', 'displayName', 'cpf', 'whatsapp', 'email', 'roles', 'teamName', 'leaderId'] as const).filter(
          (key) => JSON.stringify(updated[key]) !== JSON.stringify(current[key]),
        );
        await this.audit.record(
          {
            action: 'user.updated',
            outcome: 'SUCCESS',
            actor: actorOf(actor),
            entityType: 'user',
            entityId: id,
            // Só os nomes dos campos (documento e contato nunca vão para a trilha).
            metadata: {
              fields: changed,
              ...(changed.includes('roles') ? { rolesFrom: current.roles, rolesTo: updated.roles } : {}),
            },
            request,
          },
          tx,
        );
        return changed.includes('roles');
      });
      // As permissões valem já (os perfis são lidos a cada requisição); o SSE reconecta com os perfis novos.
      if (rolesChanged) this.realtime.closeUser(id);
      return this.present(id);
    } catch (error) {
      this.rethrowUnique(error);
      throw error;
    }
  }

  // ── Convite ───────────────────────────────────────────────────────────────

  /** Gera (ou reenvia) o convite: o anterior é revogado. O token aparece só nesta resposta. */
  async invite(id: string, actor: AuthUser, request: Request): Promise<InviteLink> {
    const issued = await this.prisma.$transaction(async (tx) => {
      const user = await this.loadRaw(id, tx);
      const link = await this.invites.issue(user, actor.id, tx);
      await this.audit.record(
        {
          action: 'user.invited',
          outcome: 'SUCCESS',
          actor: actorOf(actor),
          entityType: 'user',
          entityId: id,
          metadata: { expiresAt: link.expiresAt.toISOString() },
          request,
        },
        tx,
      );
      return link;
    });
    await this.auth.clearLoginLocks(id);
    return this.toInviteLink(issued);
  }

  // ── Estado da pessoa ──────────────────────────────────────────────────────

  async block(id: string, actor: AuthUser, request: Request): Promise<StaffUser> {
    await this.restrict(id, 'BLOCKED', actor, request);
    this.realtime.endUserSessions(id, 'BLOCKED');
    return this.present(id);
  }

  async deactivate(id: string, actor: AuthUser, request: Request): Promise<StaffUser> {
    await this.restrict(id, 'DEACTIVATED', actor, request);
    this.realtime.endUserSessions(id, 'DEACTIVATED');
    return this.present(id);
  }

  /** Bloqueio/desativação: derruba as sessões e revoga convites abertos na MESMA transação. */
  private async restrict(id: string, status: 'BLOCKED' | 'DEACTIVATED', actor: AuthUser, request: Request): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.lockAdmins(tx);
      const current = await this.loadRaw(id, tx);
      if (current.id === actor.id) {
        throw this.selfForbidden(
          status === 'BLOCKED' ? 'Você não pode bloquear o seu próprio acesso.' : 'Você não pode desativar a sua própria conta.',
        );
      }
      if (current.status === status) throw new AppException('CONFLICT', 409, 'A pessoa já está neste estado.');
      await this.assertNotLastAdmin(current, tx);
      const now = new Date();
      await tx.user.update({
        where: { id },
        data:
          status === 'BLOCKED'
            ? { status, blockedAt: now, deactivatedAt: null }
            : { status, deactivatedAt: now, blockedAt: null },
      });
      await tx.staffInvite.updateMany({ where: { userId: id, usedAt: null, revokedAt: null }, data: { revokedAt: now } });
      await this.sessions.revokeAllForUser(id, status === 'BLOCKED' ? 'user_blocked' : 'user_deactivated', undefined, tx);
      await this.audit.record(
        {
          action: status === 'BLOCKED' ? 'user.blocked' : 'user.deactivated',
          outcome: 'SUCCESS',
          actor: actorOf(actor),
          entityType: 'user',
          entityId: id,
          metadata: { from: current.status },
          request,
        },
        tx,
      );
    });
  }

  async unblock(id: string, actor: AuthUser, request: Request): Promise<StaffUser> {
    await this.restore(id, 'BLOCKED', actor, request);
    return this.present(id);
  }

  async reactivate(id: string, actor: AuthUser, request: Request): Promise<StaffUser> {
    await this.restore(id, 'DEACTIVATED', actor, request);
    return this.present(id);
  }

  /** Volta a ACTIVE (ou INVITED, se a pessoa nunca criou senha). */
  private async restore(id: string, from: 'BLOCKED' | 'DEACTIVATED', actor: AuthUser, request: Request): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const current = await this.loadRaw(id, tx);
      if (current.status !== from) {
        throw new AppException('CONFLICT', 409, from === 'BLOCKED' ? 'A pessoa não está bloqueada.' : 'A pessoa não está desativada.');
      }
      // Prestador cadastrado sem perfil: o admin define o perfil antes de liberar (o banco também exige).
      if (current.roles.length === 0) {
        throw new AppException('CONFLICT', 409, 'Defina o perfil da pessoa antes de liberar o acesso.');
      }
      await tx.user.update({
        where: { id },
        data: {
          status: current.passwordHash ? 'ACTIVE' : 'INVITED',
          ...(from === 'BLOCKED' ? { blockedAt: null } : { deactivatedAt: null }),
        },
      });
      await this.audit.record(
        {
          action: from === 'BLOCKED' ? 'user.unblocked' : 'user.reactivated',
          outcome: 'SUCCESS',
          actor: actorOf(actor),
          entityType: 'user',
          entityId: id,
          request,
        },
        tx,
      );
    });
    await this.auth.clearLoginLocks(id);
  }

  // ── Apoio ─────────────────────────────────────────────────────────────────

  private toInviteLink(invite: { url: string; whatsappUrl: string | null; expiresAt: Date }): InviteLink {
    return { url: invite.url, whatsappUrl: invite.whatsappUrl, expiresAt: invite.expiresAt.toISOString() };
  }

  private async loadRaw(id: string, tx: DbClient = this.prisma): Promise<User> {
    const user = await tx.user.findUnique({ where: { id } });
    if (!user) throw new AppException('NOT_FOUND', 404, 'Pessoa não encontrada.');
    return user;
  }

  private async load(id: string): Promise<UserRow> {
    const user = await this.prisma.user.findUnique({ where: { id }, include: INCLUDE(new Date()) });
    if (!user) throw new AppException('NOT_FOUND', 404, 'Pessoa não encontrada.');
    return user;
  }

  private async present(id: string): Promise<StaffUser> {
    return toStaffUser(await this.load(id));
  }

  /** CPF, WhatsApp e e-mail únicos (mensagens por campo). */
  private async assertUnique(
    input: { cpf?: string; whatsapp?: string; email?: string | null },
    exceptId: string | null,
    tx: DbClient,
  ): Promise<void> {
    const except = exceptId ? { id: { not: exceptId } } : {};
    if (input.cpf !== undefined && (await tx.user.findFirst({ where: { cpf: input.cpf, ...except }, select: { id: true } }))) {
      throw new AppException('CPF_IN_USE', 409, 'Já existe uma pessoa com este CPF.');
    }
    if (input.whatsapp !== undefined && (await tx.user.findFirst({ where: { whatsapp: input.whatsapp, ...except }, select: { id: true } }))) {
      throw new AppException('WHATSAPP_IN_USE', 409, 'Já existe uma pessoa com este WhatsApp.');
    }
    if (input.email && (await tx.user.findFirst({ where: { email: input.email, ...except }, select: { id: true } }))) {
      throw new AppException('EMAIL_IN_USE', 409, 'Já existe uma pessoa com este e-mail.');
    }
  }

  /** O líder precisa existir e ter o perfil LEADER; ninguém lidera a si mesmo. */
  private async assertLeader(leaderId: string | null, selfId: string | null, tx: DbClient): Promise<void> {
    if (!leaderId) return;
    const invalid = (message: string): AppException =>
      new AppException('VALIDATION_ERROR', 422, 'Dados inválidos.', { details: [{ path: 'leaderId', message }] });
    if (leaderId === selfId) throw invalid('A pessoa não pode ser líder de si mesma');
    const leader = await tx.user.findUnique({ where: { id: leaderId }, select: { roles: true } });
    if (!leader?.roles.includes('LEADER')) throw invalid('Escolha uma pessoa com o perfil de líder');
  }

  private rethrowUnique(error: unknown): void {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') return;
    const target = JSON.stringify(error.meta?.['target'] ?? '');
    if (target.includes('cpf')) throw new AppException('CPF_IN_USE', 409, 'Já existe uma pessoa com este CPF.');
    if (target.includes('whatsapp')) throw new AppException('WHATSAPP_IN_USE', 409, 'Já existe uma pessoa com este WhatsApp.');
    throw new AppException('EMAIL_IN_USE', 409, 'Já existe uma pessoa com este e-mail.');
  }

  /** Serializa operações que podem reduzir administradores. */
  private async lockAdmins(tx: DbClient): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ADMIN_GUARD_LOCK}))`;
  }

  /** Impede tirar de cena o último admin ativo. */
  private async assertNotLastAdmin(target: User, tx: DbClient): Promise<void> {
    if (!target.roles.includes('ADMIN') || target.status !== 'ACTIVE') return;
    const others = await tx.user.count({ where: { roles: { has: 'ADMIN' }, status: 'ACTIVE', id: { not: target.id } } });
    if (others === 0) {
      throw new AppException('LAST_ADMIN', 409, 'Este é o último admin ativo. Cadastre outro antes de continuar.');
    }
  }

  private selfForbidden(message: string): AppException {
    return new AppException('SELF_ACTION_FORBIDDEN', 409, message);
  }
}
