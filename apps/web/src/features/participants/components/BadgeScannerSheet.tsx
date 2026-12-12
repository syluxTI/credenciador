import { useState } from 'react';
import { InlineAlert, Sheet } from '@/design-system';
import { QrScanner } from '@/features/door/components/qr-scanner/QrScanner';
import { isApiError } from '@/lib/api';
import { lookupParticipantByQr } from '../queries';

/**
 * "Ler crachá": usa a câmera para abrir a ficha do cliente. NÃO faz check-in (isso é da porta) e a decisão sobre
 * quem é o cliente é sempre do servidor.
 */
export function BadgeScannerSheet({
  open,
  onOpenChange,
  onFound,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onFound: (customerId: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRead = (text: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    lookupParticipantByQr(text)
      .then((detail) => {
        onOpenChange(false);
        onFound(detail.customerId);
      })
      .catch((cause: unknown) => {
        setError(
          isApiError(cause) && cause.status === 404
            ? 'Crachá não reconhecido. Tente de novo ou busque pelo nome.'
            : 'Não foi possível ler o crachá agora. Tente de novo.',
        );
      })
      .finally(() => {
        // Evita repetir a mesma leitura em rajada enquanto a câmera ainda vê o QR.
        setTimeout(() => setBusy(false), 1500);
      });
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) setError(null);
        onOpenChange(next);
      }}
      title="Ler crachá"
      description="Aponte a câmera para o QR do crachá do cliente."
    >
      <div className="flex flex-col gap-3">
        {open ? <QrScanner onRead={handleRead} paused={busy} className="aspect-square w-full rounded-3xl" /> : null}
        {busy ? (
          <p role="status" className="text-center text-body text-fg-muted">
            Procurando o cliente...
          </p>
        ) : null}
        {error ? <InlineAlert tone="warning">{error}</InlineAlert> : null}
      </div>
    </Sheet>
  );
}
