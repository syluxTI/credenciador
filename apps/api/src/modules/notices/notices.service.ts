import { Injectable } from '@nestjs/common';
import {
  buildPaginated,
  fileUrl,
  type ListNoticesQuery,
  type MarkNoticesReadRequest,
  type NoticeItem,
  type NoticeListResponse,
} from '@credenciador/shared';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';

type NoticeWithAuthor = Prisma.NoticeGetPayload<{
  include: { author: { select: { id: true; displayName: true; photoFileId: true } } };
}>;

const AUTHOR_SELECT = { id: true, displayName: true, photoFileId: true } as const;

export function stringMetadata(value: Prisma.JsonValue): Record<string, string> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, item]): [string, string][] =>
      typeof item === 'string' || typeof item === 'number' ? [[key, String(item)]] : [],
    ),
  );
}

/** Avisos destinados à pessoa: pessoais (ela é alvo), de perfil (tem um dos perfis) ou da equipe toda (sem alvos nem perfis). */
export function visibleTo(user: Pick<AuthUser, 'id' | 'roles'>): Prisma.NoticeWhereInput {
  return {
    sentAt: { not: null },
    canceledAt: null,
    OR: [
      { targetUserIds: { has: user.id } },
      { audienceRoles: { isEmpty: true }, targetUserIds: { isEmpty: true } },
      { audienceRoles: { hasSome: [...user.roles] } },
    ],
  };
}

@Injectable()
export class NoticesService {
  constructor(private readonly prisma: PrismaService) {}

  async unreadCount(user: AuthUser): Promise<number> {
    return this.prisma.notice.count({
      where: { AND: [visibleTo(user), { reads: { none: { userId: user.id } } }] },
    });
  }

  async list(user: AuthUser, query: ListNoticesQuery): Promise<NoticeListResponse> {
    const where: Prisma.NoticeWhereInput = {
      AND: [visibleTo(user), ...(query.kind ? [{ kind: query.kind }] : [])],
    };
    const [rows, total, unreadCount] = await Promise.all([
      this.prisma.notice.findMany({
        where,
        orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: { author: { select: AUTHOR_SELECT } },
      }),
      this.prisma.notice.count({ where }),
      this.unreadCount(user),
    ]);
    const reads = await this.prisma.noticeRead.findMany({
      where: { userId: user.id, noticeId: { in: rows.map((row) => row.id) } },
      select: { noticeId: true },
    });
    const readIds = new Set(reads.map((read) => read.noticeId));
    return {
      ...buildPaginated(
        rows.map((row) => this.toItem(row, readIds.has(row.id))),
        total,
        query.page,
        query.pageSize,
      ),
      unreadCount,
    };
  }

  /** Marca como lidos só avisos que a pessoa pode ver (sem IDOR). Idempotente. */
  async markRead(user: AuthUser, input: MarkNoticesReadRequest): Promise<number> {
    const rows = await this.prisma.notice.findMany({
      where: {
        AND: [
          visibleTo(user),
          { reads: { none: { userId: user.id } } },
          ...(input.all === true ? [] : [{ id: { in: input.ids ?? [] } }]),
        ],
      },
      select: { id: true },
    });
    if (rows.length > 0) {
      await this.prisma.noticeRead.createMany({
        data: rows.map((row) => ({ noticeId: row.id, userId: user.id })),
        skipDuplicates: true,
      });
    }
    return this.unreadCount(user);
  }

  toItem(row: NoticeWithAuthor, read: boolean): NoticeItem {
    return {
      id: row.id,
      kind: row.kind,
      title: row.title,
      body: row.body,
      author: row.author
        ? {
            id: row.author.id,
            displayName: row.author.displayName,
            photoUrl: row.author.photoFileId ? fileUrl(row.author.photoFileId) : null,
          }
        : null,
      sentAt: (row.sentAt ?? row.createdAt).toISOString(),
      read,
      metadata: Object.fromEntries(Object.entries(stringMetadata(row.metadata)).filter(([key]) => key !== 'url')),
    };
  }
}
