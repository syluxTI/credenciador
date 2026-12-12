import { randomUUID } from 'node:crypto';
import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import {
  hasAnyRole,
  SSE_HEARTBEAT_SECONDS,
  SSE_PAYLOAD_SCHEMAS,
  type Role,
  type SseEventName,
  type SsePayloads,
} from '@credenciador/shared';
import { PrismaService } from '../../infra/prisma/prisma.service.js';

/** Quem recebe: todos, ou (união) pessoas com algum dos perfis e/ou os ids informados. */
export type RealtimeAudience = { all: true } | { roles?: readonly Role[]; userIds?: readonly string[] };

/** Destino de uma conexão SSE: recebe o texto já formatado e pode ser encerrado. */
export interface RealtimeSink {
  write(chunk: string): void;
  close(): void;
}

interface Connection {
  id: string;
  userId: string;
  sessionId: string;
  roles: readonly Role[];
  sink: RealtimeSink;
}

export interface RealtimeSubscriber {
  userId: string;
  sessionId: string;
  roles: readonly Role[];
  sink: RealtimeSink;
}

/** Quanto tempo entre as conferências de sessão das conexões abertas (revogada/expirada encerra o stream). */
const SESSION_CHECK_MS = 30_000;

/**
 * Tempo real por SSE (docs/mirante/README.md §6). Barramento em memória (1 réplica), sem replay: ao reconectar
 * a PWA invalida as consultas. O payload é validado pelo MESMO schema do contrato antes de sair.
 */
@Injectable()
export class RealtimeService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeService.name);
  private readonly connections = new Map<string, Connection>();
  private heartbeat: NodeJS.Timeout | undefined;
  private sessionCheck: NodeJS.Timeout | undefined;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    this.heartbeat = setInterval(() => this.broadcastRaw(': ping\n\n'), SSE_HEARTBEAT_SECONDS * 1000);
    this.sessionCheck = setInterval(() => {
      void this.dropInvalidSessions();
    }, SESSION_CHECK_MS);
    this.heartbeat.unref();
    this.sessionCheck.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.heartbeat);
    clearInterval(this.sessionCheck);
    this.closeAll();
  }

  /** Registra uma conexão. Devolve a função que a remove (chamar no fechamento do socket). */
  subscribe(subscriber: RealtimeSubscriber): () => void {
    const id = randomUUID();
    this.connections.set(id, { id, ...subscriber });
    subscriber.sink.write('retry: 5000\n\n');
    return () => {
      this.connections.delete(id);
    };
  }

  get connectionCount(): number {
    return this.connections.size;
  }

  publish<K extends SseEventName>(event: K, payload: SsePayloads[K], audience: RealtimeAudience): void {
    const parsed = SSE_PAYLOAD_SCHEMAS[event].safeParse(payload);
    if (!parsed.success) {
      this.logger.error(`Payload inválido para o evento "${event}": descartado.`);
      return;
    }
    const message = `event: ${event}\ndata: ${JSON.stringify(parsed.data)}\n\n`;
    for (const connection of this.connections.values()) {
      if (this.matches(connection, audience)) this.send(connection, message);
    }
  }

  /** Encerra os streams de uma pessoa (bloqueio, desativação, troca de perfis), menos o de `exceptSessionId`. */
  closeUser(userId: string, exceptSessionId?: string): void {
    for (const connection of [...this.connections.values()]) {
      if (connection.userId === userId && connection.sessionId !== exceptSessionId) this.drop(connection);
    }
  }

  /** Encerra os streams de uma sessão (logout, sessão revogada). */
  closeSession(sessionId: string): void {
    for (const connection of [...this.connections.values()]) {
      if (connection.sessionId === sessionId) this.drop(connection);
    }
  }

  /**
   * Bloqueio/desativação/revogação: avisa a pessoa (`sessao:encerrada`) e fecha os streams logo em seguida,
   * para a PWA limpar a sessão e voltar ao login na hora.
   */
  endUserSessions(userId: string, reason: SsePayloads['sessao:encerrada']['reason']): void {
    this.publish('sessao:encerrada', { reason }, { userIds: [userId] });
    this.closeUser(userId);
  }

  private matches(connection: Connection, audience: RealtimeAudience): boolean {
    if ('all' in audience) return true;
    if (audience.userIds?.includes(connection.userId)) return true;
    return audience.roles !== undefined && hasAnyRole(connection.roles, audience.roles);
  }

  private send(connection: Connection, chunk: string): void {
    try {
      connection.sink.write(chunk);
    } catch {
      this.drop(connection);
    }
  }

  private broadcastRaw(chunk: string): void {
    for (const connection of [...this.connections.values()]) this.send(connection, chunk);
  }

  private drop(connection: Connection): void {
    this.connections.delete(connection.id);
    try {
      connection.sink.close();
    } catch {
      // socket já fechado
    }
  }

  private closeAll(): void {
    for (const connection of [...this.connections.values()]) this.drop(connection);
  }

  private async dropInvalidSessions(): Promise<void> {
    const ids = [...new Set([...this.connections.values()].map((c) => c.sessionId))];
    if (ids.length === 0) return;
    try {
      const now = new Date();
      const valid = await this.prisma.session.findMany({
        where: {
          id: { in: ids },
          revokedAt: null,
          expiresAt: { gt: now },
          idleExpiresAt: { gt: now },
          user: { status: { in: ['ACTIVE', 'INVITED'] } },
        },
        select: { id: true },
      });
      const alive = new Set(valid.map((row) => row.id));
      for (const id of ids) {
        if (!alive.has(id)) this.closeSession(id);
      }
    } catch (error) {
      this.logger.warn(`Conferência de sessões do SSE falhou: ${error instanceof Error ? error.message : 'erro'}`);
    }
  }
}
