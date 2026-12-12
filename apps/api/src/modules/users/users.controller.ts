import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import {
  ROLE_GROUPS,
  type AccessDayListResponse,
  type BatchCreateUsersResponse,
  type CreateStaffUserResponse,
  type InviteLink,
  type LeaderListResponse,
  type StaffUser,
  type StaffUserDetail,
  type UserListResponse,
} from '@credenciador/shared';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { CurrentUser, Roles } from '../../common/decorators/index.js';
import {
  AccessDayListResponseDto,
  BatchCreateUsersResponseDto,
  CreateStaffUserRequestDto,
  CreateStaffUserResponseDto,
  InviteLinkDto,
  LeaderListResponseDto,
  ListUsersQueryDto,
  StaffUserDetailDto,
  StaffUserDto,
  UpdateStaffUserRequestDto,
  UserIdParamDto,
  UserListResponseDto,
} from './dto.js';
import { UsersService } from './users.service.js';

/** Equipe (F1) — somente ADMIN. Rotas estáticas (`batch`, `leaders`) antes de `:id`. */
@ApiTags('users')
@Controller('users')
@Roles(...ROLE_GROUPS.ADMIN)
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @ZodResponse({ status: 200, type: UserListResponseDto, description: 'Equipe com contagem por situação' })
  list(@Query() query: ListUsersQueryDto): Promise<UserListResponse> {
    return this.users.list(query);
  }

  @Post()
  @ZodResponse({ status: 201, type: CreateStaffUserResponseDto, description: 'Pessoa cadastrada com o convite já gerado' })
  create(
    @Body() body: CreateStaffUserRequestDto,
    @CurrentUser() actor: AuthUser,
    @Req() request: Request,
  ): Promise<CreateStaffUserResponse> {
    return this.users.create(body, actor, request);
  }

  @Post('batch')
  @HttpCode(200)
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 3, parts: 5 } }))
  @ZodResponse({ status: 200, type: BatchCreateUsersResponseDto, description: 'Cadastro em lote (convites saem um a um)' })
  batch(
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser() actor: AuthUser,
    @Req() request: Request,
  ): Promise<BatchCreateUsersResponse> {
    if (!file) throw new AppException('VALIDATION_ERROR', 422, 'Anexe a planilha (.csv ou .xlsx).');
    const name = Buffer.from(file.originalname, 'latin1').toString('utf8');
    return this.users.batch(file.buffer, name, actor, request);
  }

  @Get('leaders')
  @ZodResponse({ status: 200, type: LeaderListResponseDto, description: 'Pessoas com perfil de líder' })
  leaders(): Promise<LeaderListResponse> {
    return this.users.leaders();
  }

  @Get(':id')
  @ZodResponse({ status: 200, type: StaffUserDetailDto, description: 'Pessoa da equipe com diárias e números' })
  get(@Param() params: UserIdParamDto): Promise<StaffUserDetail> {
    return this.users.get(params.id);
  }

  @Patch(':id')
  @ZodResponse({ status: 200, type: StaffUserDto, description: 'Pessoa atualizada' })
  update(
    @Param() params: UserIdParamDto,
    @Body() body: UpdateStaffUserRequestDto,
    @CurrentUser() actor: AuthUser,
    @Req() request: Request,
  ): Promise<StaffUser> {
    return this.users.update(params.id, body, actor, request);
  }

  @Post(':id/invite')
  @HttpCode(200)
  @ZodResponse({ status: 200, type: InviteLinkDto, description: 'Convite novo (o anterior é revogado)' })
  invite(@Param() params: UserIdParamDto, @CurrentUser() actor: AuthUser, @Req() request: Request): Promise<InviteLink> {
    return this.users.invite(params.id, actor, request);
  }

  @Post(':id/block')
  @HttpCode(200)
  @ZodResponse({ status: 200, type: StaffUserDto, description: 'Pessoa bloqueada; sessões derrubadas na hora' })
  block(@Param() params: UserIdParamDto, @CurrentUser() actor: AuthUser, @Req() request: Request): Promise<StaffUser> {
    return this.users.block(params.id, actor, request);
  }

  @Post(':id/unblock')
  @HttpCode(200)
  @ZodResponse({ status: 200, type: StaffUserDto, description: 'Pessoa desbloqueada' })
  unblock(@Param() params: UserIdParamDto, @CurrentUser() actor: AuthUser, @Req() request: Request): Promise<StaffUser> {
    return this.users.unblock(params.id, actor, request);
  }

  @Post(':id/deactivate')
  @HttpCode(200)
  @ZodResponse({ status: 200, type: StaffUserDto, description: 'Pessoa desativada (vendas continuam creditadas)' })
  deactivate(@Param() params: UserIdParamDto, @CurrentUser() actor: AuthUser, @Req() request: Request): Promise<StaffUser> {
    return this.users.deactivate(params.id, actor, request);
  }

  @Post(':id/reactivate')
  @HttpCode(200)
  @ZodResponse({ status: 200, type: StaffUserDto, description: 'Pessoa reativada' })
  reactivate(@Param() params: UserIdParamDto, @CurrentUser() actor: AuthUser, @Req() request: Request): Promise<StaffUser> {
    return this.users.reactivate(params.id, actor, request);
  }

  @Get(':id/access-days')
  @ZodResponse({ status: 200, type: AccessDayListResponseDto, description: 'Diárias (primeiro e último acesso por dia)' })
  accessDays(@Param() params: UserIdParamDto): Promise<AccessDayListResponse> {
    return this.users.accessDays(params.id);
  }
}
