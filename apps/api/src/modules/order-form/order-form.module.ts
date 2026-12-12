import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module.js';
import { OrderFormController } from './order-form.controller.js';
import { OrderFormService } from './order-form.service.js';

/** Formulário público de fechamento (/public/order-form/*). */
@Module({ imports: [OrdersModule], controllers: [OrderFormController], providers: [OrderFormService] })
export class OrderFormModule {}
