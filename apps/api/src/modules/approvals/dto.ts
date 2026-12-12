import {
  approvalListResponseSchema,
  attachRefundReceiptRequestSchema,
  cancellationRequestSchema,
  decideApprovalRequestSchema,
  decidePaymentApprovalRequestSchema,
  paymentApprovalSchema,
  discountRequestSchema,
  idSchema,
  listApprovalsQuerySchema,
  requestCancellationRequestSchema,
  requestDiscountRequestSchema,
} from '@credenciador/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class DiscountRequestDto extends createZodDto(discountRequestSchema) {}
export class CancellationRequestDto extends createZodDto(cancellationRequestSchema) {}
export class ApprovalListResponseDto extends createZodDto(approvalListResponseSchema) {}
export class ListApprovalsQueryDto extends createZodDto(listApprovalsQuerySchema) {}
export class RequestDiscountRequestDto extends createZodDto(requestDiscountRequestSchema) {}
export class RequestCancellationRequestDto extends createZodDto(requestCancellationRequestSchema) {}
export class DecideApprovalRequestDto extends createZodDto(decideApprovalRequestSchema) {}
export class AttachRefundReceiptRequestDto extends createZodDto(attachRefundReceiptRequestSchema) {}
export class IdParamDto extends createZodDto(z.object({ id: idSchema })) {}
export class PaymentApprovalDto extends createZodDto(paymentApprovalSchema) {}
export class DecidePaymentApprovalRequestDto extends createZodDto(decidePaymentApprovalRequestSchema) {}
