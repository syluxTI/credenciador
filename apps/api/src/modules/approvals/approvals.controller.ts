import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  ROLE_GROUPS,
  type ApprovalListResponse,
  type CancellationRequest,
  type DiscountRequest,
  type PaymentApproval,
} from '@credenciador/shared';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { CurrentUser, Roles } from '../../common/decorators/index.js';
import { ApprovalsService } from './approvals.service.js';
import {
  ApprovalListResponseDto,
  AttachRefundReceiptRequestDto,
  CancellationRequestDto,
  DecideApprovalRequestDto,
  DecidePaymentApprovalRequestDto,
  PaymentApprovalDto,
  DiscountRequestDto,
  IdParamDto,
  ListApprovalsQueryDto,
  RequestCancellationRequestDto,
  RequestDiscountRequestDto,
} from './dto.js';

/** Aprovações (F8, F11, F18). Pedir: CLIENT_DESK; decidir: APPROVERS (líder só o time); estorno: caixa/admin. */
@ApiTags('approvals')
@Controller()
export class ApprovalsController {
  constructor(private readonly approvals: ApprovalsService) {}

  @Post('orders/:id/discount-requests')
  @Roles(...ROLE_GROUPS.CLIENT_DESK)
  @ZodResponse({ status: 201, type: DiscountRequestDto, description: 'Pedido de desconto criado' })
  requestDiscount(
    @Param() params: IdParamDto,
    @Body() body: RequestDiscountRequestDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<DiscountRequest> {
    return this.approvals.requestDiscount(params.id, body, user, request);
  }

  @Post('orders/:id/cancellation-requests')
  @Roles(...ROLE_GROUPS.CLIENT_DESK)
  @ZodResponse({ status: 201, type: CancellationRequestDto, description: 'Pedido de cancelamento criado' })
  requestCancellation(
    @Param() params: IdParamDto,
    @Body() body: RequestCancellationRequestDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<CancellationRequest> {
    return this.approvals.requestCancellation(params.id, body, user, request);
  }

  @Post('discount-requests/:id/withdraw')
  @HttpCode(200)
  @Roles(...ROLE_GROUPS.CLIENT_DESK)
  @ZodResponse({ status: 200, type: DiscountRequestDto, description: 'Pedido de desconto retirado' })
  withdrawDiscount(@Param() params: IdParamDto, @CurrentUser() user: AuthUser, @Req() request: Request): Promise<DiscountRequest> {
    return this.approvals.withdrawDiscount(params.id, user, request);
  }

  @Post('cancellation-requests/:id/withdraw')
  @HttpCode(200)
  @Roles(...ROLE_GROUPS.CLIENT_DESK)
  @ZodResponse({ status: 200, type: CancellationRequestDto, description: 'Pedido de cancelamento retirado' })
  withdrawCancellation(
    @Param() params: IdParamDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<CancellationRequest> {
    return this.approvals.withdrawCancellation(params.id, user, request);
  }

  @Get('approvals')
  @Roles(...ROLE_GROUPS.APPROVERS)
  @ZodResponse({ status: 200, type: ApprovalListResponseDto, description: 'Fila de aprovações do escopo' })
  list(@Query() query: ListApprovalsQueryDto, @CurrentUser() user: AuthUser): Promise<ApprovalListResponse> {
    return this.approvals.list(query, user);
  }

  @Post('approvals/discounts/:id/decision')
  @HttpCode(200)
  @Roles(...ROLE_GROUPS.APPROVERS)
  @ZodResponse({ status: 200, type: DiscountRequestDto, description: 'Decisão do desconto' })
  decideDiscount(
    @Param() params: IdParamDto,
    @Body() body: DecideApprovalRequestDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<DiscountRequest> {
    return this.approvals.decideDiscount(params.id, body, user, request);
  }

  @Post('approvals/payments/:id/decision')
  @HttpCode(200)
  @Roles(...ROLE_GROUPS.APPROVERS)
  @ZodResponse({ status: 200, type: PaymentApprovalDto, description: 'Decisão do pagamento' })
  decidePayment(
    @Param() params: IdParamDto,
    @Body() body: DecidePaymentApprovalRequestDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<PaymentApproval> {
    return this.approvals.decidePayment(params.id, body, user, request);
  }

  @Post('approvals/cancellations/:id/decision')
  @HttpCode(200)
  @Roles(...ROLE_GROUPS.APPROVERS)
  @ZodResponse({ status: 200, type: CancellationRequestDto, description: 'Decisão do cancelamento' })
  decideCancellation(
    @Param() params: IdParamDto,
    @Body() body: DecideApprovalRequestDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<CancellationRequest> {
    return this.approvals.decideCancellation(params.id, body, user, request);
  }

  @Post('cancellation-requests/:id/refund-receipt')
  @HttpCode(200)
  @Roles(...ROLE_GROUPS.CASHIER_DESK)
  @ZodResponse({ status: 200, type: CancellationRequestDto, description: 'Comprovante do estorno anexado' })
  attachRefundReceipt(
    @Param() params: IdParamDto,
    @Body() body: AttachRefundReceiptRequestDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<CancellationRequest> {
    return this.approvals.attachRefundReceipt(params.id, body.fileId, user, request);
  }
}
