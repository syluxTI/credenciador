import { Injectable } from '@nestjs/common';
import {
  ASSISTANT_HISTORY_TURNS,
  ASSISTANT_SUGGESTIONS,
  ASSISTANT_UNAVAILABLE_MESSAGE,
  todayInTimezone,
  type AskAssistantResponse,
  type AssistantKnowledge,
  type AssistantMessage,
  type AssistantState,
} from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { AppConfig } from '../../config/app-config.js';
import type { Event } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { RateLimitService } from '../../infra/rate-limit/rate-limit.service.js';
import { AuditService } from '../audit/audit.service.js';
import { EventsService } from '../events/events.service.js';
import { markNow, ScheduleService } from '../schedule/schedule.service.js';
import { zonedDayStart } from '../notices/announcements.service.js';
import { AssistantLlm, AssistantLlmError } from './assistant-llm.js';
import { ASSISTANT_INSTRUCTIONS, REFUSAL_ANSWER } from './instructions.js';

const RATE = { limit: 20, windowSeconds: 10 * 60, blockSeconds: 0 } as const;

const brl = (cents: number): string =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

@Injectable()
export class AssistantService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
    private readonly events: EventsService,
    private readonly schedule: ScheduleService,
    private readonly llm: AssistantLlm,
    private readonly rateLimit: RateLimitService,
    private readonly audit: AuditService,
  ) {}

  async state(user: AuthUser): Promise<AssistantState> {
    const event = await this.events.resolve();
    const available = await this.isAvailable(event.id);
    const rows = await this.prisma.assistantMessage.findMany({
      where: { userId: user.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: ASSISTANT_HISTORY_TURNS * 2,
    });
    return {
      available,
      unavailableMessage: available ? null : ASSISTANT_UNAVAILABLE_MESSAGE,
      messages: rows.reverse().map((row) => this.toMessage(row)),
      suggestions: [...ASSISTANT_SUGGESTIONS],
    };
  }

  async ask(user: AuthUser, question: string): Promise<AskAssistantResponse> {
    const event = await this.events.resolve();
    const knowledge = await this.prisma.assistantKnowledge.findUnique({ where: { eventId: event.id } });
    if (!this.llm.configured || !knowledge || knowledge.content.trim() === '') {
      throw new AppException('ASSISTANT_UNAVAILABLE', 503, ASSISTANT_UNAVAILABLE_MESSAGE);
    }
    const hit = await this.rateLimit.consume(this.rateLimit.key('atena:user', user.id), RATE);
    if (!hit.allowed) {
      throw new AppException('RATE_LIMITED', 429, 'Muitas perguntas seguidas. Espere um pouco e tente de novo.', {
        retryAfterSeconds: hit.retryAfterSeconds,
      });
    }

    const history = await this.prisma.assistantMessage.findMany({
      where: { userId: user.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: ASSISTANT_HISTORY_TURNS * 2,
    });
    const turns = history.reverse().map((row) => ({
      role: row.role === 'USER' ? ('user' as const) : ('assistant' as const),
      content: row.content,
    }));
    while (turns[0]?.role === 'assistant') turns.shift();

    const [menu, scheduleText, live] = await Promise.all([
      this.menuText(event),
      this.schedule.asText(event),
      this.liveData(event, user),
    ]);
    const context = [
      `BASE DE CONHECIMENTO\n${knowledge.content}`,
      `CARDÁPIO\n${menu}`,
      `CRONOGRAMA\n${scheduleText}`,
    ].join('\n\n');

    let result;
    try {
      result = await this.llm.complete({
        model: this.config.env.ATENA_MODEL,
        instructions: ASSISTANT_INSTRUCTIONS,
        context,
        messages: [...turns, { role: 'user', content: `DADOS AO VIVO\n${live}\n\nPERGUNTA DE ${user.displayName}\n${question}` }],
      });
    } catch (error) {
      if (error instanceof AssistantLlmError) {
        throw new AppException('ASSISTANT_UNAVAILABLE', 503, ASSISTANT_UNAVAILABLE_MESSAGE);
      }
      throw error;
    }
    const answerText = result.refused || result.text === '' ? REFUSAL_ANSWER : result.text.slice(0, 8000);

    const [questionRow, answerRow] = await this.prisma.$transaction(async (tx) => {
      const q = await tx.assistantMessage.create({ data: { userId: user.id, role: 'USER', content: question } });
      const a = await tx.assistantMessage.create({
        data: {
          userId: user.id,
          role: 'ASSISTANT',
          content: answerText,
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
        },
      });
      // Histórico curto: mantém só as últimas trocas.
      const old = await tx.assistantMessage.findMany({
        where: { userId: user.id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: ASSISTANT_HISTORY_TURNS * 2 * 2,
        select: { id: true },
      });
      if (old.length > 0) await tx.assistantMessage.deleteMany({ where: { id: { in: old.map((row) => row.id) } } });
      return [q, a] as const;
    });
    return { question: this.toMessage(questionRow), answer: this.toMessage(answerRow) };
  }

  async clear(user: AuthUser): Promise<void> {
    await this.prisma.assistantMessage.deleteMany({ where: { userId: user.id } });
  }

  async getKnowledge(): Promise<AssistantKnowledge> {
    const event = await this.events.resolve();
    const row = await this.prisma.assistantKnowledge.findUnique({
      where: { eventId: event.id },
      include: { updatedBy: { select: { id: true, displayName: true } } },
    });
    return {
      content: row?.content ?? '',
      characterCount: row?.content.length ?? 0,
      updatedAt: row?.updatedAt.toISOString() ?? null,
      updatedBy: row?.updatedBy ? { id: row.updatedBy.id, displayName: row.updatedBy.displayName } : null,
      apiKeyConfigured: this.llm.configured,
      model: this.config.env.ATENA_MODEL,
    };
  }

  async updateKnowledge(content: string, user: AuthUser, request: Request): Promise<AssistantKnowledge> {
    const event = await this.events.resolve();
    await this.prisma.assistantKnowledge.upsert({
      where: { eventId: event.id },
      create: { eventId: event.id, content, updatedById: user.id },
      update: { content, updatedById: user.id },
    });
    // Auditoria sem o conteúdo da base (só tamanho).
    await this.audit.record({
      action: 'assistant.knowledge_updated',
      outcome: 'SUCCESS',
      actor: { userId: user.id, roles: user.roles, label: user.displayName },
      entityType: 'assistant_knowledge',
      eventId: event.id,
      metadata: { characterCount: content.length },
      request,
    });
    return this.getKnowledge();
  }

  private async isAvailable(eventId: string): Promise<boolean> {
    if (!this.llm.configured) return false;
    const knowledge = await this.prisma.assistantKnowledge.findUnique({ where: { eventId }, select: { content: true } });
    return Boolean(knowledge && knowledge.content.trim() !== '');
  }

  private async menuText(event: Event): Promise<string> {
    const products = await this.prisma.product.findMany({
      where: { eventId: event.id, isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    if (products.length === 0) return 'Cardápio ainda não cadastrado.';
    return products
      .map((product) =>
        [
          product.name,
          `à vista ${brl(product.cashPriceCents)}`,
          product.installmentPriceCents && product.maxInstallments
            ? `parcelado ${brl(product.installmentPriceCents)} em até ${String(product.maxInstallments)}x`
            : '',
          product.deliverables.length > 0 ? `entrega: ${product.deliverables.join('; ')}` : '',
          product.seats ? `vagas: ${String(product.seats)}` : '',
          product.validUntil ? `condição válida até ${product.validUntil.toLocaleString('pt-BR', { timeZone: event.timezone })}` : '',
          product.description ?? '',
        ]
          .filter(Boolean)
          .join(' | '),
      )
      .join('\n');
  }

  /** Dados que mudam a cada pergunta: hora, item "agora", meta, próximo marco e vendas da pessoa. */
  private async liveData(event: Event, user: AuthUser): Promise<string> {
    const now = new Date();
    const today = todayInTimezone(event.timezone, now);
    const time = new Intl.DateTimeFormat('pt-BR', { timeZone: event.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
    const lines = [`Agora: ${today} ${time} (${event.timezone})`];

    const items = await this.prisma.scheduleItem.findMany({
      where: { eventId: event.id, day: new Date(`${today}T00:00:00.000Z`) },
      orderBy: [{ startTime: 'asc' }, { sortOrder: 'asc' }],
    });
    const nowIds = markNow(items, today, time);
    const current = items.filter((item) => nowIds.has(item.id));
    lines.push(`Acontecendo agora: ${current.length > 0 ? current.map((item) => item.title).join('; ') : 'nada no cronograma'}`);

    const window: { gte?: Date; lt?: Date } = {};
    if (event.goalWindowStart) window.gte = zonedDayStart(event.goalWindowStart.toISOString().slice(0, 10), event.timezone);
    if (event.goalWindowEnd) {
      window.lt = new Date(zonedDayStart(event.goalWindowEnd.toISOString().slice(0, 10), event.timezone).getTime() + 86_400_000);
    }
    const base = {
      eventId: event.id,
      status: { in: ['PAID', 'CONTRACT_SIGNED'] as Array<'PAID' | 'CONTRACT_SIGNED'> },
      paidAt: { not: null, ...window },
    };
    const total = await this.prisma.order.aggregate({ where: base, _sum: { totalCents: true, refundedCents: true } });
    const paid = (total._sum.totalCents ?? 0) - (total._sum.refundedCents ?? 0);
    lines.push(`Meta global, pago até agora: ${brl(paid)}`);
    const next = await this.prisma.goalMilestone.findFirst({
      where: { eventId: event.id, amountCents: { gt: paid } },
      orderBy: { amountCents: 'asc' },
    });
    lines.push(
      next
        ? `Próximo marco: ${brl(next.amountCents)} (faltam ${brl(next.amountCents - paid)}), prêmio: ${next.prize}`
        : 'Próximo marco: nenhum pendente',
    );
    if (user.roles.some((role) => role === 'SELLER' || role === 'LEADER' || role === 'ADMIN')) {
      const mine = await this.prisma.order.aggregate({
        where: { ...base, sellerId: user.id },
        _sum: { totalCents: true, refundedCents: true },
        _count: { _all: true },
      });
      lines.push(
        `Vendas pagas de ${user.displayName}: ${String(mine._count._all)} pedidos, ${brl((mine._sum.totalCents ?? 0) - (mine._sum.refundedCents ?? 0))}`,
      );
    }
    return lines.join('\n');
  }

  private toMessage(row: { id: string; role: 'USER' | 'ASSISTANT'; content: string; createdAt: Date }): AssistantMessage {
    return { id: row.id, role: row.role, content: row.content, createdAt: row.createdAt.toISOString() };
  }
}
