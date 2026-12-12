import { Body, Controller, Delete, Get, HttpCode, Post, Put, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  ROLE_GROUPS,
  type AskAssistantResponse,
  type AssistantKnowledge,
  type AssistantState,
} from '@credenciador/shared';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { CurrentUser, Roles } from '../../common/decorators/index.js';
import { AssistantService } from './assistant.service.js';
import {
  AskAssistantRequestDto,
  AskAssistantResponseDto,
  AssistantKnowledgeDto,
  AssistantStateDto,
  UpdateAssistantKnowledgeRequestDto,
} from './dto.js';

@ApiTags('assistant')
@Controller('atena')
export class AssistantController {
  constructor(private readonly assistant: AssistantService) {}

  @Get()
  @Roles(...ROLE_GROUPS.ALL_STAFF)
  @ZodResponse({ status: 200, type: AssistantStateDto, description: 'Estado da Atena e meu histórico' })
  state(@CurrentUser() user: AuthUser): Promise<AssistantState> {
    return this.assistant.state(user);
  }

  // Estática antes das dinâmicas.
  @Get('knowledge')
  @Roles('ADMIN')
  @ZodResponse({ status: 200, type: AssistantKnowledgeDto, description: 'Base de conhecimento' })
  knowledge(): Promise<AssistantKnowledge> {
    return this.assistant.getKnowledge();
  }

  @Put('knowledge')
  @Roles('ADMIN')
  @ZodResponse({ status: 200, type: AssistantKnowledgeDto, description: 'Base atualizada (auditado)' })
  updateKnowledge(
    @Body() body: UpdateAssistantKnowledgeRequestDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<AssistantKnowledge> {
    return this.assistant.updateKnowledge(body.content, user, request);
  }

  @Post('messages')
  @HttpCode(200)
  @Roles(...ROLE_GROUPS.ALL_STAFF)
  @ZodResponse({ status: 200, type: AskAssistantResponseDto, description: 'Pergunta e resposta da Atena' })
  ask(@Body() body: AskAssistantRequestDto, @CurrentUser() user: AuthUser): Promise<AskAssistantResponse> {
    return this.assistant.ask(user, body.question);
  }

  @Delete('messages')
  @HttpCode(204)
  @Roles(...ROLE_GROUPS.ALL_STAFF)
  async clear(@CurrentUser() user: AuthUser): Promise<void> {
    await this.assistant.clear(user);
  }
}
