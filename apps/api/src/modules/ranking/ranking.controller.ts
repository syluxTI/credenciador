import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ROLE_GROUPS, type MySales, type Ranking } from '@credenciador/shared';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { CurrentUser, Roles } from '../../common/decorators/index.js';
import { MySalesDto, MySalesQueryDto, RankingDto, RankingQueryDto } from './dto.js';
import { RankingService } from './ranking.service.js';

@ApiTags('ranking')
@Controller()
export class RankingController {
  constructor(private readonly ranking: RankingService) {}

  @Get('ranking')
  @Roles(...ROLE_GROUPS.ALL_STAFF)
  @ZodResponse({ status: 200, type: RankingDto, description: 'Ranking por valor ou quantidade (base paga)' })
  getRanking(@Query() query: RankingQueryDto, @CurrentUser() user: AuthUser): Promise<Ranking> {
    return this.ranking.getRanking(query, user);
  }

  @Get('sales/mine')
  @Roles(...ROLE_GROUPS.MY_SALES)
  @ZodResponse({ status: 200, type: MySalesDto, description: 'Minhas vendas (somente da pessoa logada)' })
  mine(@Query() query: MySalesQueryDto, @CurrentUser() user: AuthUser): Promise<MySales> {
    return this.ranking.getMySales(query, user);
  }
}
