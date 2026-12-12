import { z } from 'zod';
import { filePurposeSchema } from '../enums.js';
import { isoDateTimeSchema } from '../fields.js';

/**
 * ARQUIVOS — fotos da equipe e comprovantes, guardados no PostgreSQL (stored_files, bytea). Sem bucket nesta versão.
 *
 *   POST /files       CLIENT_DESK (SELLER|CASHIER|LEADER|ADMIN)  multipart/form-data: file, purpose
 *                     → 201 StoredFileMeta   (purpose PAYMENT_RECEIPT; REFUND_RECEIPT só CASHIER|ADMIN; PRODUCT_LOGO só ADMIN)
 *   GET  /files/:id   ALL_STAFF  → conteúdo binário (Content-Type do arquivo; Cache-Control: private, max-age=86400;
 *                     ETag = sha256; Content-Disposition inline). Permissão por finalidade:
 *                       USER_PHOTO      → qualquer pessoa da equipe (aparece no ranking e no telão)
 *                       PAYMENT_RECEIPT → ADMIN e CASHIER: todos · LEADER: do próprio time e os seus ·
 *                                         SELLER: dos próprios pedidos e os que enviou. Visualização auditada.
 *                       REFUND_RECEIPT  → ADMIN, CASHIER, LEADER (time) e o vendedor do pedido
 *                       PRODUCT_LOGO    → qualquer pessoa da equipe
 *                     Sem permissão → 404 (não revela existência).
 *   PRODUCT_LOGO: envio só ADMIN e só imagem (PNG, JPEG ou WebP; nunca PDF/SVG). Leitura pública e imutável em
 *   GET /product-logos/:fileId (sem login; só arquivos PRODUCT_LOGO; Cache-Control public, max-age=31536000, immutable;
 *   X-Content-Type-Options nosniff; outro purpose ou inexistente → 404).
 *   A foto de perfil NÃO usa POST /files: vai por PUT /profile/photo (contracts/profile.ts).
 *
 * Limites: FILE_MAX_BYTES por arquivo; tipos FILE_ALLOWED_MIME_TYPES conferidos pelo CONTEÚDO (assinatura mágica),
 * não pela extensão. Foto não aceita PDF. A PWA comprime imagem para ~1600 px (comprovante) / 512 px (foto) antes.
 * Mesmo arquivo (sha256) enviado de novo pela mesma pessoa e finalidade devolve o registro existente (fila offline).
 */

export const FILE_MAX_BYTES = 5 * 1024 * 1024;
export const FILE_ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;
export const PHOTO_ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
/** Lado maior (px) para compressão no aparelho. */
export const RECEIPT_MAX_DIMENSION = 1600;
export const PHOTO_MAX_DIMENSION = 512;

export const fileMimeTypeSchema = z.enum(FILE_ALLOWED_MIME_TYPES);
export type FileMimeType = z.infer<typeof fileMimeTypeSchema>;

/** Campos de texto do multipart de POST /files (o arquivo vem no campo "file"). */
export const uploadFileFieldsSchema = z.object({
  purpose: z.enum(['PAYMENT_RECEIPT', 'REFUND_RECEIPT', 'PRODUCT_LOGO'], { error: 'Finalidade do arquivo inválida' }),
});
export type UploadFileFields = z.infer<typeof uploadFileFieldsSchema>;

export const storedFileMetaSchema = z.object({
  id: z.uuid(),
  purpose: filePurposeSchema,
  mimeType: fileMimeTypeSchema,
  sizeBytes: z.number().int(),
  sha256: z.string(),
  /** Caminho relativo para exibir/baixar: /api/v1/files/:id */
  url: z.string(),
  createdAt: isoDateTimeSchema,
});
export type StoredFileMeta = z.infer<typeof storedFileMetaSchema>;

/** Caminho público (relativo à origem) de um arquivo guardado. */
export function fileUrl(fileId: string): string {
  return `/api/v1/files/${fileId}`;
}
