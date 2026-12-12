import {
  type CallHandler,
  Body,
  Controller,
  type ExecutionContext,
  Get,
  Header,
  HttpCode,
  Injectable,
  type NestInterceptor,
  Param,
  Post,
  Put,
  Query,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import { IMPORT_MAX_FILE_BYTES, type Import, type ImportListResponse, type ImportRowListResponse, idSchema } from '@credenciador/shared';
import type { Request } from 'express';
import { catchError, type Observable, throwError } from 'rxjs';
import { ZodResponse } from 'nestjs-zod';
import { z } from 'zod';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { CurrentUser, RawResponse, Roles } from '../../common/decorators/index.js';
import {
  ImportDto,
  ImportIdParamDto,
  ImportListResponseDto,
  ImportRowListResponseDto,
  ListImportRowsQueryDto,
  ListImportsQueryDto,
  SetImportMappingDto,
} from './dto.js';
import { ImportsService } from './imports.service.js';
import { XLS_GUIDANCE } from './spreadsheet-reader.js';

const ALLOWED_EXTENSION = /\.(xlsx|csv)$/i;

/** Converte erros do multer (arquivo grande demais etc.) nos códigos do contrato. */
@Injectable()
class UploadErrorInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      catchError((error: unknown) => {
        const status = (error as { status?: number; getStatus?: () => number }).getStatus?.() ?? (error as { status?: number }).status;
        if (error instanceof AppException) return throwError(() => error);
        if (status === 413) {
          return throwError(() => new AppException('IMPORT_FILE_TOO_LARGE', 413, 'O arquivo é maior que 10 MB. Divida a planilha em partes menores.'));
        }
        if (status === 400) {
          return throwError(() => new AppException('IMPORT_FILE_INVALID', 422, 'Envio inválido: anexe um único arquivo .xlsx ou .csv.'));
        }
        return throwError(() => error);
      }),
    );
  }
}

const uploadFieldsSchema = z.object({
  eventId: idSchema.optional(),
  sheetName: z.string().max(120).optional(),
});

@ApiTags('imports')
@Controller('imports')
@Roles('ADMIN')
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  @Post()
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    UploadErrorInterceptor,
    FileInterceptor('file', {
      // Memória (sem storage): o arquivo não é guardado.
      limits: { fileSize: IMPORT_MAX_FILE_BYTES, files: 1, fields: 5, parts: 8 },
      fileFilter: (_request, file, callback) => {
        callback(ALLOWED_EXTENSION.test(file.originalname) ? null : new AppException('IMPORT_FILE_INVALID', 422, XLS_GUIDANCE), ALLOWED_EXTENSION.test(file.originalname));
      },
    }),
  )
  @ZodResponse({ status: 201, type: ImportDto, description: 'Arquivo lido (UPLOADED) com colunas e mapeamento sugerido' })
  async upload(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: unknown,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<Import> {
    if (!file) throw new AppException('IMPORT_FILE_INVALID', 422, 'Anexe um arquivo .xlsx ou .csv.');
    const fields = uploadFieldsSchema.safeParse(body ?? {});
    if (!fields.success) throw new AppException('VALIDATION_ERROR', 422, 'Campos do envio inválidos.');
    // Nome do arquivo chega em latin1 no multer: recompõe UTF-8.
    file.originalname = Buffer.from(file.originalname, 'latin1').toString('utf8');
    return this.imports.upload(file, fields.data, user, request);
  }

  @Get()
  @ZodResponse({ status: 200, type: ImportListResponseDto, description: 'Importações' })
  list(@Query() query: ListImportsQueryDto): Promise<ImportListResponse> {
    return this.imports.list(query);
  }

  @Get(':id')
  @ZodResponse({ status: 200, type: ImportDto, description: 'Importação (com progresso)' })
  get(@Param() params: ImportIdParamDto): Promise<Import> {
    return this.imports.get(params.id);
  }

  @Put(':id/mapping')
  @ZodResponse({ status: 200, type: ImportDto, description: 'Mapeamento salvo e análise (VALIDATED)' })
  setMapping(
    @Param() params: ImportIdParamDto,
    @Body() body: SetImportMappingDto,
    @CurrentUser() user: AuthUser,
    @Req() request: Request,
  ): Promise<Import> {
    return this.imports.setMapping(params.id, body, user, request);
  }

  @Get(':id/rows')
  @ZodResponse({ status: 200, type: ImportRowListResponseDto, description: 'Linhas da importação' })
  rows(@Param() params: ImportIdParamDto, @Query() query: ListImportRowsQueryDto): Promise<ImportRowListResponse> {
    return this.imports.rows(params.id, query);
  }

  @Get(':id/report.csv')
  @RawResponse()
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  @Header('Content-Disposition', 'attachment; filename="relatorio-importacao.csv"')
  report(@Param() params: ImportIdParamDto): Promise<string> {
    return this.imports.reportCsv(params.id);
  }

  @Post(':id/confirm')
  @HttpCode(202)
  @ZodResponse({ status: 202, type: ImportDto, description: 'Importação em processamento' })
  confirm(@Param() params: ImportIdParamDto, @CurrentUser() user: AuthUser, @Req() request: Request): Promise<Import> {
    return this.imports.confirm(params.id, user, request);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @ZodResponse({ status: 200, type: ImportDto, description: 'Importação cancelada' })
  cancel(@Param() params: ImportIdParamDto, @CurrentUser() user: AuthUser, @Req() request: Request): Promise<Import> {
    return this.imports.cancel(params.id, user, request);
  }
}
