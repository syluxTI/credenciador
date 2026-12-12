import {
  idSchema,
  importListResponseSchema,
  importMappingSchema,
  importOptionsSchema,
  importRowListResponseSchema,
  importSchema,
  listImportRowsQuerySchema,
  listImportsQuerySchema,
} from '@credenciador/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/**
 * Variante das opções sem `transform` (o gerador de OpenAPI não representa transformações). O serviço reaplica
 * importOptionsSchema do contrato, que normaliza "" -> null; o formato de entrada e saída é o mesmo.
 */
const docOptionsSchema = importOptionsSchema.extend({
  defaultCategory: z.string().trim().max(80, 'Categoria muito longa').nullable().optional(),
});
const importResponseSchema = importSchema.extend({ options: docOptionsSchema.nullable() });
const setMappingBodySchema = z.object({
  mapping: importMappingSchema,
  options: docOptionsSchema.default({ mode: 'TICKETS', source: 'SPREADSHEET', defaultOrigin: 'SALE', createMissing: false, updateExisting: true, allowHolderChange: false, headerRow: 1 }),
});

export class ImportDto extends createZodDto(importResponseSchema) {}
export class ImportListResponseDto extends createZodDto(importListResponseSchema) {}
export class ImportRowListResponseDto extends createZodDto(importRowListResponseSchema) {}
export class ListImportsQueryDto extends createZodDto(listImportsQuerySchema) {}
export class ListImportRowsQueryDto extends createZodDto(listImportRowsQuerySchema) {}
export class SetImportMappingDto extends createZodDto(setMappingBodySchema) {}
export class ImportIdParamDto extends createZodDto(z.object({ id: idSchema })) {}
