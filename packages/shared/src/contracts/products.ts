import { z } from 'zod';
import {
  idSchema,
  isoDateTimeInputSchema,
  isoDateTimeSchema,
  optionalTextSchema,
  positiveCentsSchema,
} from '../fields.js';

/**
 * CARDÁPIO (F7) — telas Cardapio.dc.html e Pedido.dc.html. O cardápio é a "carta magna": o vendedor nunca digita preço.
 *
 *   GET   /products          ALL_STAFF → ProductListResponse  (ativos; ?includeInactive=true só ADMIN)
 *   GET   /products/:id      ALL_STAFF → Product
 *   POST  /products          ADMIN     → 201 Product  (auditoria product.created)
 *   PATCH /products/:id      ADMIN     → Product      (auditoria product.updated; desativar = isActive false)
 *
 * Logos: o admin envia a imagem oficial (POST /files com purpose PRODUCT_LOGO: PNG, JPEG ou WebP; só ADMIN) e grava o id em
 *   logoFileId. A imagem é pública e imutável em GET /product-logos/:fileId (logoUrl). Sem logo enviado, vale o logo
 *   embarcado (logoKey, PRODUCT_LOGO_KEYS); sem nenhum, a tela mostra o nome.
 *   Dois logos por tema: logoFileId/logoUrl é o do TEMA ESCURO (padrão do app); logoLightFileId/logoLightUrl, opcional,
 *   é o do TEMA CLARO (mesmo envio PRODUCT_LOGO). Sem o claro, a PWA gera a versão clara a partir do escuro.
 * Vagas restantes = seats − itens em pedidos CLOSED/FORM_FILLED/PAID/CONTRACT_SIGNED (null quando seats é null).
 * Alterar preço não muda pedidos existentes (o item guarda o preço do momento).
 */

/** Logos oficiais disponíveis em apps/web (assets da BRL). Nunca inventar logo. */
export const PRODUCT_LOGO_KEYS = ['vanguard', 'iron'] as const;
export const productLogoKeySchema = z.enum(PRODUCT_LOGO_KEYS);
export type ProductLogoKey = z.infer<typeof productLogoKeySchema>;

export const productSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  logoKey: productLogoKeySchema.nullable(),
  /** Logo enviado pelo admin (id do arquivo) e o endereço público da imagem; têm prioridade sobre logoKey. */
  logoFileId: z.uuid().nullable(),
  logoUrl: z.string().nullable(),
  /** Logo enviado para o TEMA CLARO (opcional): id do arquivo e endereço público. */
  logoLightFileId: z.uuid().nullable(),
  logoLightUrl: z.string().nullable(),
  description: z.string().nullable(),
  cashPriceCents: z.number().int(),
  installmentPriceCents: z.number().int().nullable(),
  maxInstallments: z.number().int().nullable(),
  listCashPriceCents: z.number().int().nullable(),
  listInstallmentPriceCents: z.number().int().nullable(),
  /** "O que entrega": lista real do contrato. */
  deliverables: z.array(z.string()),
  seats: z.number().int().nullable(),
  seatsRemaining: z.number().int().nullable(),
  validUntil: isoDateTimeSchema.nullable(),
  isActive: z.boolean(),
  /** Ativo, dentro da validade e com vaga: pode entrar em pedido novo. */
  isAvailable: z.boolean(),
  secondSeatEnabled: z.boolean(),
  sortOrder: z.number().int(),
  updatedAt: isoDateTimeSchema,
});
export type Product = z.infer<typeof productSchema>;

export const listProductsQuerySchema = z.object({
  includeInactive: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
  eventId: idSchema.optional(),
});
export type ListProductsQuery = z.infer<typeof listProductsQuerySchema>;

export const productListResponseSchema = z.object({
  items: z.array(productSchema),
  /** "Condições válidas de 20 a 26/11" (janela da meta do evento). */
  validFrom: z.string().nullable(),
  validTo: z.string().nullable(),
});
export type ProductListResponse = z.infer<typeof productListResponseSchema>;

const deliverablesSchema = z
  .array(z.string().trim().min(1, 'Item vazio').max(200, 'Item muito longo'))
  .max(30, 'Itens demais');

export const createProductRequestSchema = z
  .object({
    name: z.string().trim().min(2, 'Informe o nome do produto').max(80, 'Nome muito longo'),
    logoKey: productLogoKeySchema.nullable().optional(),
    /** Arquivo enviado com purpose PRODUCT_LOGO; null remove o logo enviado. */
    logoFileId: z.uuid().nullable().optional(),
    /** Logo do tema claro (purpose PRODUCT_LOGO); null remove. */
    logoLightFileId: z.uuid().nullable().optional(),
    description: optionalTextSchema(500).optional(),
    cashPriceCents: positiveCentsSchema,
    installmentPriceCents: positiveCentsSchema.nullable().optional(),
    maxInstallments: z.number().int().min(1).max(36).nullable().optional(),
    listCashPriceCents: positiveCentsSchema.nullable().optional(),
    listInstallmentPriceCents: positiveCentsSchema.nullable().optional(),
    deliverables: deliverablesSchema.default([]),
    seats: z.number().int().min(0).max(100_000).nullable().optional(),
    validUntil: isoDateTimeInputSchema.nullable().optional(),
    isActive: z.boolean().default(true),
    secondSeatEnabled: z.boolean().default(false),
    sortOrder: z.number().int().min(0).max(1000).default(0),
  })
  .refine((data) => data.installmentPriceCents == null || data.maxInstallments != null, {
    path: ['maxInstallments'],
    error: 'Informe o número máximo de parcelas',
  });
export type CreateProductRequest = z.infer<typeof createProductRequestSchema>;
export type CreateProductInput = z.input<typeof createProductRequestSchema>;

export const updateProductRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    logoKey: productLogoKeySchema.nullable().optional(),
    logoFileId: z.uuid().nullable().optional(),
    logoLightFileId: z.uuid().nullable().optional(),
    description: optionalTextSchema(500).optional(),
    cashPriceCents: positiveCentsSchema.optional(),
    installmentPriceCents: positiveCentsSchema.nullable().optional(),
    maxInstallments: z.number().int().min(1).max(36).nullable().optional(),
    listCashPriceCents: positiveCentsSchema.nullable().optional(),
    listInstallmentPriceCents: positiveCentsSchema.nullable().optional(),
    deliverables: deliverablesSchema.optional(),
    seats: z.number().int().min(0).max(100_000).nullable().optional(),
    validUntil: isoDateTimeInputSchema.nullable().optional(),
    isActive: z.boolean().optional(),
    secondSeatEnabled: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(1000).optional(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    error: 'Nenhuma alteração informada',
  });
export type UpdateProductRequest = z.infer<typeof updateProductRequestSchema>;
export type UpdateProductInput = z.input<typeof updateProductRequestSchema>;

/** Referência curta de produto usada em pedidos, ranking e avisos. */
export const productRefSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  logoKey: productLogoKeySchema.nullable(),
  /** Endereço público do logo enviado (GET /product-logos/:fileId); tem prioridade sobre logoKey. */
  logoUrl: z.string().nullable(),
  /** Logo enviado para o tema claro (opcional). */
  logoLightUrl: z.string().nullable(),
});
export type ProductRef = z.infer<typeof productRefSchema>;
