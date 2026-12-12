import { CSRF_HEADER, apiErrorSchema, importSchema, type Import } from '@credenciador/shared';
import { API_PREFIX, ApiError, getCsrfToken } from '@/lib/api';

export interface UploadParams {
  file: File;
  sheetName?: string;
  onProgress?: (ratio: number) => void;
}

const NETWORK_MESSAGE = 'Não foi possível enviar o arquivo. Verifique sua conexão e tente de novo.';

/**
 * Envio multipart com progresso (fetch não informa o progresso de upload, por isso XMLHttpRequest).
 * Mantém o mesmo tratamento de erro do restante do app: o corpo de erro da API vira ApiError.
 */
export function uploadImportFile({ file, sheetName, onProgress }: UploadParams): Promise<Import> {
  return new Promise<Import>((resolve, reject) => {
    const form = new FormData();
    form.append('file', file, file.name);
    if (sheetName) form.append('sheetName', sheetName);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_PREFIX}/imports`);
    xhr.withCredentials = true;
    xhr.setRequestHeader('Accept', 'application/json');
    const csrf = getCsrfToken();
    if (csrf) xhr.setRequestHeader(CSRF_HEADER, csrf);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress?.(event.loaded / event.total);
    };
    xhr.onerror = () => reject(new ApiError({ status: 0, code: 'NETWORK_ERROR', message: NETWORK_MESSAGE }));
    xhr.onabort = xhr.onerror;
    xhr.onload = () => {
      let body: unknown;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        body = null;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        const parsed = importSchema.safeParse(body);
        if (parsed.success) resolve(parsed.data);
        else reject(new ApiError({ status: xhr.status, code: 'UNKNOWN_ERROR', message: NETWORK_MESSAGE }));
        return;
      }
      const error = apiErrorSchema.safeParse(body);
      reject(
        new ApiError({
          status: xhr.status,
          code: error.success ? error.data.code : 'UNKNOWN_ERROR',
          message: error.success ? error.data.message : NETWORK_MESSAGE,
          ...(error.success && error.data.retryAfterSeconds ? { retryAfterSeconds: error.data.retryAfterSeconds } : {}),
        }),
      );
    };
    xhr.send(form);
  });
}

/** Arquivo recém-enviado, mantido só em memória para permitir reenvio escolhendo outra aba (o servidor não guarda o arquivo). */
let lastUpload: { importId: string; file: File } | null = null;
export const rememberUpload = (importId: string, file: File): void => {
  lastUpload = { importId, file };
};
export const recallUpload = (importId: string): File | null => (lastUpload?.importId === importId ? lastUpload.file : null);
