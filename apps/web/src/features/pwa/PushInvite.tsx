import { useCallback, useEffect, useState } from 'react';
import { Button, Sheet } from '@/design-system';
import { pushInviteSnoozed, snoozePushInvite } from './push-invite-storage';
import { pushSupported, usePushSubscription } from './use-push-subscription';

const SHOW_DELAY_MS = 4000;
const RETRY_MS = 2000;
const SNOOZE_MS = 24 * 60 * 60 * 1000;

function otherModalOpen(): boolean {
  return document.querySelector('[role="dialog"], [role="alertdialog"], [aria-modal="true"]') !== null;
}

/**
 * Convite para ativar as notificações logo depois do login. Só aparece com Push suportado e permissão ainda não
 * decidida (`default`); com `denied` não insiste (o Perfil orienta). A permissão só pode ser pedida num gesto do
 * usuário, por isso o botão chama o `enable`.
 */
export function PushInvite() {
  const { status, busy, enable } = usePushSubscription();
  const [open, setOpen] = useState(false);
  const eligible = pushSupported() && Notification.permission === 'default' && status === 'off';

  useEffect(() => {
    if (!eligible || pushInviteSnoozed()) return;
    let timer: ReturnType<typeof setTimeout>;
    const attempt = () => {
      if (pushInviteSnoozed()) return;
      if (otherModalOpen()) {
        timer = setTimeout(attempt, RETRY_MS);
        return;
      }
      setOpen(true);
    };
    timer = setTimeout(attempt, SHOW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [eligible]);

  const dismiss = useCallback(() => {
    snoozePushInvite(SNOOZE_MS);
    setOpen(false);
  }, []);

  const activate = useCallback(() => {
    void enable().finally(() => {
      // Aceitou, negou ou fechou o pedido do navegador: não pergunta de novo agora.
      snoozePushInvite(SNOOZE_MS);
      setOpen(false);
    });
  }, [enable]);

  if (!eligible && !open) return null;
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) dismiss();
      }}
      title="Ativar notificações"
      description="Receba avisos e comunicados da equipe na hora, mesmo com o app fechado."
      footer={
        <div className="flex flex-col gap-2">
          <Button variant="brand" onClick={activate} disabled={busy}>
            Ativar notificações
          </Button>
          <Button variant="secondary" onClick={dismiss}>
            Agora não
          </Button>
        </div>
      }
    >
      <p className="text-body text-fg-muted">
        O navegador vai pedir a sua permissão. Você pode desligar quando quiser, no Perfil.
      </p>
    </Sheet>
  );
}
