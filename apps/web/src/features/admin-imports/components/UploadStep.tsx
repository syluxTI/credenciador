import { IMPORT_ACCEPTED_EXTENSIONS, IMPORT_MAX_FILE_BYTES, type Import } from '@credenciador/shared';
import { FileSpreadsheet } from 'lucide-react';
import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, FileDropzone, InlineAlert } from '@/design-system';
import { isApiError } from '@/lib/api';
import { useUploadImport } from '../queries';
import { rememberUpload } from '../upload';
import { ProgressBar } from './ProgressBar';

/** Passo 1: envio do arquivo (.xlsx/.csv, até 10 MB) com progresso e erros claros. */
export function UploadStep({ onUploaded }: { onUploaded: (imp: Import) => void }) {
  const upload = useUploadImport();
  const [progress, setProgress] = useState(0);
  const [fileName, setFileName] = useState<string | null>(null);

  const send = (file: File) => {
    setFileName(file.name);
    setProgress(0);
    upload.mutate(
      { file, onProgress: setProgress },
      {
        onSuccess: (imp) => {
          rememberUpload(imp.id, file);
          onUploaded(imp);
        },
      },
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Envie a planilha</CardTitle>
        <CardDescription>
          Aceitamos arquivos .xlsx e .csv de até 10 MB. Fórmulas não são calculadas: só os valores das células são lidos, e o
          arquivo não fica guardado no servidor.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <FileDropzone
          accept={IMPORT_ACCEPTED_EXTENSIONS.join(',')}
          maxSizeBytes={IMPORT_MAX_FILE_BYTES}
          onFile={send}
          disabled={upload.isPending}
          hint="Planilhas .xls antigas não são aceitas: no Excel, use “Salvar como” .xlsx ou .csv."
        />
        {upload.isPending ? (
          <div className="flex flex-col gap-2" aria-live="polite">
            <p className="flex items-center gap-2 text-body text-fg">
              <FileSpreadsheet className="size-4 text-fg-muted" aria-hidden="true" />
              <span className="truncate">Enviando {fileName}…</span>
            </p>
            <ProgressBar value={progress} label="Progresso do envio" />
          </div>
        ) : null}
        {upload.isError ? (
          <InlineAlert tone="danger" title="Não foi possível ler o arquivo">
            {isApiError(upload.error) ? upload.error.message : 'Tente novamente.'}
          </InlineAlert>
        ) : null}
      </CardContent>
    </Card>
  );
}
