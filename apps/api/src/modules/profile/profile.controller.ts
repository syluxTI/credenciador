import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import {
  ROLE_GROUPS,
  type Profile,
  type RevokeOtherSessionsResponse,
  type SessionListResponse,
  type SessionResponse,
} from '@credenciador/shared';
import { AppException } from '../../common/app-exception.js';
import { FILE_UPLOAD_LIMITS, FileUploadErrorInterceptor } from '../files/file-upload.interceptor.js';
import type { Request, Response } from 'express';
import { ZodResponse } from 'nestjs-zod';
import type { AuthContext } from '../../common/auth/auth.types.js';
import { AllowPasswordChangeRequired, Roles } from '../../common/decorators/index.js';
import { clearSessionCookie, setSessionCookie } from '../../common/http/cookies.js';
import { AppConfig } from '../../config/app-config.js';
import {
  ChangePasswordRequestDto,
  ProfileDto,
  ProfileSessionResponseDto,
  RevokeOtherSessionsResponseDto,
  SessionIdParamDto,
  SessionListResponseDto,
  UpdatePreferencesRequestDto,
} from './dto.js';
import { ProfileService } from './profile.service.js';

@ApiTags('profile')
@Controller('profile')
export class ProfileController {
  constructor(
    private readonly service: ProfileService,
    private readonly config: AppConfig,
  ) {}

  @Get()
  @Roles(...ROLE_GROUPS.ALL_STAFF)
  @ZodResponse({ status: 200, type: ProfileDto, description: 'Perfil do usuário autenticado' })
  get(@Req() request: Request): Promise<Profile> {
    return this.service.get(this.ctx(request));
  }

  @Patch('preferences')
  @Roles(...ROLE_GROUPS.ALL_STAFF)
  @ZodResponse({ status: 200, type: ProfileDto, description: 'Preferências de aviso atualizadas' })
  updatePreferences(@Body() body: UpdatePreferencesRequestDto, @Req() request: Request): Promise<Profile> {
    return this.service.updatePreferences(this.ctx(request), body, request);
  }

  @Put('photo')
  @Roles(...ROLE_GROUPS.ALL_STAFF)
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileUploadErrorInterceptor, FileInterceptor('file', { limits: FILE_UPLOAD_LIMITS }))
  @ZodResponse({ status: 200, type: ProfileDto, description: 'Foto atualizada' })
  setPhoto(@UploadedFile() file: Express.Multer.File | undefined, @Req() request: Request): Promise<Profile> {
    if (!file) throw new AppException('VALIDATION_ERROR', 422, 'Anexe a foto.');
    return this.service.setPhoto(this.ctx(request), file.buffer, request);
  }

  @Delete('photo')
  @Roles(...ROLE_GROUPS.ALL_STAFF)
  @ZodResponse({ status: 200, type: ProfileDto, description: 'Foto removida (iniciais no lugar)' })
  removePhoto(@Req() request: Request): Promise<Profile> {
    return this.service.removePhoto(this.ctx(request), request);
  }

  @Post('change-password')
  @Roles(...ROLE_GROUPS.ALL_STAFF)
  @AllowPasswordChangeRequired()
  @HttpCode(200)
  @ZodResponse({ status: 200, type: ProfileSessionResponseDto, description: 'Sessão renovada' })
  async changePassword(
    @Body() body: ChangePasswordRequestDto,
    @Req() request: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionResponse> {
    const result = await this.service.changePassword(this.ctx(request), body, request);
    setSessionCookie(this.config, res, result.token, result.expiresAt);
    return result.response;
  }

  @Get('sessions')
  @Roles(...ROLE_GROUPS.ALL_STAFF)
  @ZodResponse({ status: 200, type: SessionListResponseDto, description: 'Sessões ativas do usuário' })
  sessions(@Req() request: Request): Promise<SessionListResponse> {
    return this.service.listSessions(this.ctx(request));
  }

  // Rota estática declarada antes da dinâmica.
  @Post('sessions/revoke-others')
  @Roles(...ROLE_GROUPS.ALL_STAFF)
  @HttpCode(200)
  @ZodResponse({ status: 200, type: RevokeOtherSessionsResponseDto, description: 'Outras sessões encerradas' })
  revokeOthers(@Req() request: Request): Promise<RevokeOtherSessionsResponse> {
    return this.service.revokeOthers(this.ctx(request), request);
  }

  @Delete('sessions/:id')
  @Roles(...ROLE_GROUPS.ALL_STAFF)
  @HttpCode(204)
  async revoke(
    @Param() params: SessionIdParamDto,
    @Req() request: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const wasCurrent = await this.service.revokeSession(this.ctx(request), params.id, request);
    if (wasCurrent) clearSessionCookie(this.config, res);
  }

  private ctx(request: Request): AuthContext {
    return request.auth as AuthContext;
  }
}
