import {
  createCustomerRequestSchema,
  createCustomerResponseSchema,
  createAreaParticipantRequestSchema,
  createAreaParticipantResponseSchema,
  customerDetailSchema,
  customerListResponseSchema,
  idSchema,
  listCustomersQuerySchema,
  revealDocumentResponseSchema,
  updateCustomerRequestSchema,
} from '@credenciador/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class ListCustomersQueryDto extends createZodDto(listCustomersQuerySchema) {}
export class CustomerListResponseDto extends createZodDto(customerListResponseSchema) {}
export class CustomerDetailDto extends createZodDto(customerDetailSchema) {}
export class UpdateCustomerRequestDto extends createZodDto(updateCustomerRequestSchema) {}
export class RevealDocumentResponseDto extends createZodDto(revealDocumentResponseSchema) {}
export class CustomerIdParamDto extends createZodDto(z.object({ id: idSchema })) {}
export class CreateCustomerRequestDto extends createZodDto(createCustomerRequestSchema) {}
export class CreateCustomerResponseDto extends createZodDto(createCustomerResponseSchema) {}
export class CreateAreaParticipantRequestDto extends createZodDto(createAreaParticipantRequestSchema) {}
export class CreateAreaParticipantResponseDto extends createZodDto(createAreaParticipantResponseSchema) {}
