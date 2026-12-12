import { Injectable, Logger } from '@nestjs/common';
import { todayInTimezone } from '@credenciador/shared';
import { PrismaService } from '../../infra/prisma/prisma.service.js';

/** Intervalo mínimo entre atualizações do "último acesso" da mesma pessoa no mesmo dia. */
const LAST_SEEN_REFRESH_MS = 10 * 60_000;
/** Quanto tempo o fuso do evento padrão fica em memória. */
const TIMEZONE_TTL_MS = 5 * 60_000;
const DEFAULT_TIMEZONE = 'America/Sao_Paulo';

/**
 * Registro de acesso por pessoa e dia (base das diárias, F1): primeiro e último acesso, no fuso do evento.
 * Chamado pelo SessionGuard em toda requisição autenticada; um cache em memória faz com que haja no máximo uma
 * escrita por pessoa/dia (mais uma de renovação do "último acesso" a cada 10 minutos).
 */
@Injectable()
export class AccessLogService {
  private readonly logger = new Logger(AccessLogService.name);
  private readonly written = new Map<string, number>();
  private timezone: { value: string; at: number } | undefined;

  constructor(private readonly prisma: PrismaService) {}

  async touch(userId: string, device: string | null, now: Date = new Date()): Promise<void> {
    let key = '';
    try {
      const day = todayInTimezone(await this.eventTimezone(now), now);
      key = `${userId}:${day}`;
      const last = this.written.get(key);
      if (last !== undefined && now.getTime() - last < LAST_SEEN_REFRESH_MS) return;
      this.written.set(key, now.getTime());
      if (this.written.size > 20_000) this.evictOldDays(day);
      await this.prisma.staffAccessDay.upsert({
        where: { userId_day: { userId, day: new Date(`${day}T00:00:00.000Z`) } },
        create: {
          userId,
          day: new Date(`${day}T00:00:00.000Z`),
          firstSeenAt: now,
          lastSeenAt: now,
          device: device?.slice(0, 120) ?? null,
        },
        update: { lastSeenAt: now },
      });
    } catch (error) {
      // Diária é informação auxiliar: nunca derruba a requisição.
      if (key) this.written.delete(key);
      this.logger.warn(`Não foi possível registrar o acesso do dia: ${error instanceof Error ? error.message : 'erro'}`);
    }
  }

  private async eventTimezone(now: Date): Promise<string> {
    if (this.timezone && now.getTime() - this.timezone.at < TIMEZONE_TTL_MS) return this.timezone.value;
    const event = await this.prisma.event.findFirst({ where: { isDefault: true }, select: { timezone: true } });
    this.timezone = { value: event?.timezone ?? DEFAULT_TIMEZONE, at: now.getTime() };
    return this.timezone.value;
  }

  private evictOldDays(currentDay: string): void {
    for (const key of this.written.keys()) {
      if (!key.endsWith(currentDay)) this.written.delete(key);
    }
  }
}
