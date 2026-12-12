import { Global, Module } from '@nestjs/common';
import { AccessLogService } from './access-log/access-log.service.js';
import { OrderAccessPolicy } from './access/order-access.policy.js';
import { TeamScope } from './access/team-scope.service.js';
import { DomainEvents } from './domain-events/domain-events.service.js';
import { NotificationService } from './notifications/notification.service.js';
import { OrderFormTokenService } from './order-form-token/order-form-token.service.js';
import { RealtimeService } from './realtime/realtime.service.js';
import { TicketTokenService } from './ticket-token.service.js';

const PROVIDERS = [
  TicketTokenService,
  DomainEvents,
  RealtimeService,
  NotificationService,
  TeamScope,
  OrderAccessPolicy,
  OrderFormTokenService,
  AccessLogService,
];

/** Núcleo de domínio compartilhado pelos módulos de funcionalidade (global). */
@Global()
@Module({ providers: PROVIDERS, exports: PROVIDERS })
export class CoreModule {}
