import { Injectable } from '@nestjs/common';
import {
  CLAIMING_ORDER_STATUSES,
  hasAnyRole,
  type CreateProductRequest,
  type ListProductsQuery,
  type Product,
  type ProductListResponse,
  type UpdateProductRequest,
} from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { Prisma, type Product as ProductRow } from '../../generated/prisma/client.js';
import { type DbClient, PrismaService } from '../../infra/prisma/prisma.service.js';
import { DomainEvents } from '../../core/domain-events/domain-events.service.js';
import { AuditService } from '../audit/audit.service.js';
import { productLogoUrl } from '../files/product-logo-url.js';
import { EventsService } from '../events/events.service.js';

const NOT_FOUND = (): AppException => new AppException('NOT_FOUND', 404, 'Produto não encontrado.');

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/** Produto do cardápio disponível para pedido novo: ativo, dentro da validade e com vaga. */
export function isProductAvailable(
  product: Pick<ProductRow, 'isActive' | 'validUntil' | 'seats'>,
  sold: number,
  now: Date = new Date(),
): boolean {
  if (!product.isActive) return false;
  if (product.validUntil && product.validUntil.getTime() <= now.getTime()) return false;
  if (product.seats !== null && sold >= product.seats) return false;
  return true;
}

/** Cardápio (F7): "carta magna" de preços. O vendedor nunca digita preço; o item do pedido guarda o preço do momento. */
@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly audit: AuditService,
    private readonly domain: DomainEvents,
  ) {}

  /** Itens vendidos (pedidos CLOSED/FORM_FILLED/PAID/CONTRACT_SIGNED) por produto. */
  async soldCounts(
    productIds: readonly string[] | null,
    tx: DbClient = this.prisma,
    excludeOrderId?: string,
  ): Promise<Map<string, number>> {
    const rows = await tx.orderItem.groupBy({
      by: ['productId'],
      where: {
        ...(productIds ? { productId: { in: [...productIds] } } : {}),
        order: {
          status: { in: [...CLAIMING_ORDER_STATUSES] },
          ...(excludeOrderId ? { id: { not: excludeOrderId } } : {}),
        },
      },
      _count: { _all: true },
    });
    return new Map(rows.map((row) => [row.productId, row._count._all]));
  }

  toProduct(row: ProductRow, sold: number, now: Date = new Date()): Product {
    return {
      id: row.id,
      name: row.name,
      logoKey: row.logoKey as Product['logoKey'],
      logoFileId: row.logoFileId,
      logoUrl: row.logoFileId ? productLogoUrl(row.logoFileId) : null,
      logoLightFileId: row.logoLightFileId,
      logoLightUrl: row.logoLightFileId ? productLogoUrl(row.logoLightFileId) : null,
      description: row.description,
      cashPriceCents: row.cashPriceCents,
      installmentPriceCents: row.installmentPriceCents,
      maxInstallments: row.maxInstallments,
      listCashPriceCents: row.listCashPriceCents,
      listInstallmentPriceCents: row.listInstallmentPriceCents,
      deliverables: row.deliverables,
      seats: row.seats,
      seatsRemaining: row.seats === null ? null : Math.max(0, row.seats - sold),
      validUntil: row.validUntil ? row.validUntil.toISOString() : null,
      isActive: row.isActive,
      isAvailable: isProductAvailable(row, sold, now),
      secondSeatEnabled: row.secondSeatEnabled,
      sortOrder: row.sortOrder,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async list(query: ListProductsQuery, user: AuthUser): Promise<ProductListResponse> {
    const event = await this.events.resolve(query.eventId);
    // Inativos só para o ADMIN; para os demais o parâmetro é ignorado.
    const includeInactive = query.includeInactive === true && hasAnyRole(user.roles, ['ADMIN']);
    const rows = await this.prisma.product.findMany({
      where: { eventId: event.id, ...(includeInactive ? {} : { isActive: true }) },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    const sold = await this.soldCounts(rows.map((row) => row.id));
    const now = new Date();
    return {
      items: rows.map((row) => this.toProduct(row, sold.get(row.id) ?? 0, now)),
      validFrom: event.goalWindowStart ? event.goalWindowStart.toISOString().slice(0, 10) : null,
      validTo: event.goalWindowEnd ? event.goalWindowEnd.toISOString().slice(0, 10) : null,
    };
  }

  async get(id: string, user: AuthUser): Promise<Product> {
    const row = await this.prisma.product.findUnique({ where: { id } });
    if (!row || (!row.isActive && !hasAnyRole(user.roles, ['ADMIN']))) throw NOT_FOUND();
    const sold = await this.soldCounts([id]);
    return this.toProduct(row, sold.get(id) ?? 0);
  }

  /** O logo enviado precisa existir e ser um arquivo PRODUCT_LOGO. */
  private async assertLogoFile(fileId: string | null | undefined, tx: DbClient, field = 'logoFileId'): Promise<void> {
    if (!fileId) return;
    const file = await tx.storedFile.findUnique({ where: { id: fileId }, select: { purpose: true } });
    if (!file || file.purpose !== 'PRODUCT_LOGO') {
      throw new AppException('VALIDATION_ERROR', 422, 'Logo inválido; envie a imagem de novo.', {
        details: [{ path: field, message: 'Logo inválido' }],
      });
    }
  }

  async create(input: CreateProductRequest, actor: AuthUser, request: Request): Promise<Product> {
    const event = await this.events.resolve();
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        await this.assertLogoFile(input.logoFileId, tx);
        await this.assertLogoFile(input.logoLightFileId, tx, 'logoLightFileId');
        const created = await tx.product.create({
          data: {
            eventId: event.id,
            name: input.name,
            logoKey: input.logoKey ?? null,
            logoFileId: input.logoFileId ?? null,
            logoLightFileId: input.logoLightFileId ?? null,
            description: input.description ?? null,
            cashPriceCents: input.cashPriceCents,
            installmentPriceCents: input.installmentPriceCents ?? null,
            maxInstallments: input.maxInstallments ?? null,
            listCashPriceCents: input.listCashPriceCents ?? null,
            listInstallmentPriceCents: input.listInstallmentPriceCents ?? null,
            deliverables: input.deliverables,
            seats: input.seats ?? null,
            validUntil: input.validUntil ? new Date(input.validUntil) : null,
            isActive: input.isActive,
            secondSeatEnabled: input.secondSeatEnabled,
            sortOrder: input.sortOrder,
          },
        });
        await this.audit.record(
          {
            action: 'product.created',
            outcome: 'SUCCESS',
            actor: { userId: actor.id, roles: actor.roles, label: actor.name },
            entityType: 'product',
            entityId: created.id,
            eventId: event.id,
            metadata: { name: created.name, cashPriceCents: created.cashPriceCents, seats: created.seats },
            request,
          },
          tx,
        );
        return created;
      });
      this.domain.emit('goal.changed', { eventId: row.eventId });
      return this.toProduct(row, 0);
    } catch (error) {
      if (isUniqueViolation(error)) throw new AppException('CONFLICT', 409, 'Já existe um produto com este nome.');
      throw error;
    }
  }

  async update(id: string, input: UpdateProductRequest, actor: AuthUser, request: Request): Promise<Product> {
    const current = await this.prisma.product.findUnique({ where: { id } });
    if (!current) throw NOT_FOUND();
    const installmentPrice =
      input.installmentPriceCents === undefined ? current.installmentPriceCents : input.installmentPriceCents;
    const maxInstallments = input.maxInstallments === undefined ? current.maxInstallments : input.maxInstallments;
    if (installmentPrice !== null && maxInstallments === null) {
      throw new AppException('VALIDATION_ERROR', 422, 'Informe o número máximo de parcelas.', {
        details: [{ path: 'maxInstallments', message: 'Informe o número máximo de parcelas' }],
      });
    }
    const data: Prisma.ProductUpdateInput = {};
    const changed: string[] = [];
    const set = <K extends keyof Prisma.ProductUpdateInput>(key: K, value: Prisma.ProductUpdateInput[K] | undefined): void => {
      if (value === undefined) return;
      data[key] = value;
      changed.push(key);
    };
    set('name', input.name);
    set('logoKey', input.logoKey);
    set('logoFile', input.logoFileId === undefined ? undefined : input.logoFileId ? { connect: { id: input.logoFileId } } : { disconnect: true });
    if (changed[changed.length - 1] === 'logoFile') changed[changed.length - 1] = 'logoFileId';
    set('logoLightFile', input.logoLightFileId === undefined ? undefined : input.logoLightFileId ? { connect: { id: input.logoLightFileId } } : { disconnect: true });
    if (changed[changed.length - 1] === 'logoLightFile') changed[changed.length - 1] = 'logoLightFileId';
    set('description', input.description);
    set('cashPriceCents', input.cashPriceCents);
    set('installmentPriceCents', input.installmentPriceCents);
    set('maxInstallments', input.maxInstallments);
    set('listCashPriceCents', input.listCashPriceCents);
    set('listInstallmentPriceCents', input.listInstallmentPriceCents);
    set('deliverables', input.deliverables);
    set('seats', input.seats);
    set('validUntil', input.validUntil === undefined ? undefined : input.validUntil ? new Date(input.validUntil) : null);
    set('isActive', input.isActive);
    set('secondSeatEnabled', input.secondSeatEnabled);
    set('sortOrder', input.sortOrder);
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        await this.assertLogoFile(input.logoFileId, tx);
        await this.assertLogoFile(input.logoLightFileId, tx, 'logoLightFileId');
        const updated = await tx.product.update({ where: { id }, data });
        await this.audit.record(
          {
            action: 'product.updated',
            outcome: 'SUCCESS',
            actor: { userId: actor.id, roles: actor.roles, label: actor.name },
            entityType: 'product',
            entityId: id,
            eventId: updated.eventId,
            metadata: {
              fields: changed,
              ...(input.cashPriceCents !== undefined
                ? { cashPriceBefore: current.cashPriceCents, cashPriceAfter: updated.cashPriceCents }
                : {}),
              ...(input.isActive !== undefined ? { isActive: updated.isActive } : {}),
            },
            request,
          },
          tx,
        );
        return updated;
      });
      // Preço/nome/logo do produto de referência aparecem na meta global ("faltam N ..."): recalcula e avisa.
      this.domain.emit('goal.changed', { eventId: row.eventId });
      const sold = await this.soldCounts([id]);
      return this.toProduct(row, sold.get(id) ?? 0);
    } catch (error) {
      if (isUniqueViolation(error)) throw new AppException('CONFLICT', 409, 'Já existe um produto com este nome.');
      throw error;
    }
  }
}
