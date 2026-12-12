import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ROLE_GROUPS, type InvitePreview, type SessionResponse } from '@credenciador/shared';
import type { Request, Response } from 'express';
import { ZodResponse } from 'nestjs-zod';
import type { AuthContext } from '../../common/auth/auth.types.js';
import { AllowPasswordChangeRequired, Public, Roles } from '../../common/decorators/index.js';
import { clearSessionCookie, setSessionCookie } from '../../common/http/cookies.js';
import { AppConfig } from '../../config/app-config.js';
import { AuthService } from './auth.service.js';
import {
  InviteAcceptRequestDto,
  InviteInspectRequestDto,
  InvitePreviewDto,
  LoginRequestDto,
  SessionResponseDto,
} from './dto.js';
import { InviteService } from './invite.service.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly invites: InviteService,
    private readonly config: AppConfig,
  ) {}

  @Post('login')
  @Public()
  @HttpCode(200)
  @ZodResponse({ status: 200, type: SessionResponseDto, description: 'Sessão criada (cookie HttpOnly)' })
  async login(
    @Body() body: LoginRequestDto,
    @Req() request: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionResponse> {
    const result = await this.auth.login(body, request);
    setSessionCookie(this.config, res, result.token, result.expiresAt);
    return result.response;
  }

  @Post('invite/inspect')
  @Public()
  @HttpCode(200)
  @ZodResponse({ status: 200, type: InvitePreviewDto, description: 'Dados da tela de primeiro acesso' })
  inspectInvite(@Body() body: InviteInspectRequestDto, @Req() request: Request): Promise<InvitePreview> {
    return this.invites.inspect(body, request);
  }

  @Post('invite/accept')
  @Public()
  @HttpCode(201)
  @ZodResponse({ status: 201, type: SessionResponseDto, description: 'Senha criada; sessão aberta (cookie HttpOnly)' })
  async acceptInvite(
    @Body() body: InviteAcceptRequestDto,
    @Req() request: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionResponse> {
    const result = await this.invites.accept(body, request);
    setSessionCookie(this.config, res, result.token, result.expiresAt);
    return result.response;
  }

  @Post('logout')
  @Roles(...ROLE_GROUPS.ALL_STAFF)
  @AllowPasswordChangeRequired()
  @HttpCode(204)
  async logout(@Req() request: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(request.auth as AuthContext, request);
    clearSessionCookie(this.config, res);
  }

  @Get('session')
  @Roles(...ROLE_GROUPS.ALL_STAFF)
  @AllowPasswordChangeRequired()
  @ZodResponse({ status: 200, type: SessionResponseDto, description: 'Sessão atual' })
  session(@Req() request: Request): Promise<SessionResponse> {
    return this.auth.currentSession(request.auth as AuthContext);
  }
}
