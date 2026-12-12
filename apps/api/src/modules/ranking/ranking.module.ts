import { Module } from '@nestjs/common';
import { RankingController } from './ranking.controller.js';
import { RankingService } from './ranking.service.js';

/** Ranking e minhas vendas (/ranking, /sales/mine). Exporta RankingService.getRanking para o Painel (README §12). */
@Module({ controllers: [RankingController], providers: [RankingService], exports: [RankingService] })
export class RankingModule {}
