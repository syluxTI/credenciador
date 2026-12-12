import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ROLE_GROUPS, type PushConfig, type PushSubscriptionCreated } from '@credenciador/shared';
import type { Request } from 'express';
import { ZodResponse } from 'nestjs-zod';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { CurrentUser, Roles } from '../../common/decorators/index.js';
import { PushService } from '../../infra/push/push.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import {
  PushConfigDto,
  PushSubscriptionCreatedDto,
  PushSubscriptionRequestDto,
  RemovePushSubscriptionRequestDto,
} from './dto.js';

@ApiTags('push')
@Controller('push')
@Roles(...ROLE_GROUPS.ALL_STAFF)
export class PushController {
  constructor(
    private readonly push: PushService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('config')
  @ZodResponse({ status: 200, type: PushConfigDto, description: 'Web Push ligado? Chave pública VAPID' })
  config(): PushConfig {
    return { enabled: this.push.enabled, publicKey: this.push.publicKey };
  }

  /** Registra (ou transfere para quem está logado) a inscrição do aparelho. */
  @Post('subscriptions')
  @ZodResponse({ status: 201, type: PushSubscriptionCreatedDto, description: 'Inscrição registrada' })
  async subscribe(
    @Body() body: PushSubscriptionRequestDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<PushSubscriptionCreated> {
    if (!this.push.enabled) {
      throw new AppException('PUSH_DISABLED', 409, 'As notificações do aparelho não estão ligadas neste servidor.');
    }
    const agent = request.headers['user-agent'];
    const row = await this.prisma.pushSubscription.upsert({
      where: { endpoint: body.endpoint },
      create: {
        userId: user.id,
        endpoint: body.endpoint,
        p256dh: body.keys.p256dh,
        auth: body.keys.auth,
        userAgent: typeof agent === 'string' ? agent.slice(0, 512) : null,
      },
      update: {
        userId: user.id,
        p256dh: body.keys.p256dh,
        auth: body.keys.auth,
        failureCount: 0,
        userAgent: typeof agent === 'string' ? agent.slice(0, 512) : null,
      },
      select: { id: true },
    });
    return row;
  }

  @Post('subscriptions/remove')
  @HttpCode(204)
  async remove(@Body() body: RemovePushSubscriptionRequestDto, @CurrentUser() user: AuthUser): Promise<void> {
    // Só a própria inscrição: não revela se a de outra pessoa existe.
    await this.prisma.pushSubscription.deleteMany({ where: { endpoint: body.endpoint, userId: user.id } });
  }
}
