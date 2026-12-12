import { FILE_ALLOWED_MIME_TYPES, FILE_MAX_BYTES, RECEIPT_MAX_DIMENSION } from '@credenciador/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, IconCamera, Spinner } from '@/design-system';
import { compressImage, ImageCompressionError } from '@/lib/image';

export interface ReceiptPickerProps {
  file: File | null;
  onChange: (file: File | null) => void;
  disabled?: boolean;
}

/**
 * Comprovante: câmera traseira ou galeria/PDF. A imagem é reduzida no aparelho (~1600 px) antes de seguir;
 * PDF passa direto. Mostra a prévia e permite trocar.
 */
export function ReceiptPicker({ file, onChange, disabled = false }: ReceiptPickerProps) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const previewUrl = useMemo(
    () => (file && file.type.startsWith('image/') ? URL.createObjectURL(file) : null),
    [file],
  );
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handle = async (input: HTMLInputElement) => {
    const picked = input.files?.[0];
    input.value = '';
    if (!picked) return;
    setError(null);
    if (!(FILE_ALLOWED_MIME_TYPES as readonly string[]).includes(picked.type)) {
      setError('Use uma foto (JPEG, PNG ou WebP) ou um PDF.');
      return;
    }
    setBusy(true);
    try {
      const ready = await compressImage(picked, RECEIPT_MAX_DIMENSION);
      if (ready.size > FILE_MAX_BYTES) {
        setError('O arquivo passa de 5 MB. Escolha uma foto menor ou outro PDF.');
        return;
      }
      onChange(ready);
    } catch (cause) {
      setError(cause instanceof ImageCompressionError ? cause.message : 'Não foi possível ler este arquivo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="receipt-camera"
        onChange={(event) => void handle(event.currentTarget)}
      />
      <input
        ref={galleryRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="receipt-gallery"
        onChange={(event) => void handle(event.currentTarget)}
      />
      {file ? (
        <div className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3" data-testid="receipt-selected">
          {previewUrl ? (
            <img src={previewUrl} alt="Prévia do comprovante" className="size-20 shrink-0 rounded-lg object-cover" />
          ) : (
            <span className="grid size-20 shrink-0 place-items-center rounded-lg bg-surface-muted text-caption font-bold text-fg-muted">
              PDF
            </span>
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="text-label font-semibold text-fg">Comprovante anexado</span>
            <span className="truncate text-caption text-fg-muted">
              {file.name} · {Math.max(1, Math.round(file.size / 1024))} KB
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={disabled || busy} onClick={() => cameraRef.current?.click()}>
                Refazer foto
              </Button>
              <Button size="sm" variant="ghost" disabled={disabled || busy} onClick={() => onChange(null)}>
                Remover
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex h-[148px] flex-col items-center justify-center gap-2.5 rounded-2xl border-[1.5px] border-dashed border-line bg-surface">
          {busy ? (
            <Spinner />
          ) : (
            <>
              <button
                type="button"
                disabled={disabled}
                onClick={() => cameraRef.current?.click()}
                className="flex flex-col items-center gap-2.5 rounded-xl px-6 py-1 text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                <IconCamera size={30} />
                <span className="text-body font-semibold">Fotografar comprovante</span>
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => galleryRef.current?.click()}
                className="rounded-md px-2 py-1 text-caption text-fg-muted underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-brand"
              >
                ou escolher da galeria ou PDF
              </button>
            </>
          )}
        </div>
      )}
      {error ? (
        <p role="alert" className="text-label text-danger-text">
          {error}
        </p>
      ) : null}
    </div>
  );
}
