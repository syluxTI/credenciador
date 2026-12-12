import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ROLE_GROUPS, type GoalStatus, type Milestone } from '@credenciador/shared';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { CurrentUser, Roles } from '../../common/decorators/index.js';
import {
  CreateMilestoneRequestDto,
  GoalStatusDto,
  MilestoneDto,
  MilestoneIdParamDto,
  UpdateMilestoneRequestDto,
} from './dto.js';
import { GoalService } from './goal.service.js';

@ApiTags('goal')
@Controller('goal')
export class GoalController {
  constructor(private readonly goal: GoalService) {}

  @Get()
  @Roles(...ROLE_GROUPS.ALL_STAFF)
  @ZodResponse({ status: 200, type: GoalStatusDto, description: 'Meta global: pago, marcos, ritmo e última venda' })
  getStatus(): Promise<GoalStatus> {
    return this.goal.getStatus();
  }

  @Post('milestones')
  @Roles('ADMIN')
  @ZodResponse({ status: 201, type: MilestoneDto, description: 'Marco criado (auditado)' })
  create(
    @Body() body: CreateMilestoneRequestDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<Milestone> {
    return this.goal.createMilestone(body, user, request);
  }

  @Patch('milestones/:id')
  @Roles('ADMIN')
  @ZodResponse({ status: 200, type: MilestoneDto, description: 'Marco atualizado (atingido: só o prêmio)' })
  update(
    @Param() params: MilestoneIdParamDto,
    @Body() body: UpdateMilestoneRequestDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<Milestone> {
    return this.goal.updateMilestone(params.id, body, user, request);
  }

  @Delete('milestones/:id')
  @Roles('ADMIN')
  @HttpCode(204)
  async remove(
    @Param() params: MilestoneIdParamDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<void> {
    await this.goal.deleteMilestone(params.id, user, request);
  }
}
