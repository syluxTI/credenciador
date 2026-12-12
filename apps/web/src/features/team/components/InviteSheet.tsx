import { externalLinkProps } from '@/lib/open-external';
import type { InviteLink } from '@credenciador/shared';
import { Copy, MessageCircle } from 'lucide-react';
import { Button, InlineAlert, Sheet, notify } from '@/design-system';

/**
 * Convite gerado: o link aparece só agora. O botão abre o WhatsApp (wa.me) com a mensagem pronta; quem envia é o admin.
 */
export function InviteSheet({
  open,
  onOpenChange,
  personName,
  invite,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  personName: string;
  invite: InviteLink | null;
}) {
  const copy = async () => {
    if (!invite) return;
    try {
      await navigator.clipboard.writeText(invite.url);
      notify.success('Link copiado');
    } catch {
      notify.error('Não foi possível copiar', 'Selecione o link e copie manualmente.');
    }
  };
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Convite pronto"
      description={`Envie para ${personName}. O link vale por 48 horas e só funciona uma vez.`}
      footer={
        <Button variant="secondary" fullWidth onClick={() => onOpenChange(false)}>
          Fechar
        </Button>
      }
    >
      {invite ? (
        <div className="flex flex-col gap-4">
          {invite.whatsappUrl ? (
            <Button variant="primary" size="lg" fullWidth leftIcon={<MessageCircle />} asChild>
              <a href={invite.whatsappUrl} {...externalLinkProps()}>
                Enviar pelo WhatsApp
              </a>
            </Button>
          ) : (
            <InlineAlert tone="warning">Esta pessoa não tem WhatsApp cadastrado. Copie o link e envie por outro meio.</InlineAlert>
          )}
          <Button variant="secondary" fullWidth leftIcon={<Copy />} onClick={() => void copy()}>
            Copiar link
          </Button>
          <p className="break-all rounded-xl bg-surface p-3 font-mono text-caption text-fg-muted">{invite.url}</p>
          <p className="text-label text-fg-muted">Ao gerar um novo convite, o anterior deixa de valer.</p>
        </div>
      ) : null}
    </Sheet>
  );
}
