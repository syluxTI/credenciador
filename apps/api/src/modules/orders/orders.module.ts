import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module.js';
import { ProductsModule } from '../products/products.module.js';
import { OrderEventsService } from './order-events.service.js';
import { OrderViewService } from './order-view.service.js';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';

/** Pedidos (/orders*). Exporta a montagem de respostas e os efeitos pós-commit para pagamentos, aprovações e formulário. */
@Module({
  imports: [ProductsModule, CustomersModule],
  controllers: [OrdersController],
  providers: [OrdersService, OrderViewService, OrderEventsService],
  exports: [OrderViewService, OrderEventsService],
})
export class OrdersModule {}
