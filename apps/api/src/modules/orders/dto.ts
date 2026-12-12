import {
  changeOrderSellerRequestSchema,
  createOrderRequestSchema,
  idSchema,
  listOrdersQuerySchema,
  orderDetailSchema,
  orderListResponseSchema,
  setOrderPartnerRequestSchema,
  setOrderSecondSeatRequestSchema,
  updateOrderItemsRequestSchema,
  updateOrderPricesRequestSchema,
} from '@credenciador/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class OrderDetailDto extends createZodDto(orderDetailSchema) {}
export class OrderListResponseDto extends createZodDto(orderListResponseSchema) {}
export class ListOrdersQueryDto extends createZodDto(listOrdersQuerySchema) {}
export class CreateOrderRequestDto extends createZodDto(createOrderRequestSchema) {}
export class UpdateOrderItemsRequestDto extends createZodDto(updateOrderItemsRequestSchema) {}
export class ChangeOrderSellerRequestDto extends createZodDto(changeOrderSellerRequestSchema) {}
export class OrderIdParamDto extends createZodDto(z.object({ id: idSchema })) {}
export class SetOrderPartnerRequestDto extends createZodDto(setOrderPartnerRequestSchema) {}
export class SetOrderSecondSeatRequestDto extends createZodDto(setOrderSecondSeatRequestSchema) {}
export class UpdateOrderPricesRequestDto extends createZodDto(updateOrderPricesRequestSchema) {}
