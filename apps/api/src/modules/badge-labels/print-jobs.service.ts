import { Injectable } from '@nestjs/common';
import {
  PRINT_JOB_PENDING_TTL_SECONDS,
  PRINT_STATION_ONLINE_SECONDS,
  ROLE_GROUPS,
  type ClaimPrintJobRequest,
  type ClaimPrintJobResponse,
  type CreatePrintJobRequest,
  type PrintJob,
  type PrintStation,
  type PrintStationHeartbeatResponse,
  type PrintStationListResponse,
  type ReportPrintJobResultRequest,
} from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { ticketHolderName } from '../../core/customer-view.js';
import { RealtimeService } from '../../core/realtime/realtime.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { EventsService } from '../events/events.service.js';
import { BadgeLabelsService } from './badge-labels.service.js';

const jobInclude = {
  ticket: { select: { holderName: true, customer: { select: { name: true } } } },
  station: { select: { name: true } },
  claimedStation: { select: { name: true, printer: true } },
  requestedBy: { select: { name: true } },
} satisfies Prisma.BadgeLabelPrintJobInclude;
type JobRow = Prisma.BadgeLabelPrintJobGetPayload<{ include: typeof jobInclude }>;

const stationInclude = { user: { select: { name: true } } } satisfies Prisma.PrintStationInclude;
type StationRow = Prisma.PrintStationGetPayload<{ include: typeof stationInclude }>;

