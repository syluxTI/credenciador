import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type {
  CreateAreaParticipantResponse,
  CreateCustomerResponse,
  CustomerDetail,
  CustomerListResponse,
  RevealDocumentResponse,
} from '@credenciador/shared';
import { ROLE_GROUPS } from '@credenciador/shared';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { CurrentUser, Roles } from '../../common/decorators/index.js';
import { CustomersService } from './customers.service.js';
import {
  CreateCustomerRequestDto,
  CreateCustomerResponseDto,
  CustomerDetailDto,
  CustomerIdParamDto,
  CustomerListResponseDto,
  ListCustomersQueryDto,
  RevealDocumentResponseDto,
  UpdateCustomerRequestDto,
  CreateAreaParticipantRequestDto,
  CreateAreaParticipantResponseDto,
} from './dto.js';

/** Administração de clientes. (GET /customers/search pertence ao módulo da porta.) */
@ApiTags('customers')
@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  @Roles('ADMIN')
  @ZodResponse({ status: 200, type: CustomerListResponseDto, description: 'Clientes (paginado, documento mascarado)' })
  list(@Query() query: ListCustomersQueryDto): Promise<CustomerListResponse> {
    return this.customers.list(query);
  }

  @Post()
  @Roles(...ROLE_GROUPS.ALL_STAFF)
  @ZodResponse({
    status: 201,
    type: CreateCustomerResponseDto,
    description: 'Cliente cadastrado na hora (pessoa, ingresso e check-in de hoje)',
  })
  create(
    @Body() body: CreateCustomerRequestDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<CreateCustomerResponse> {
    return this.customers.create(body, user, request);
  }

  @Post('participants')
  @Roles('ADMIN', 'LEADER')
  @ZodResponse({
    status: 201,
    type: CreateAreaParticipantResponseDto,
    description: 'Participante por nome e área: ingresso emitido, pendente de credenciamento',
  })
  createAreaParticipant(
    @Body() body: CreateAreaParticipantRequestDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<CreateAreaParticipantResponse> {
    return this.customers.createAreaParticipant(body, user, request);
  }

  @Get(':id')
  @Roles('ADMIN')
  @ZodResponse({ status: 200, type: CustomerDetailDto, description: 'Detalhe do cliente' })
  detail(@Param() params: CustomerIdParamDto): Promise<CustomerDetail> {
    return this.customers.detail(params.id);
  }

  @Patch(':id')
  @Roles('ADMIN')
  @ZodResponse({ status: 200, type: CustomerDetailDto, description: 'Contato atualizado (auditado)' })
  update(
    @Param() params: CustomerIdParamDto,
    @Body() body: UpdateCustomerRequestDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<CustomerDetail> {
    return this.customers.update(params.id, body, user, request);
  }

  @Post(':id/reveal-document')
  @HttpCode(200)
  @Roles('ADMIN')
  @ZodResponse({ status: 200, type: RevealDocumentResponseDto, description: 'Documento completo (auditado)' })
  revealDocument(
    @Param() params: CustomerIdParamDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<RevealDocumentResponse> {
    return this.customers.revealDocument(params.id, user, request);
  }
}
