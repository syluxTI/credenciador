import { useRef, useState, type ReactNode } from 'react';
import { Button, IconCamera, notify, Sheet } from '@/design-system';
import { compressImage, ImageCompressionError } from '@/lib/image';
import { cn } from '@/design-system';

export interface PhotoPickerProps {
  /** Foto atual: URL já enviada (/files/:id) ou pré-visualização local (blob). */
  imageUrl?: string | null;
  /** Recebe a foto já reduzida (~1600 px, JPEG). */
  onSelect: (file: File) => void | Promise<void>;
  /** Texto do botão de acessibilidade. */
  label?: string;
  disabled?: boolean;
  /** Conteúdo ao lado do botão redondo (título e legenda). */
  children?: ReactNode;
  /** Lado do botão redondo em px (padrão 72). */
  size?: number;
}

/**
 * Seletor de foto de perfil: botão redondo que abre uma folha com "Tirar foto" (câmera frontal) e "Escolher da
 * galeria". A imagem é reduzida no aparelho antes de subir (upload leve; o servidor aceita até 5 MiB).
 */
export function PhotoPicker({
  imageUrl,
  onSelect,
  label = 'Adicionar foto de perfil',
  disabled = false,
  children,
  size = 72,
}: PhotoPickerProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  const handle = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    setOpen(false);
    setBusy(true);
    try {
      await onSelect(await compressImage(file));
    } catch (error) {
      notify.error(
        'Não foi possível usar esta foto',
        error instanceof ImageCompressionError ? error.message : 'Tente outra foto.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex items-center gap-4">
      <button
        type="button"
        aria-label={label}
        disabled={disabled || busy}
        onClick={() => setOpen(true)}
        className={cn(
          'grid shrink-0 place-items-center overflow-hidden rounded-full bg-surface-muted text-fg transition-opacity',
          'disabled:cursor-not-allowed disabled:opacity-60',
        )}
        style={{ width: size, height: size }}
      >
        {imageUrl ? (
          <img src={imageUrl} alt="" className="size-full object-cover" draggable={false} />
        ) : (
          <IconCamera width={26} height={26} aria-hidden="true" />
        )}
      </button>
      {children}

      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="user"
        hidden
        data-testid="photo-camera"
        onChange={(event) => void handle(event.currentTarget)}
      />
      <input
        ref={galleryRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        data-testid="photo-gallery"
        onChange={(event) => void handle(event.currentTarget)}
      />

      <Sheet open={open} onOpenChange={setOpen} title="Sua foto" description="Aparece no ranking e no telão.">
        <div className="flex flex-col gap-3">
          <Button variant="primary" size="lg" fullWidth onClick={() => cameraRef.current?.click()}>
            Tirar foto
          </Button>
          <Button variant="secondary" size="lg" fullWidth onClick={() => galleryRef.current?.click()}>
            Escolher da galeria
          </Button>
        </div>
      </Sheet>
    </div>
  );
}
