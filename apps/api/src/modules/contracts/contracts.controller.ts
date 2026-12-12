import { Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ROLE_GROUPS, type ContractData, type ContractDataDocuments, type ContractListResponse } from '@credenciador/shared';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { CurrentUser, Roles } from '../../common/decorators/index.js';
import { ContractsService } from './contracts.service.js';
import {
  ContractDataDocumentsDto,
  ContractDataDto,
  ContractListResponseDto,
  ContractOrderParamDto,
  ListContractsQueryDto,
} from './dto.js';

/** Lista de contratos (só ADMIN). */
@ApiTags('contracts')
@Controller('contracts')
export class ContractsController {
  constructor(private readonly contracts: ContractsService) {}

  @Get()
  @Roles(...ROLE_GROUPS.ADMIN)
  @ZodResponse({ status: 200, type: ContractListResponseDto, description: 'Pedidos fechados com a etapa do contrato' })
  list(@Query() query: ListContractsQueryDto): Promise<ContractListResponse> {
    return this.contracts.list(query);
  }
}

/** Dados de contrato de um pedido (rotas sob /orders/:id). */
@ApiTags('contracts')
@Controller('orders')
export class OrderContractDataController {
  constructor(private readonly contracts: ContractsService) {}

  @Get(':id/contract-data')
  @Roles(...ROLE_GROUPS.CLIENT_DESK)
  @ZodResponse({ status: 200, type: ContractDataDto, description: 'Respostas do formulário (documentos mascarados)' })
  get(@Param() params: ContractOrderParamDto, @CurrentUser() user: AuthUser): Promise<ContractData> {
    return this.contracts.get(params.id, user);
  }

  @Post(':id/contract-data/reveal')
  @HttpCode(200)
  @Roles(...ROLE_GROUPS.ADMIN)
  @ZodResponse({ status: 200, type: ContractDataDocumentsDto, description: 'Documentos completos (auditado)' })
  reveal(@Param() params: ContractOrderParamDto, @CurrentUser() user: AuthUser, @Req() request: Request): Promise<ContractDataDocuments> {
    return this.contracts.reveal(params.id, user, request);
  }
}
