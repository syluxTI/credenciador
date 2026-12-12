import {
  orderFormInspectRequestSchema,
  orderFormLookupResponseSchema,
  orderFormPrefillSchema,
  orderFormSubmitRequestSchema,
  orderFormSubmitResponseSchema,
} from '@credenciador/shared';
import { createZodDto } from 'nestjs-zod';

export class OrderFormInspectRequestDto extends createZodDto(orderFormInspectRequestSchema) {}
export class OrderFormPrefillDto extends createZodDto(orderFormPrefillSchema) {}
export class OrderFormSubmitRequestDto extends createZodDto(orderFormSubmitRequestSchema) {}
export class OrderFormSubmitResponseDto extends createZodDto(orderFormSubmitResponseSchema) {}
export const OrderFormLookupResponseDto = createZodDto(orderFormLookupResponseSchema);
