import { Controller, Get, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ROLE_GROUPS } from '@credenciador/shared';
import type { Request, Response } from 'express';
import type { AuthContext } from '../../common/auth/auth.types.js';
import { RawResponse, Roles } from '../../common/decorators/index.js';
import { RealtimeService } from '../../core/realtime/realtime.service.js';

/**
 * GET /stream — Server-Sent Events autenticado pela sessão (cookie). Mensagens `event:`/`data:`; keep-alive
 * `: ping` a cada 25 s; `retry: 5000`. Sem replay. Os destinatários de cada evento são filtrados no servidor
 * pelo RealtimeService. Sessão revogada/expirada encerra o stream.
 */
@ApiTags('realtime')
@Controller('stream')
export class RealtimeController {
  constructor(private readonly realtime: RealtimeService) {}

  @Get()
  @Roles(...ROLE_GROUPS.ALL_STAFF)
  @RawResponse()
  stream(@Req() request: Request, @Res() res: Response): void {
    const { user, session } = request.auth as AuthContext;
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    // Abre o stream já com um comentário (proxies liberam os cabeçalhos na hora).
    res.write(': conectado\n\n');

    const unsubscribe = this.realtime.subscribe({
      userId: user.id,
      sessionId: session.id,
      roles: user.roles,
      sink: {
        write: (chunk) => {
          res.write(chunk);
        },
        close: () => {
          res.end();
        },
      },
    });
    const cleanup = (): void => unsubscribe();
    request.on('close', cleanup);
    res.on('error', cleanup);
  }
}
