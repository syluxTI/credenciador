import {
  pushConfigSchema,
  pushSubscriptionCreatedSchema,
  pushSubscriptionRequestSchema,
  removePushSubscriptionRequestSchema,
} from '@credenciador/shared';
import { createZodDto } from 'nestjs-zod';

export class PushConfigDto extends createZodDto(pushConfigSchema) {}
export class PushSubscriptionRequestDto extends createZodDto(pushSubscriptionRequestSchema) {}
export class PushSubscriptionCreatedDto extends createZodDto(pushSubscriptionCreatedSchema) {}
export class RemovePushSubscriptionRequestDto extends createZodDto(removePushSubscriptionRequestSchema) {}
