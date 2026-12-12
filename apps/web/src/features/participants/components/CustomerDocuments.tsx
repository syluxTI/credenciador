import { formatDocument } from '@credenciador/shared';
import { Eye, EyeOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { IconButton, notify, Spinner } from '@/design-system';
import { cn } from '@/design-system/utils/cn';
import { useParticipant, useRevealParticipantDocument } from '../queries';

const REVEAL_MS = 30_000;

export interface CustomerDocumentsProps {
  customerId: string;
  customerName: string;
  /** Texto ao lado do olho enquanto está oculto (onde o rótulo já diz "CPF e CNPJ", use algo como "oculto"). */
  hint?: string;
  className?: string;
}

export function CustomerDocuments({
  customerId,
  customerName,
  hint = 'CPF e CNPJ',
  className,
}: CustomerDocumentsProps) {
  const [open, setOpen] = useState(false);
  const [document, setDocument] = useState<string | null>(null);
  const reveal = useRevealParticipantDocument(customerId);
  const detail = useParticipant(customerId, open);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      setOpen(false);
      setDocument(null);
    }, REVEAL_MS);
    return () => clearTimeout(timer);
  }, [open]);

  const show = () => {
    setOpen(true);
    reveal.mutate(undefined, {
      onSuccess: (result) => setDocument(result.document),
      onError: () => {
        setOpen(false);
        notify.error('Não foi possível mostrar os documentos agora.');
      },
    });
  };

  const hide = () => {
    setOpen(false);
    setDocument(null);
  };

  const type = detail.data?.documentType ?? 'CPF';
  const companyDocument = detail.data?.companyDocument ? formatDocument(detail.data.companyDocument) : null;
  const value = document ?? detail.data?.documentMasked;
  const loading = reveal.isPending || (open && detail.isPending);
  const lines = [
    `${type} ${value ?? 'não informado'}`,
    ...(type === 'CNPJ' || !companyDocument ? [] : [`CNPJ ${companyDocument}`]),
  ];

  return (
    <span className={cn('flex min-w-0 items-center gap-1.5', className)}>
      <IconButton
        size="sm"
        variant="ghost"
        label={open ? `Ocultar CPF e CNPJ de ${customerName}` : `Mostrar CPF e CNPJ de ${customerName}`}
        icon={open ? <EyeOff /> : <Eye />}
        onClick={open ? hide : show}
      />
      {open ? (
        loading ? (
          <Spinner size="sm" label="Carregando documentos" />
        ) : (
          <span className="min-w-0 truncate font-mono text-caption text-fg" data-testid="customer-documents">
            {lines.join(' · ')}
          </span>
        )
      ) : (
        <span className="text-caption text-fg-muted">{hint}</span>
      )}
    </span>
  );
}
