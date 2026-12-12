import { Body, Controller, Get, HttpCode, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type {
  CustomerSearchResponse,
  DoorCustomerListResponse,
  ValidateTicketRequest,
  ValidateTicketResponse,
  ValidationListResponse,
} from '@credenciador/shared';
import { ROLE_GROUPS, validateTicketRequestSchema } from '@credenciador/shared';
import type { Request } from 'express';
import { ZodResponse, ZodValidationPipe } from 'nestjs-zod';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { CurrentUser, Roles } from '../../common/decorators/index.js';
import {
  CustomerSearchQueryDto,
  CustomerSearchResponseDto,
  DoorCustomerListQueryDto,
  DoorCustomerListResponseDto,
  ListValidationsQueryDto,
  ValidateTicketResponseDto,
  ValidationListResponseDto,
} from './dto.js';
import { DoorQueryService } from './door-query.service.js';
import { ValidationEngine } from './validation-engine.service.js';

/** Rotas da porta. Estáticas: registradas antes das rotas /:id dos demais módulos (ver app.module.ts). */
@ApiTags('door')
@Controller()
export class DoorController {
  constructor(
    private readonly engine: ValidationEngine,
    private readonly queries: DoorQueryService,
  ) {}

  @Post('tickets/validate')
  @HttpCode(200)
  @Roles(...ROLE_GROUPS.CHECKIN)
  @ZodResponse({ status: 200, type: ValidateTicketResponseDto, description: 'Resultado da validação' })
  validate(
    @Body(new ZodValidationPipe(validateTicketRequestSchema)) body: ValidateTicketRequest,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<ValidateTicketResponse> {
    return this.engine.validate(body, user, request);
  }

  @Get('customers/search')
  @Roles(...ROLE_GROUPS.CHECKIN)
  @ZodResponse({ status: 200, type: CustomerSearchResponseDto, description: 'Busca de clientes da porta' })
  search(
    @Query() query: CustomerSearchQueryDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<CustomerSearchResponse> {
    return this.queries.searchCustomers(query, user, request);
  }

  @Get('customers/door-list')
  @Roles(...ROLE_GROUPS.CHECKIN)
  @ZodResponse({ status: 200, type: DoorCustomerListResponseDto, description: 'Lista de clientes do credenciador' })
  doorList(
    @Query() query: DoorCustomerListQueryDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<DoorCustomerListResponse> {
    return this.queries.listCustomers(query, user, request);
  }

  @Get('validations')
  @Roles(...ROLE_GROUPS.CHECKIN)
  @ZodResponse({ status: 200, type: ValidationListResponseDto, description: 'Histórico de credenciamentos' })
  listValidations(
    @Query() query: ListValidationsQueryDto,
    @CurrentUser() user: AuthUser,
  ): Promise<ValidationListResponse> {
    return this.queries.listValidations(query, user);
  }
}
