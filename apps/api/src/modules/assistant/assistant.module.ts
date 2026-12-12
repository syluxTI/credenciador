import { Module } from '@nestjs/common';
import { ScheduleModule } from '../schedule/schedule.module.js';
import { AssistantController } from './assistant.controller.js';
import { AssistantLlm } from './assistant-llm.js';
import { AssistantService } from './assistant.service.js';

/** Atena (F17): /atena*. Base de conhecimento no banco; chamada ao Claude isolada em AssistantLlm. */
@Module({
  imports: [ScheduleModule],
  controllers: [AssistantController],
  providers: [AssistantService, AssistantLlm],
})
export class AssistantModule {}
