import { Global, Module } from '@nestjs/common';
import { EventResetController } from './event-reset.controller.js';
import { EventResetService } from './event-reset.service.js';
import { EventsController } from './events.controller.js';
import { EventsService } from './events.service.js';

/** Global: EventsService.resolve() é usado pelos demais módulos. */
@Global()
@Module({ controllers: [EventsController, EventResetController], providers: [EventsService, EventResetService], exports: [EventsService] })
export class EventsModule {}
