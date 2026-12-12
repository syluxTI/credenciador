import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface RateLimitRule {
  /** Quantidade de acertos permitidos na janela. O acerto de número `limit` ainda passa, mas já aciona o bloqueio. */
  limit: number;
  /** Duração da janela fixa. */
  windowSeconds: number;
  /** Duração do bloqueio ao atingir o limite; 0 = bloqueia até o fim da janela. */
  blockSeconds: number;
}

export interface RateLimitResult {
  /** false quando o limite da janela já tinha sido atingido (acerto recusado). */
  allowed: boolean;
  hits: number;
  /** Estado depois deste acerto: true quando as próximas tentativas serão recusadas. */
  blocked: boolean;
  retryAfterSeconds: number;
}

interface Row {
  hits: number;
  blocked_remaining: number | null;
}

/**
 * Contadores persistidos na tabela `rate_limits` (valem entre réplicas e sobrevivem a reinícios).
 * A chave NUNCA carrega documento/e-mail/IP em claro: use `key()` para compor com hash.
 */
@Injectable()
export class RateLimitService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
  ) {}

  /** `login:id:<hash>` — o valor sensível é substituído por HMAC (truncado). */
  key(scope: string, sensitive: string): string {
    return `${scope}:${this.crypto.identifierHash(sensitive)}`;
  }

  /** Hash (HMAC truncado) de um valor sensível, para compor chaves compostas sem expor o valor. */
  hash(sensitive: string): string {
    return this.crypto.identifierHash(sensitive);
  }

  /**
   * Registra um acerto de forma atômica (INSERT ... ON CONFLICT DO UPDATE numa única instrução).
   * Janela fixa; ao atingir `limit` aplica o bloqueio. Acertos feitos durante o bloqueio continuam contando, mas são recusados (`allowed = false`).
   */
  async consume(key: string, rule: RateLimitRule): Promise<RateLimitResult> {
    const { limit, windowSeconds, blockSeconds } = rule;
    const rows = await this.prisma.$queryRaw<Row[]>(Prisma.sql`
      INSERT INTO rate_limits AS rl (key, hits, window_start, blocked_until, updated_at)
      VALUES (
        ${key}, 1, now(),
        CASE WHEN 1 >= ${limit} THEN now() + make_interval(secs => ${this.blockFor(rule)}) END,
        now()
      )
      ON CONFLICT (key) DO UPDATE SET
        -- "stale": a janela terminou ou o bloqueio anterior expirou -> recomeça do 1.
        hits = CASE
          WHEN (rl.blocked_until IS NOT NULL AND rl.blocked_until <= now())
            OR rl.window_start + make_interval(secs => ${windowSeconds}) <= now() THEN 1
          ELSE rl.hits + 1
        END,
        window_start = CASE
          WHEN (rl.blocked_until IS NOT NULL AND rl.blocked_until <= now())
            OR rl.window_start + make_interval(secs => ${windowSeconds}) <= now() THEN now()
          ELSE rl.window_start
        END,
        blocked_until = CASE
          WHEN rl.blocked_until IS NOT NULL AND rl.blocked_until > now() THEN rl.blocked_until
          WHEN (rl.blocked_until IS NOT NULL AND rl.blocked_until <= now())
            OR rl.window_start + make_interval(secs => ${windowSeconds}) <= now() THEN
            CASE WHEN 1 >= ${limit} THEN now() + make_interval(secs => ${this.blockFor(rule)}) END
          WHEN rl.hits + 1 >= ${limit} THEN
            CASE WHEN ${blockSeconds}::int > 0 THEN now() + make_interval(secs => ${blockSeconds})
                 ELSE rl.window_start + make_interval(secs => ${windowSeconds}) END
          ELSE NULL
        END,
        updated_at = now()
      RETURNING
        rl.hits::int AS hits,
        EXTRACT(EPOCH FROM (rl.blocked_until - now()))::float8 AS blocked_remaining
    `);
    const row = rows[0];
    if (!row) throw new Error('rate_limits: upsert não retornou linha');
    const blocked = row.blocked_remaining !== null && row.blocked_remaining > 0;
    return {
      // Os acertos continuam contando durante o bloqueio; só os `limit` primeiros da janela passam.
      allowed: row.hits <= limit,
      hits: row.hits,
      blocked,
      retryAfterSeconds: blocked ? Math.max(1, Math.ceil(row.blocked_remaining ?? 0)) : 0,
    };
  }

  /** Devolve uma reserva feita por `consume` (nunca abaixo de 0; não mexe no bloqueio já aplicado). */
  async refund(key: string): Promise<void> {
    await this.prisma.$executeRaw(Prisma.sql`
      UPDATE rate_limits SET hits = GREATEST(hits - 1, 0), updated_at = now() WHERE key = ${key}
    `);
  }

  /** Consulta sem contar. */
  async isBlocked(key: string): Promise<{ blocked: boolean; retryAfterSeconds: number }> {
    const rows = await this.prisma.$queryRaw<{ remaining: number | null }[]>(Prisma.sql`
      SELECT EXTRACT(EPOCH FROM (blocked_until - now()))::float8 AS remaining
      FROM rate_limits WHERE key = ${key} AND blocked_until IS NOT NULL AND blocked_until > now()
    `);
    const remaining = rows[0]?.remaining;
    if (remaining === null || remaining === undefined || remaining <= 0)
      return { blocked: false, retryAfterSeconds: 0 };
    return { blocked: true, retryAfterSeconds: Math.max(1, Math.ceil(remaining)) };
  }

  /** Zera o contador (ex.: login com sucesso limpa as falhas do identificador). */
  async reset(key: string): Promise<void> {
    await this.prisma.rateLimit.deleteMany({ where: { key } });
  }

  /** Zera todos os contadores cuja chave começa com o prefixo (ex.: todos os IPs de um identificador). */
  async resetPrefix(prefix: string): Promise<number> {
    const escaped = prefix.replace(/[\\%_]/g, '\\$&');
    const result = await this.prisma.rateLimit.deleteMany({ where: { key: { startsWith: escaped } } });
    return result.count;
  }

  /** No primeiro acerto de uma janela com limit = 1 o bloqueio dura `blockSeconds` (ou a janela, se 0). */
  private blockFor(rule: RateLimitRule): number {
    return rule.blockSeconds > 0 ? rule.blockSeconds : rule.windowSeconds;
  }
}
