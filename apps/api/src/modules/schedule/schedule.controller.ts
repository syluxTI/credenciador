import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ROLE_GROUPS, type ScheduleItem, type ScheduleResponse } from '@credenciador/shared';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { CurrentUser, Roles } from '../../common/decorators/index.js';
import {
  CreateScheduleItemRequestDto,
  ScheduleItemDto,
  ScheduleItemIdParamDto,
  ScheduleResponseDto,
  UpdateScheduleItemRequestDto,
} from './dto.js';
import { ScheduleService } from './schedule.service.js';

@ApiTags('schedule')
@Controller('schedule')
export class ScheduleController {
  constructor(private readonly schedule: ScheduleService) {}

  @Get()
  @Roles(...ROLE_GROUPS.ALL_STAFF)
  @ZodResponse({ status: 200, type: ScheduleResponseDto, description: 'Cronograma por dia e quadro de informações' })
  get(): Promise<ScheduleResponse> {
    return this.schedule.get();
  }

  @Post()
  @Roles('ADMIN')
  @ZodResponse({ status: 201, type: ScheduleItemDto, description: 'Item criado (auditado)' })
  create(
    @Body() body: CreateScheduleItemRequestDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<ScheduleItem> {
    return this.schedule.create(body, user, request);
  }

  @Patch(':id')
  @Roles('ADMIN')
  @ZodResponse({ status: 200, type: ScheduleItemDto, description: 'Item atualizado (auditado)' })
  update(
    @Param() params: ScheduleItemIdParamDto,
    @Body() body: UpdateScheduleItemRequestDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<ScheduleItem> {
    return this.schedule.update(params.id, body, user, request);
  }

  @Delete(':id')
  @HttpCode(204)
  @Roles('ADMIN')
  async remove(
    @Param() params: ScheduleItemIdParamDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<void> {
    await this.schedule.remove(params.id, user, request);
  }
}