/** Impressão remota: computadores de impressão (heartbeat) e fila de trabalhos (contrato em shared/badge-labels). */
@Injectable()
export class PrintJobsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly labels: BadgeLabelsService,
    private readonly realtime: RealtimeService,
  ) {}

  // ── Computadores de impressão ─────────────────────────────────────────────
  async heartbeat(
    stationId: string,
    name: string,
    printer: string | null,
    printers: string[],
    user: AuthUser,
  ): Promise<PrintStationHeartbeatResponse> {
    const now = new Date();
    const row = await this.prisma.printStation.upsert({
      where: { id: stationId },
      create: { id: stationId, name, printer, printers, userId: user.id, lastSeenAt: now },
      update: { name, printer, printers, userId: user.id, lastSeenAt: now },
      include: stationInclude,
    });
    await this.expireStale();
    const pending = await this.prisma.badgeLabelPrintJob.findMany({
      where: { status: 'PENDING', OR: this.claimableBy(row.name) },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    return { station: this.toStation(row), pendingJobIds: pending.map((job) => job.id) };
  }

  async removeStation(stationId: string, user: AuthUser): Promise<void> {
    const result = await this.prisma.printStation.updateMany({
      where: { id: stationId, userId: user.id },
      data: { lastSeenAt: new Date(0) },
    });
    if (result.count === 0) throw new AppException('NOT_FOUND', 404, 'Computador de impressão não encontrado.');
  }

  async listStations(): Promise<PrintStationListResponse> {
    const rows = await this.prisma.printStation.findMany({
      where: { lastSeenAt: { gte: this.onlineSince() } },
      include: stationInclude,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    return { items: rows.map((row) => this.toStation(row)) };
  }

  // ── Trabalhos ─────────────────────────────────────────────────────────────
  async create(body: CreatePrintJobRequest, user: AuthUser): Promise<PrintJob> {
    const existing = await this.findByRequest(user.id, body.clientRequestId);
    if (existing) return this.toJob(await this.expireIfStale(existing));

    const event = await this.events.resolve();
    const ticket = await this.prisma.ticket.findFirst({
      where: { id: body.ticketId, eventId: event.id },
      select: { id: true, status: true },
    });
    if (!ticket) throw new AppException('NOT_FOUND', 404, 'Ingresso não encontrado.');
    if (ticket.status === 'REVOKED') {
      throw new AppException('TICKET_INVALID_STATE', 409, 'Ingresso revogado: não é possível imprimir a etiqueta.');
    }
    if (body.validationId) {
      const validation = await this.prisma.ticketValidation.findUnique({
        where: { id: body.validationId },
        select: { ticketId: true },
      });
      if (validation?.ticketId !== ticket.id) {
        throw new AppException('VALIDATION_ERROR', 422, 'O check-in informado não é deste ingresso.', {
          details: [{ path: 'validationId', message: 'O check-in informado não é deste ingresso' }],
        });
      }
    }
    // Escolhido: vale qualquer impressora do mesmo computador (grupo pelo nome) que esteja online.
    let groupName: string | null = null;
    if (body.stationId) {
      const target = await this.prisma.printStation.findUnique({ where: { id: body.stationId }, select: { name: true } });
      groupName = target?.name ?? null;
    }
    const online =
      body.stationId && groupName === null
        ? 0
        : await this.prisma.printStation.count({
            where: {
              lastSeenAt: { gte: this.onlineSince() },
              ...(groupName === null ? {} : { name: { equals: groupName, mode: 'insensitive' as const } }),
            },
          });
    if (online === 0) {
      throw new AppException(
        'PRINT_STATION_OFFLINE',
        409,
        body.stationId
          ? 'O computador escolhido está desligado. Escolha outro ou aguarde.'
          : 'Nenhum computador de impressão está ligado.',
      );
    }

    let created: JobRow;
    try {
      created = await this.prisma.badgeLabelPrintJob.create({
        data: {
          eventId: event.id,
          ticketId: ticket.id,
          kind: body.kind,
          stationId: body.stationId,
          validationId: body.validationId ?? null,
          requestedPrinter: body.stationId ? (body.printerName ?? null) : null,
          requestedById: user.id,
          clientRequestId: body.clientRequestId,
        },
        include: jobInclude,
      });
    } catch (error) {
      // Reenvio simultâneo: a restrição única (quem, clientRequestId) devolve o trabalho já criado.
      const raced = (error as { code?: string }).code === 'P2002' ? await this.findByRequest(user.id, body.clientRequestId) : null;
      if (!raced) throw error;
      return this.toJob(raced);
    }
    this.realtime.publish(
      'etiqueta:fila',
      { jobId: created.id, stationId: created.stationId, stationName: created.station?.name ?? null },
      { roles: ROLE_GROUPS.CHECKIN },
    );
    this.emitStatus(created);
    return this.toJob(created);
  }

  async get(jobId: string, user: AuthUser): Promise<PrintJob> {
    const row = await this.load(jobId);
    if (!row || (row.requestedById !== user.id && !user.roles.includes('ADMIN'))) {
      throw new AppException('NOT_FOUND', 404, 'Trabalho de impressão não encontrado.');
    }
    return this.toJob(await this.expireIfStale(row));
  }

  async claim(jobId: string, body: ClaimPrintJobRequest, user: AuthUser): Promise<ClaimPrintJobResponse> {
    const station = await this.ownStation(body.stationId, user);
    const now = new Date();
    const claimed = await this.prisma.badgeLabelPrintJob.updateMany({
      where: {
        id: jobId,
        status: 'PENDING',
        createdAt: { gte: this.pendingSince() },
        OR: this.claimableBy(station.name),
      },
      data: { status: 'PRINTING', claimedStationId: station.id, claimedAt: now },
    });
    // Pegar também conta como sinal de vida do computador.
    await this.prisma.printStation.update({ where: { id: station.id }, data: { lastSeenAt: now } });
    const row = await this.load(jobId);
    if (!row) throw new AppException('NOT_FOUND', 404, 'Trabalho de impressão não encontrado.');
    if (claimed.count === 0) {
      await this.expireIfStale(row);
      throw new AppException('PRINT_JOB_UNAVAILABLE', 409, 'Este trabalho de impressão não está mais disponível.');
    }
    this.emitStatus(row);
    let label;
    try {
      label = await this.labels.get(row.ticketId);
    } catch (error) {
      // Ingresso revogado entre o pedido e o claim: o trabalho não pode ser impresso.
      const failed = await this.finish(row.id, 'PRINTING', 'FAILED', 'Ingresso revogado ou indisponível');
      if (failed) this.emitStatus(failed);
      throw error;
    }
    return { job: this.toJob(row), label };
  }

  async result(
    jobId: string,
    body: ReportPrintJobResultRequest,
    user: AuthUser,
    request: Request,
  ): Promise<PrintJob> {
    const station = await this.ownStation(body.stationId, user);
    const row = await this.load(jobId);
    if (row?.claimedStationId !== station.id) throw new AppException('NOT_FOUND', 404, 'Trabalho de impressão não encontrado.');

    const target = body.ok ? 'PRINTED' : 'FAILED';
    if (row.status === target) return this.toJob(row);
    if (row.status !== 'PRINTING') {
      throw new AppException('PRINT_JOB_UNAVAILABLE', 409, 'Este trabalho já foi finalizado com outro resultado.');
    }
    if (body.ok) {
      const requester = await this.prisma.user.findUniqueOrThrow({
        where: { id: row.requestedById },
        select: { id: true, roles: true, name: true },
      });
      // Registra a impressão em nome de quem pediu (idempotente pelo clientRequestId do trabalho).
      await this.labels.record(
        {
          kind: row.kind,
          ticketIds: [row.ticketId],
          clientRequestId: row.clientRequestId,
          ...(row.validationId ? { validationId: row.validationId } : {}),
        },
        requester,
        request,
        {
          jobId: row.id,
          stationName: (body.printerName ?? station.printer) ? `${station.name} · ${body.printerName ?? station.printer}` : station.name,
        },
      );
    }
    const done = await this.finish(row.id, 'PRINTING', target, body.ok ? null : (body.error ?? null), body.printerName ?? null);
    if (!done) {
      // Perdeu a corrida: devolve o estado atual se for o mesmo resultado, senão conflito.
      const current = await this.load(jobId);
      if (current?.status === target) return this.toJob(current);
      throw new AppException('PRINT_JOB_UNAVAILABLE', 409, 'Este trabalho já foi finalizado com outro resultado.');
    }
    this.emitStatus(done);
    return this.toJob(done);
  }

  // ── Internos ──────────────────────────────────────────────────────────────
  private onlineSince(): Date {
    return new Date(Date.now() - PRINT_STATION_ONLINE_SECONDS * 1000);
  }

  private pendingSince(): Date {
    return new Date(Date.now() - PRINT_JOB_PENDING_TTL_SECONDS * 1000);
  }

  /** Trabalhos que uma estação pode pegar: de "qualquer computador" ou mandados a qualquer estação do seu grupo. */
  private claimableBy(name: string): Prisma.BadgeLabelPrintJobWhereInput[] {
    return [{ stationId: null }, { station: { name: { equals: name, mode: 'insensitive' } } }];
  }

  private async ownStation(stationId: string, user: AuthUser) {
    const station = await this.prisma.printStation.findFirst({ where: { id: stationId, userId: user.id } });
    if (!station) throw new AppException('NOT_FOUND', 404, 'Computador de impressão não encontrado.');
    return station;
  }

  private load(jobId: string): Promise<JobRow | null> {
    return this.prisma.badgeLabelPrintJob.findUnique({ where: { id: jobId }, include: jobInclude });
  }

  private findByRequest(requestedById: string, clientRequestId: string): Promise<JobRow | null> {
    return this.prisma.badgeLabelPrintJob.findUnique({
      where: { requestedById_clientRequestId: { requestedById, clientRequestId } },
      include: jobInclude,
    });
  }

  /** Transição atômica de status; devolve o trabalho atualizado ou null se outro já mudou. */
  private async finish(
    jobId: string,
    from: JobRow['status'],
    to: JobRow['status'],
    error: string | null,
    printerName: string | null = null,
  ): Promise<JobRow | null> {
    const result = await this.prisma.badgeLabelPrintJob.updateMany({
      where: { id: jobId, status: from },
      data: { status: to, finishedAt: new Date(), error, ...(printerName ? { printerName } : {}) },
    });
    return result.count === 0 ? null : this.load(jobId);
  }

  private async expireIfStale(row: JobRow): Promise<JobRow> {
    if (row.status !== 'PENDING' || row.createdAt >= this.pendingSince()) return row;
    const expired = await this.finish(row.id, 'PENDING', 'EXPIRED', null);
    if (expired) {
      this.emitStatus(expired);
      return expired;
    }
    return (await this.load(row.id)) ?? row;
  }

  /** Expiração preguiçosa em massa (ao anunciar). */
  private async expireStale(): Promise<void> {
    const stale = await this.prisma.badgeLabelPrintJob.findMany({
      where: { status: 'PENDING', createdAt: { lt: this.pendingSince() } },
      include: jobInclude,
    });
    for (const row of stale) await this.expireIfStale(row);
  }

  private emitStatus(row: JobRow): void {
    this.realtime.publish('etiqueta:status', { job: this.toJob(row) }, { userIds: [row.requestedById] });
  }

  private toStation(row: StationRow): PrintStation {
    return {
      id: row.id,
      name: row.name,
      printer: row.printer,
      printers: row.printers.length > 0 ? row.printers : row.printer ? [row.printer] : [],
      userName: row.user.name,
      lastSeenAt: row.lastSeenAt.toISOString(),
      online: row.lastSeenAt >= this.onlineSince(),
    };
  }

  private toJob(row: JobRow): PrintJob {
    return {
      id: row.id,
      ticketId: row.ticketId,
      name: ticketHolderName(row.ticket),
      kind: row.kind as PrintJob['kind'],
      status: row.status,
      stationId: row.stationId,
      stationName: row.claimedStation?.name ?? row.station?.name ?? null,
      printerName: row.printerName ?? row.claimedStation?.printer ?? null,
      requestedPrinter: row.requestedPrinter,
      requestedByName: row.requestedBy.name,
      error: row.error,
      createdAt: row.createdAt.toISOString(),
      claimedAt: row.claimedAt?.toISOString() ?? null,
      finishedAt: row.finishedAt?.toISOString() ?? null,
    };
  }
}
