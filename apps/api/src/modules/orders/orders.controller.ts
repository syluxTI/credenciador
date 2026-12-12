import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ROLE_GROUPS, type OrderDetail, type OrderListResponse } from '@credenciador/shared';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { CurrentUser, Roles } from '../../common/decorators/index.js';
import {
  ChangeOrderSellerRequestDto,
  CreateOrderRequestDto,
  ListOrdersQueryDto,
  OrderDetailDto,
  OrderIdParamDto,
  OrderListResponseDto,
  SetOrderPartnerRequestDto,
  SetOrderSecondSeatRequestDto,
  UpdateOrderItemsRequestDto,
  UpdateOrderPricesRequestDto,
} from './dto.js';
import { OrdersService } from './orders.service.js';

/**
 * Pedidos e tag (F8). Escopo por objeto conferido no serviço (OrderAccessPolicy): quem não pode ver recebe 404.
 * `POST /orders` aceita SALES ou CASHIER_DESK (com `direct=true`); o serviço confere o perfil certo.
 */
@ApiTags('orders')
@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Post()
  @Roles(...ROLE_GROUPS.CLIENT_DESK)
  @ZodResponse({ status: 201, type: OrderDetailDto, description: 'Pedido criado (aberto, ou fechado na venda sem credenciamento)' })
  create(@Body() body: CreateOrderRequestDto, @CurrentUser() user: AuthUser, @Req() request: Request): Promise<OrderDetail> {
    return this.orders.create(body, user, request);
  }

  @Get()
  @Roles(...ROLE_GROUPS.CLIENT_DESK)
  @ZodResponse({ status: 200, type: OrderListResponseDto, description: 'Pedidos no escopo do perfil' })
  list(@Query() query: ListOrdersQueryDto, @CurrentUser() user: AuthUser): Promise<OrderListResponse> {
    return this.orders.list(query, user);
  }

  @Get(':id')
  @Roles(...ROLE_GROUPS.CLIENT_DESK)
  @ZodResponse({ status: 200, type: OrderDetailDto, description: 'Pedido' })
  get(@Param() params: OrderIdParamDto, @CurrentUser() user: AuthUser): Promise<OrderDetail> {
    return this.orders.get(params.id, user);
  }

  @Put(':id/items')
  @Roles(...ROLE_GROUPS.SALES)
  @ZodResponse({ status: 200, type: OrderDetailDto, description: 'Itens substituídos (preço do cardápio)' })
  updateItems(
    @Param() params: OrderIdParamDto,
    @Body() body: UpdateOrderItemsRequestDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<OrderDetail> {
    return this.orders.updateItems(params.id, body, user, request);
  }

  @Put(':id/partner')
  @Roles(...ROLE_GROUPS.SALES)
  @ZodResponse({ status: 200, type: OrderDetailDto, description: 'Sócio marcado/desmarcado (+30%), pedido recalculado' })
  setPartner(
    @Param() params: OrderIdParamDto,
    @Body() body: SetOrderPartnerRequestDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<OrderDetail> {
    return this.orders.setPartner(params.id, body, user, request);
  }

  @Put(':id/second-seat')
  @Roles(...ROLE_GROUPS.SALES)
  @ZodResponse({ status: 200, type: OrderDetailDto, description: 'Segunda cadeira marcada/desmarcada (+50%), pedido recalculado' })
  setSecondSeat(
    @Param() params: OrderIdParamDto,
    @Body() body: SetOrderSecondSeatRequestDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<OrderDetail> {
    return this.orders.setSecondSeat(params.id, body, user, request);
  }

  @Put(':id/prices')
  @Roles(...ROLE_GROUPS.ADMIN)
  @ZodResponse({ status: 200, type: OrderDetailDto, description: 'Valores negociados por item (auditado, com motivo)' })
  updatePrices(
    @Param() params: OrderIdParamDto,
    @Body() body: UpdateOrderPricesRequestDto,
    @CurrentUser() admin: AuthUser,
    @Req() request: Request,
  ): Promise<OrderDetail> {
    return this.orders.updatePrices(params.id, body, admin, request);
  }

  @Post(':id/close')
  @HttpCode(200)
  @Roles(...ROLE_GROUPS.SALES)
  @ZodResponse({ status: 200, type: OrderDetailDto, description: 'Pedido fechado com a tag de quem fechou' })
  close(@Param() params: OrderIdParamDto, @CurrentUser() user: AuthUser, @Req() request: Request): Promise<OrderDetail> {
    return this.orders.close(params.id, user, request);
  }

  @Post(':id/form-link/renew')
  @HttpCode(200)
  @Roles(...ROLE_GROUPS.CLIENT_DESK)
  @ZodResponse({ status: 200, type: OrderDetailDto, description: 'Validade do link do formulário renovada por 7 dias' })
  renewFormLink(@Param() params: OrderIdParamDto, @CurrentUser() user: AuthUser, @Req() request: Request): Promise<OrderDetail> {
    return this.orders.renewFormLink(params.id, user, request);
  }

  @Post(':id/discard')
  @HttpCode(200)
  @Roles(...ROLE_GROUPS.CLIENT_DESK)
  @ZodResponse({ status: 200, type: OrderDetailDto, description: 'Pedido aberto descartado' })
  discard(@Param() params: OrderIdParamDto, @CurrentUser() user: AuthUser, @Req() request: Request): Promise<OrderDetail> {
    return this.orders.discard(params.id, user, request);
  }

  @Patch(':id/seller')
  @Roles(...ROLE_GROUPS.ADMIN)
  @ZodResponse({ status: 200, type: OrderDetailDto, description: 'Tag trocada (auditada, com motivo)' })
  changeSeller(
    @Param() params: OrderIdParamDto,
    @Body() body: ChangeOrderSellerRequestDto,
    @CurrentUser() admin: AuthUser,
    @Req() request: Request,
  ): Promise<OrderDetail> {
    return this.orders.changeSeller(params.id, body, admin, request);
  }

  @Post(':id/contract-signed')
  @HttpCode(200)
  @Roles(...ROLE_GROUPS.ADMIN)
  @ZodResponse({ status: 200, type: OrderDetailDto, description: 'Contrato marcado como assinado' })
  contractSigned(@Param() params: OrderIdParamDto, @CurrentUser() admin: AuthUser, @Req() request: Request): Promise<OrderDetail> {
    return this.orders.markContractSigned(params.id, admin, request);
  }
}
