import {
  confirmDownPaymentRequestSchema,
  idSchema,
  orderDetailSchema,
  listPaymentsQuerySchema,
  paymentListResponseSchema,
  paymentSchema,
  reconcilePaymentRequestSchema,
  registerPaymentRequestSchema,
  registerPaymentResponseSchema,
} from '@credenciador/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/**
 * O comprovante é validado no serviço (RECEIPT_REQUIRED, conforme o contrato de erros); por isso o campo é opcional
 * aqui. Todo o resto vem do schema do contrato.
 */
export const registerPaymentBodySchema = registerPaymentRequestSchema.extend({ receiptFileId: idSchema.nullish() });
export type RegisterPaymentBody = z.infer<typeof registerPaymentBodySchema>;

export class RegisterPaymentRequestDto extends createZodDto(registerPaymentBodySchema) {}
export class RegisterPaymentResponseDto extends createZodDto(registerPaymentResponseSchema) {}
export class PaymentDto extends createZodDto(paymentSchema) {}
export class ListPaymentsQueryDto extends createZodDto(listPaymentsQuerySchema) {}
export class PaymentListResponseDto extends createZodDto(paymentListResponseSchema) {}
export class ReconcilePaymentRequestDto extends createZodDto(reconcilePaymentRequestSchema) {}
export class IdParamDto extends createZodDto(z.object({ id: idSchema })) {}
export class ConfirmDownPaymentRequestDto extends createZodDto(confirmDownPaymentRequestSchema) {}
export class OrderDetailDto extends createZodDto(orderDetailSchema) {}
