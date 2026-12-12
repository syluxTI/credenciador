import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { createZodValidationPipe, ZodSerializerInterceptor } from 'nestjs-zod';
import { AppConfig, AppConfigModule } from './config/app-config.js';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import { CsrfGuard } from './common/guards/csrf.guard.js';
import { PasswordChangeGuard } from './common/guards/password-change.guard.js';
import { RolesGuard } from './common/guards/roles.guard.js';
import { SessionGuard } from './common/guards/session.guard.js';
import { AppThrottlerGuard, buildThrottlerOptions } from './common/guards/throttler.guard.js';
import { CoreModule } from './core/core.module.js';
import { CryptoModule } from './infra/crypto/crypto.module.js';
import { AppLoggerModule } from './infra/logger/logger.module.js';
import { PasswordModule } from './infra/password/password.module.js';
import { PrismaModule } from './infra/prisma/prisma.module.js';
import { PushInfraModule } from './infra/push/push.module.js';
import { RateLimitModule } from './infra/rate-limit/rate-limit.module.js';
import { ApprovalsModule } from './modules/approvals/approvals.module.js';
import { AssistantModule } from './modules/assistant/assistant.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { CheckinModule } from './modules/checkin/checkin.module.js';
import { BadgeLabelsModule } from './modules/badge-labels/badge-labels.module.js';
import { ContractsModule } from './modules/contracts/contracts.module.js';
import { CustomersModule } from './modules/customers/customers.module.js';
import { DoorModule } from './modules/door/door.module.js';
import { EventsModule } from './modules/events/events.module.js';
import { FilesModule } from './modules/files/files.module.js';
import { GoalModule } from './modules/goal/goal.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { ImportsModule } from './modules/imports/imports.module.js';
import { MessagingModule } from './modules/messaging/messaging.module.js';
import { NoticesModule } from './modules/notices/notices.module.js';
import { OrderFormModule } from './modules/order-form/order-form.module.js';
import { OrdersModule } from './modules/orders/orders.module.js';
import { ParticipantsModule } from './modules/participants/participants.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { ProductsModule } from './modules/products/products.module.js';
import { ProfileModule } from './modules/profile/profile.module.js';
import { PushModule } from './modules/push/push.module.js';
import { RankingModule } from './modules/ranking/ranking.module.js';
import { RealtimeModule } from './modules/realtime/realtime.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { ScheduleModule } from './modules/schedule/schedule.module.js';
import { TicketsModule } from './modules/tickets/tickets.module.js';
import { WhatsappModule } from './modules/whatsapp/whatsapp.module.js';
import { UsersModule } from './modules/users/users.module.js';

@Module({
  imports: [
    // Infraestrutura (globais)
    AppConfigModule,
    AppLoggerModule,
    ThrottlerModule.forRootAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => buildThrottlerOptions(config),
    }),
    PrismaModule,
    CryptoModule,
    PasswordModule,
    RateLimitModule,
    PushInfraModule,
    CoreModule,
    // Módulos de funcionalidade. A ORDEM importa: o Nest registra as rotas na ordem dos módulos, e as rotas
    // estáticas (ex.: /tickets/validate, /users/leaders, /participants/lookup-qr) precisam vir antes das
    // dinâmicas (/tickets/:id, /users/:id, /participants/:customerId). Dentro de um módulo, a ordem dos handlers.
    HealthModule,
    EventsModule,
    AuthModule,
    ProfileModule,
    FilesModule,
    RealtimeModule,
    PushModule,
    DoorModule, // /tickets/validate antes de /tickets/:id
    CheckinModule,
    BadgeLabelsModule,
    WhatsappModule, // /users/access-messages* antes de /users/:id
    UsersModule,
    CustomersModule,
    TicketsModule,
    ParticipantsModule,
    MessagingModule,
    ImportsModule,
    ProductsModule,
    OrdersModule,
    OrderFormModule,
    PaymentsModule,
    ApprovalsModule,
    GoalModule,
    RankingModule,
    NoticesModule,
    ScheduleModule,
    AssistantModule,
    ReportsModule,
    ContractsModule,
    AuditModule,
  ],
  providers: [
    // Guardas GLOBAIS, nesta ordem: limite de taxa -> sessão -> CSRF -> troca de senha -> perfil.
    { provide: APP_GUARD, useClass: AppThrottlerGuard },
    { provide: APP_GUARD, useClass: SessionGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: PasswordChangeGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    // Entrada validada por Zod (DTOs do pacote shared); saída SEMPRE serializada pelo schema da resposta.
    { provide: APP_PIPE, useClass: createZodValidationPipe({ strictSchemaDeclaration: false }) },
    { provide: APP_INTERCEPTOR, useClass: ZodSerializerInterceptor },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
