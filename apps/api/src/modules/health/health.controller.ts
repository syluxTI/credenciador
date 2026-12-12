import { Controller, Get, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { type HealthResponse, healthResponseSchema } from '@credenciador/shared';
import type { Response } from 'express';
import { createZodDto, ZodResponse } from 'nestjs-zod';
import { z } from 'zod';
import { API_VERSION } from '../../app.setup.js';
import { Public } from '../../common/decorators/index.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';

class HealthResponseDto extends createZodDto(healthResponseSchema) {}
class LiveResponseDto extends createZodDto(z.object({ status: z.literal('ok') })) {}

const DB_TIMEOUT_MS = 2_000;

@ApiTags('health')
@Public()
@SkipThrottle({ default: true, 'ip-ceiling': true })
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  /** Readiness: confere o banco (com timeout). 503 quando o banco não responde. */
  @Get()
  @ZodResponse({
    status: 200,
    type: HealthResponseDto,
    description: 'API e banco operando (503 se o banco cair)',
  })
  async check(@Res({ passthrough: true }) res: Response): Promise<HealthResponse> {
    const databaseUp = await this.databaseIsUp();
    if (!databaseUp) res.status(503);
    return {
      status: databaseUp ? 'ok' : 'degraded',
      database: databaseUp ? 'up' : 'down',
      version: API_VERSION,
      uptimeSeconds: Math.round(process.uptime()),
    };
  }

  /** Liveness: o processo está de pé (não consulta o banco). */
  @Get('live')
  @ZodResponse({ status: 200, type: LiveResponseDto, description: 'Processo no ar' })
  live(): { status: 'ok' } {
    return { status: 'ok' };
  }

  private async databaseIsUp(): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        this.prisma.$queryRaw`SELECT 1`,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('timeout')), DB_TIMEOUT_MS);
        }),
      ]);
      return true;
    } catch {
      return false;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
