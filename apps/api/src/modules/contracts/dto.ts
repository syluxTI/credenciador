import {
  contractDataDocumentsSchema,
  contractDataSchema,
  contractListResponseSchema,
  idSchema,
  listContractsQuerySchema,
} from '@credenciador/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class ListContractsQueryDto extends createZodDto(listContractsQuerySchema) {}
export class ContractListResponseDto extends createZodDto(contractListResponseSchema) {}
export class ContractDataDto extends createZodDto(contractDataSchema) {}
export class ContractDataDocumentsDto extends createZodDto(contractDataDocumentsSchema) {}
export class ContractOrderParamDto extends createZodDto(z.object({ id: idSchema })) {}
