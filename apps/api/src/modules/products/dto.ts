import {
  createProductRequestSchema,
  idSchema,
  listProductsQuerySchema,
  productListResponseSchema,
  productSchema,
  updateProductRequestSchema,
} from '@credenciador/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class ProductDto extends createZodDto(productSchema) {}
export class ProductListResponseDto extends createZodDto(productListResponseSchema) {}
export class ListProductsQueryDto extends createZodDto(listProductsQuerySchema) {}
export class CreateProductRequestDto extends createZodDto(createProductRequestSchema) {}
export class UpdateProductRequestDto extends createZodDto(updateProductRequestSchema) {}
export class ProductIdParamDto extends createZodDto(z.object({ id: idSchema })) {}
