import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  orderFormLookupRequestSchema,
  type OrderFormLookupRequest,
  type OrderFormLookupResponse,
  type OrderFormPrefill,
  type OrderFormSubmitResponse,
} from '@credenciador/shared';
import type { Request } from 'express';
import { ZodResponse, ZodValidationPipe } from 'nestjs-zod';
import { Public } from '../../common/decorators/index.js';
import {
  OrderFormInspectRequestDto,
  OrderFormLookupResponseDto,
  OrderFormPrefillDto,
  OrderFormSubmitRequestDto,
  OrderFormSubmitResponseDto,
} from './dto.js';
import { OrderFormService } from './order-form.service.js';

/** Formulário público de fechamento (F9). Sem sessão; limite de taxa por IP e por token no serviço. */
@ApiTags('order-form')
@Controller('public/order-form')
export class OrderFormController {
  constructor(private readonly form: OrderFormService) {}

  @Post('inspect')
  @Public()
  @HttpCode(200)
  @ZodResponse({ status: 200, type: OrderFormPrefillDto, description: 'Dados do pedido e pré-preenchimento (documento mascarado)' })
  inspect(@Body() body: OrderFormInspectRequestDto, @Req() request: Request): Promise<OrderFormPrefill> {
    return this.form.inspect(body.token, request);
  }

  @Post('lookup')
  @Public()
  @HttpCode(200)
  @ZodResponse({ status: 200, type: OrderFormLookupResponseDto, description: 'Consulta de CEP (ViaCEP) ou CNPJ (BrasilAPI)' })
  lookup(@Body(new ZodValidationPipe(orderFormLookupRequestSchema)) body: OrderFormLookupRequest, @Req() request: Request): Promise<OrderFormLookupResponse> {
    return this.form.lookup(body, request);
  }

  @Post('submit')
  @Public()
  @HttpCode(200)
  @ZodResponse({ status: 200, type: OrderFormSubmitResponseDto, description: 'Dados do contrato recebidos' })
  submit(@Body() body: OrderFormSubmitRequestDto, @Req() request: Request): Promise<OrderFormSubmitResponse> {
    return this.form.submit(body, request);
  }
}
