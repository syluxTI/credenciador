import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ROLE_GROUPS, type Product, type ProductListResponse } from '@credenciador/shared';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { CurrentUser, Roles } from '../../common/decorators/index.js';
import {
  CreateProductRequestDto,
  ListProductsQueryDto,
  ProductDto,
  ProductIdParamDto,
  ProductListResponseDto,
  UpdateProductRequestDto,
} from './dto.js';
import { ProductsService } from './products.service.js';

/** Cardápio (F7): ver = toda a equipe; editar = ADMIN. */
@ApiTags('products')
@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  @Roles(...ROLE_GROUPS.ALL_STAFF)
  @ZodResponse({ status: 200, type: ProductListResponseDto, description: 'Cardápio com vagas restantes' })
  list(@Query() query: ListProductsQueryDto, @CurrentUser() user: AuthUser): Promise<ProductListResponse> {
    return this.products.list(query, user);
  }

  @Get(':id')
  @Roles(...ROLE_GROUPS.ALL_STAFF)
  @ZodResponse({ status: 200, type: ProductDto, description: 'Produto' })
  get(@Param() params: ProductIdParamDto, @CurrentUser() user: AuthUser): Promise<Product> {
    return this.products.get(params.id, user);
  }

  @Post()
  @Roles(...ROLE_GROUPS.ADMIN)
  @ZodResponse({ status: 201, type: ProductDto, description: 'Produto criado' })
  create(@Body() body: CreateProductRequestDto, @CurrentUser() actor: AuthUser, @Req() request: Request): Promise<Product> {
    return this.products.create(body, actor, request);
  }

  @Patch(':id')
  @Roles(...ROLE_GROUPS.ADMIN)
  @ZodResponse({ status: 200, type: ProductDto, description: 'Produto atualizado' })
  update(
    @Param() params: ProductIdParamDto,
    @Body() body: UpdateProductRequestDto,
    @CurrentUser() actor: AuthUser,
    @Req() request: Request,
  ): Promise<Product> {
    return this.products.update(params.id, body, actor, request);
  }
}
