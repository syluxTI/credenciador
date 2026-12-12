import {
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import { ROLE_GROUPS, type StoredFileMeta } from '@credenciador/shared';
import type { Request, Response } from 'express';
import { ZodResponse } from 'nestjs-zod';
import { AppException } from '../../common/app-exception.js';
import type { AuthUser } from '../../common/auth/auth.types.js';
import { CurrentUser, Public, RawResponse, Roles } from '../../common/decorators/index.js';
import { FileIdParamDto, StoredFileMetaDto, UploadFileFieldsDto } from './dto.js';
import { FILE_UPLOAD_LIMITS, FileUploadErrorInterceptor } from './file-upload.interceptor.js';
import { FilesService } from './files.service.js';

@ApiTags('files')
@Controller()
export class FilesController {
  constructor(private readonly files: FilesService) {}

  @Post('files')
  @Roles(...ROLE_GROUPS.CLIENT_DESK)
  @HttpCode(201)
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileUploadErrorInterceptor, FileInterceptor('file', { limits: FILE_UPLOAD_LIMITS }))
  @ZodResponse({ status: 201, type: StoredFileMetaDto, description: 'Arquivo guardado (comprovante)' })
  async upload(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Req() request: Request,
    @CurrentUser() user: AuthUser,
  ): Promise<StoredFileMeta> {
    if (!file) throw new AppException('VALIDATION_ERROR', 422, 'Anexe o arquivo do comprovante.');
    const fields = UploadFileFieldsDto.schema.safeParse(request.body ?? {});
    if (!fields.success) {
      throw new AppException('VALIDATION_ERROR', 422, 'Dados inválidos.', {
        details: fields.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
      });
    }
    // Comprovante de estorno: só caixa e admin.
    if (fields.data.purpose === 'REFUND_RECEIPT' && !user.roles.some((role) => role === 'CASHIER' || role === 'ADMIN')) {
      throw new AppException('FORBIDDEN', 403, 'Você não tem permissão para enviar este tipo de arquivo.');
    }
    // Logo oficial do produto: só o admin envia.
    if (fields.data.purpose === 'PRODUCT_LOGO' && !user.roles.includes('ADMIN')) {
      throw new AppException('FORBIDDEN', 403, 'Você não tem permissão para enviar este tipo de arquivo.');
    }
    return this.files.store({ buffer: file.buffer, purpose: fields.data.purpose, uploadedById: user.id });
  }

  @Get('files/:id')
  @Roles(...ROLE_GROUPS.ALL_STAFF)
  @RawResponse()
  @Header('Cache-Control', 'private, max-age=86400')
  async download(
    @Param() params: FileIdParamDto,
    @Req() request: Request,
    @Res() res: Response,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    const file = await this.files.read(params.id, user, request);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('ETag', `"${file.sha256}"`);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (request.headers['if-none-match'] === `"${file.sha256}"`) {
      res.status(304).end();
      return;
    }
    res.setHeader('Content-Length', String(file.content.length));
    res.status(200).end(file.content);
  }
}

/** Logo de produto: leitura pública (sem sessão), só arquivos PRODUCT_LOGO; imutável (o id muda a cada envio). */
@ApiTags('files')
@Controller('product-logos')
export class ProductLogosController {
  constructor(private readonly files: FilesService) {}

  @Get(':fileId')
  @Public()
  @RawResponse()
  async download(@Param('fileId') fileId: string, @Req() request: Request, @Res() res: Response): Promise<void> {
    const file = await this.files.readProductLogo(fileId);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('ETag', `"${file.sha256}"`);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    if (request.headers['if-none-match'] === `"${file.sha256}"`) {
      res.status(304).end();
      return;
    }
    res.setHeader('Content-Length', String(file.content.length));
    res.status(200).end(file.content);
  }
}
