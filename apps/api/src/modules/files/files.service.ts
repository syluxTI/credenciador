import { Injectable } from '@nestjs/common';
import {
  fileUrl,
  hasAnyRole,
  PHOTO_ALLOWED_MIME_TYPES,
  type FilePurpose,
  type StoredFileMeta,
} from '@credenciador/shared';
import type { Request } from 'express';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { AppConfig } from '../../config/app-config.js';
import { OrderAccessPolicy } from '../../core/access/order-access.policy.js';
import type { StoredFile } from '../../generated/prisma/client.js';
import { CryptoService } from '../../infra/crypto/crypto.service.js';
import { type DbClient, PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { detectMimeType } from './file-signature.js';

export interface StoreFileInput {
  buffer: Buffer;
  purpose: FilePurpose;
  uploadedById: string;
}

export interface FileContent {
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  content: Buffer;
}

const NOT_FOUND = (): AppException => new AppException('NOT_FOUND', 404, 'Arquivo não encontrado.');

export function toStoredFileMeta(file: Pick<StoredFile, 'id' | 'purpose' | 'mimeType' | 'sizeBytes' | 'sha256' | 'createdAt'>): StoredFileMeta {
  return {
    id: file.id,
    purpose: file.purpose,
    mimeType: file.mimeType as StoredFileMeta['mimeType'],
    sizeBytes: file.sizeBytes,
    sha256: file.sha256,
    url: fileUrl(file.id),
    createdAt: file.createdAt.toISOString(),
  };
}

/**
 * Arquivos no PostgreSQL (fotos e comprovantes). Tipo conferido pela ASSINATURA do conteúdo, limite de tamanho,
 * deduplicação por sha256 (mesma pessoa e finalidade), leitura só autenticada e com permissão por finalidade.
 */
@Injectable()
export class FilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly config: AppConfig,
    private readonly access: OrderAccessPolicy,
    private readonly audit: AuditService,
  ) {}

  /** Guarda um arquivo. Mesmo conteúdo da mesma pessoa e finalidade devolve o registro existente (fila offline). */
  async store(input: StoreFileInput, tx: DbClient = this.prisma): Promise<StoredFileMeta> {
    const { buffer, purpose, uploadedById } = input;
    if (buffer.length === 0) throw new AppException('VALIDATION_ERROR', 422, 'O arquivo está vazio.');
    if (buffer.length > this.config.env.FILE_MAX_BYTES) {
      throw new AppException('FILE_TOO_LARGE', 413, 'O arquivo é maior que o limite permitido. Envie uma imagem menor.');
    }
    const mimeType = detectMimeType(buffer);
    if (purpose === 'PRODUCT_LOGO' && mimeType !== 'image/png' && mimeType !== 'image/jpeg' && mimeType !== 'image/webp') {
      throw new AppException('VALIDATION_ERROR', 422, 'Envie o logo em PNG, JPEG ou WebP.');
    }
    const allowed: readonly string[] =
      purpose === 'USER_PHOTO' ? PHOTO_ALLOWED_MIME_TYPES : ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
    if (!mimeType || !allowed.includes(mimeType)) {
      throw new AppException(
        'FILE_TYPE_NOT_ALLOWED',
        415,
        purpose === 'USER_PHOTO'
          ? 'Use uma foto JPEG, PNG ou WebP.'
          : 'Use uma imagem JPEG, PNG ou WebP, ou um PDF.',
      );
    }
    const sha256 = this.crypto.sha256Hex(buffer);
    const existing = await tx.storedFile.findFirst({
      where: { sha256, purpose, uploadedById },
      select: { id: true, purpose: true, mimeType: true, sizeBytes: true, sha256: true, createdAt: true },
    });
    if (existing) return toStoredFileMeta(existing);
    const created = await tx.storedFile.create({
      data: { purpose, mimeType, sizeBytes: buffer.length, sha256, content: new Uint8Array(buffer), uploadedById },
      select: { id: true, purpose: true, mimeType: true, sizeBytes: true, sha256: true, createdAt: true },
    });
    return toStoredFileMeta(created);
  }

  /**
   * Comprovante utilizável num pagamento (ou estorno): existe, é da finalidade certa, foi enviado por esta pessoa
   * e ainda não foi usado. Caso contrário RECEIPT_INVALID (422).
   */
  async assertUsableReceipt(
    fileId: string,
    userId: string,
    tx: DbClient = this.prisma,
    purpose: 'PAYMENT_RECEIPT' | 'REFUND_RECEIPT' = 'PAYMENT_RECEIPT',
  ): Promise<void> {
    const file = await tx.storedFile.findUnique({
      where: { id: fileId },
      select: {
        purpose: true,
        uploadedById: true,
        payment: { select: { id: true } },
        cancellationRefund: { select: { id: true } },
      },
    });
    if (!file || file.purpose !== purpose || file.uploadedById !== userId || file.payment || file.cancellationRefund) {
      throw new AppException('RECEIPT_INVALID', 422, 'O comprovante é inválido ou já foi usado. Envie o arquivo de novo.');
    }
  }

  /** Conteúdo público de um logo de produto; qualquer outro arquivo (ou id inválido) = 404. */
  async readProductLogo(fileId: string): Promise<FileContent> {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(fileId)) throw NOT_FOUND();
    const file = await this.prisma.storedFile.findUnique({
      where: { id: fileId },
      select: { purpose: true, mimeType: true, sizeBytes: true, sha256: true, content: true },
    });
    if (!file || file.purpose !== 'PRODUCT_LOGO') throw NOT_FOUND();
    return { mimeType: file.mimeType, sizeBytes: file.sizeBytes, sha256: file.sha256, content: Buffer.from(file.content) };
  }

  /** Metadados (sem o conteúdo). */
  async meta(fileId: string, tx: DbClient = this.prisma): Promise<StoredFileMeta | null> {
    const file = await tx.storedFile.findUnique({
      where: { id: fileId },
      select: { id: true, purpose: true, mimeType: true, sizeBytes: true, sha256: true, createdAt: true },
    });
    return file ? toStoredFileMeta(file) : null;
  }

  /**
   * Conteúdo para download. Permissão por finalidade (sem permissão = 404, não revela existência):
   *   USER_PHOTO → toda a equipe · comprovantes → quem pode VER o pedido (ADMIN/CASHIER todos, vendedor os seus,
   *   líder o time) ou quem enviou o arquivo. Visualização de comprovante auditada.
   */
  async read(fileId: string, user: AuthUser, request: Request): Promise<FileContent> {
    const file = await this.prisma.storedFile.findUnique({
      where: { id: fileId },
      include: {
        payment: { select: { orderId: true, order: { select: { sellerId: true, createdById: true } } } },
        cancellationRefund: { select: { orderId: true, order: { select: { sellerId: true, createdById: true } } } },
      },
    });
    if (!file) throw NOT_FOUND();
    if (file.purpose !== 'USER_PHOTO' && file.purpose !== 'PRODUCT_LOGO') {
      const order = file.payment?.order ?? file.cancellationRefund?.order ?? null;
      const allowed =
        file.uploadedById === user.id ||
        hasAnyRole(user.roles, ['ADMIN']) ||
        (order ? await this.access.canView(user, order) : hasAnyRole(user.roles, ['CASHIER']));
      if (!allowed) throw NOT_FOUND();
      await this.audit.record({
        action: 'file.receipt_viewed',
        outcome: 'SUCCESS',
        actor: { userId: user.id, roles: user.roles, label: user.name },
        entityType: 'file',
        entityId: file.id,
        metadata: { purpose: file.purpose, orderId: file.payment?.orderId ?? file.cancellationRefund?.orderId ?? null },
        request,
      });
    }
    return {
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      sha256: file.sha256,
      content: Buffer.from(file.content),
    };
  }
}
