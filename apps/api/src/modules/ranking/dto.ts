import { mySalesQuerySchema, mySalesSchema, rankingQuerySchema, rankingSchema } from '@credenciador/shared';
import { createZodDto } from 'nestjs-zod';

export class RankingQueryDto extends createZodDto(rankingQuerySchema) {}
export class RankingDto extends createZodDto(rankingSchema) {}
export class MySalesQueryDto extends createZodDto(mySalesQuerySchema) {}
export class MySalesDto extends createZodDto(mySalesSchema) {}
