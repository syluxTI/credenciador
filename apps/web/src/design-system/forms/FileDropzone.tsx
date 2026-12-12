import { CircleAlert, FileUp } from 'lucide-react';
import { useId, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '../utils/cn';
import { pickerAccept } from './file-accept';

export interface FileDropzoneProps {
  /** Extensões aceitas, separadas por vírgula (ex.: ".xlsx,.csv"). */
  accept: string;
  maxSizeBytes: number;
  onFile: (file: File) => void;
  disabled?: boolean;
  hint?: ReactNode;
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024)
    return `${(bytes / (1024 * 1024)).toFixed(bytes % (1024 * 1024) === 0 ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Área de envio de arquivo: arrastar e soltar, clique ou teclado; valida extensão e tamanho. */
export function FileDropzone({ accept, maxSizeBytes, onFile, disabled = false, hint }: FileDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const extensions = accept
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    const name = file.name.toLowerCase();
    if (extensions.length > 0 && !extensions.some((ext) => name.endsWith(ext))) {
      setError(`Formato não aceito. Envie um arquivo ${extensions.join(', ')}.`);
      return;
    }
    if (file.size > maxSizeBytes) {
      setError(`Arquivo maior que o limite de ${formatSize(maxSizeBytes)}.`);
      return;
    }
    setError(null);
    onFile(file);
  };

  const open = () => {
    if (!disabled) inputRef.current?.click();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      open();
    }
  };
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (!disabled) handleFile(event.dataTransfer.files[0]);
  };

  return (
    <div className="flex flex-col gap-2">
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled || undefined}
        aria-describedby={error ? errorId : undefined}
        onClick={open}
        onKeyDown={onKeyDown}
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          'flex min-h-40 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line-control bg-surface-muted p-6 text-center',
          'transition-[border-color,background-color] duration-(--duration-fast) ease-standard hover:border-brand',
          dragging && 'border-brand bg-brand-soft',
          error && 'border-danger',
          disabled && 'cursor-not-allowed opacity-(--opacity-disabled)',
        )}
      >
        <FileUp aria-hidden="true" className="size-8 stroke-[1.75] text-brand-text" />
        <p className="text-title text-fg">Arraste o arquivo aqui ou toque para escolher</p>
        <p className="text-caption text-fg-subtle">
          {hint ?? `${extensions.join(', ')} · até ${formatSize(maxSizeBytes)}`}
        </p>
        <input
          ref={inputRef}
          type="file"
          accept={pickerAccept(extensions, typeof navigator === 'undefined' ? '' : navigator.userAgent)}
          disabled={disabled}
          tabIndex={-1}
          aria-hidden="true"
          className="hidden"
          onClick={(event) => event.stopPropagation()}
          onChange={(event) => {
            handleFile(event.target.files?.[0]);
            event.target.value = '';
          }}
        />
      </div>
      <div aria-live="polite">
        {error ? (
          <p id={errorId} className="flex items-start gap-1.5 text-caption text-danger-text">
            <CircleAlert aria-hidden="true" className="mt-px size-3.5 shrink-0" />
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
