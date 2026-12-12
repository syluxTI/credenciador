import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor } from '@nestjs/common';
import { FILE_MAX_BYTES } from '@credenciador/shared';
import { catchError, type Observable, throwError } from 'rxjs';
import { AppException } from '../../common/app-exception.js';

/** Opções do multer (memória): um arquivo, no máximo FILE_MAX_BYTES; o serviço aplica o limite configurado. */
export const FILE_UPLOAD_LIMITS = { fileSize: FILE_MAX_BYTES, files: 1, fields: 5, parts: 8 } as const;

/** Converte erros do multer nos códigos do contrato (arquivo grande demais, envio malformado). */
@Injectable()
export class FileUploadErrorInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      catchError((error: unknown) => {
        if (error instanceof AppException) return throwError(() => error);
        const status =
          (error as { getStatus?: () => number }).getStatus?.() ?? (error as { status?: number }).status;
        if (status === 413) {
          return throwError(
            () => new AppException('FILE_TOO_LARGE', 413, 'O arquivo é maior que 5 MB. Envie uma imagem menor.'),
          );
        }
        if (status === 400) {
          return throwError(
            () => new AppException('VALIDATION_ERROR', 422, 'Envio inválido: anexe um único arquivo.'),
          );
        }
        return throwError(() => error);
      }),
    );
  }
}
