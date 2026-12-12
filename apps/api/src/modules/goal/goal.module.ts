import { Module } from '@nestjs/common';
import { GoalController } from './goal.controller.js';
import { GoalService } from './goal.service.js';

/** Meta global (/goal*). Exporta GoalService.getStatus para o Painel (docs/mirante/README.md §12). */
@Module({
  controllers: [GoalController],
  providers: [GoalService],
  exports: [GoalService],
})
export class GoalModule {}
