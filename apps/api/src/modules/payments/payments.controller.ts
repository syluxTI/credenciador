import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ROLE_GROUPS, type OrderDetail, type Payment, type PaymentListResponse, type RegisterPaymentResponse } from '@credenciador/shared';
import type { Request, Response } from 'express';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { CurrentUser, Roles } from '../../common/decorators/index.js';
import {
  ConfirmDownPaymentRequestDto,
  IdParamDto,
  OrderDetailDto,
  ListPaymentsQueryDto,
  PaymentDto,
  PaymentListResponseDto,
  ReconcilePaymentRequestDto,
  RegisterPaymentRequestDto,
  RegisterPaymentResponseDto,
} from './dto.js';
import { PaymentsService } from './payments.service.js';

/** Pagamentos (F10). O escopo do pedido (vendedor só os seus) é conferido no serviço. */
@ApiTags('payments')
@Controller()
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post('orders/:id/payments')
  @HttpCode(201)
  @Roles(...ROLE_GROUPS.CLIENT_DESK)
  @ZodResponse({ status: 201, type: RegisterPaymentResponseDto, description: 'Pagamento registrado (200 com replayed=true se repetido)' })
  async register(
    @Param() params: IdParamDto,
    @Body() body: RegisterPaymentRequestDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RegisterPaymentResponse> {
    const result = await this.payments.register(params.id, body, user, request);
    if (result.replayed) res.status(200);
    return result;
  }

  @Post('orders/:id/down-payment')
  @HttpCode(200)
  @Roles(...ROLE_GROUPS.CLIENT_DESK)
  @ZodResponse({ status: 200, type: OrderDetailDto, description: 'Entrada confirmada (saldo parcelado)' })
  confirmDownPayment(
    @Param() params: IdParamDto,
    @Body() body: ConfirmDownPaymentRequestDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<OrderDetail> {
    return this.payments.confirmDownPayment(params.id, body, user, request);
  }

  @Get('payments')
  @Roles('CASHIER', 'ADMIN')
  @ZodResponse({ status: 200, type: PaymentListResponseDto, description: 'Pagamentos para conferência' })
  list(@Query() query: ListPaymentsQueryDto): Promise<PaymentListResponse> {
    return this.payments.list(query);
  }

  @Post('payments/:id/reconcile')
  @HttpCode(200)
  @Roles(...ROLE_GROUPS.ADMIN)
  @ZodResponse({ status: 200, type: PaymentDto, description: 'Conferência registrada' })
  reconcile(
    @Param() params: IdParamDto,
    @Body() body: ReconcilePaymentRequestDto,
    @CurrentUser() admin: AuthUser,
    @Req() request: Request,
  ): Promise<Payment> {
    return this.payments.reconcile(params.id, body, admin, request);
  }
}
