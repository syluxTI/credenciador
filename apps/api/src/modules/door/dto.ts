import {
  customerSearchQuerySchema,
  customerSearchResponseSchema,
  doorCustomerListQuerySchema,
  doorCustomerListResponseSchema,
  listValidationsQuerySchema,
  validateTicketResponseSchema,
  validationListResponseSchema,
} from '@credenciador/shared';
import { createZodDto } from 'nestjs-zod';

// Uniões discriminadas não viram classe: validamos a entrada com o pipe explícito e a saída com o DTO funcional.
export const ValidateTicketResponseDto = createZodDto(validateTicketResponseSchema);
export class CustomerSearchQueryDto extends createZodDto(customerSearchQuerySchema) {}
export class CustomerSearchResponseDto extends createZodDto(customerSearchResponseSchema) {}
export class ListValidationsQueryDto extends createZodDto(listValidationsQuerySchema) {}
export class ValidationListResponseDto extends createZodDto(validationListResponseSchema) {}
export class DoorCustomerListQueryDto extends createZodDto(doorCustomerListQuerySchema) {}
export class DoorCustomerListResponseDto extends createZodDto(doorCustomerListResponseSchema) {}
