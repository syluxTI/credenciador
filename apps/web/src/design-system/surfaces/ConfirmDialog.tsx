import { AnimatePresence, m } from 'motion/react';
import { AlertDialog } from 'radix-ui';
import { useState, type ReactNode } from 'react';
import { Button } from '../actions/Button';
import { DURATION, EASE_EMPHASIZED } from '../utils/motion-tokens';
import { MotionRoot } from '../utils/MotionRoot';

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'default';
  loading?: boolean;
  onConfirm: () => void | Promise<void>;
}

/**
 * Confirmação de ação (principalmente destrutiva). O foco inicial vai para "Cancelar".
 * Se onConfirm devolver uma Promise, o diálogo fica ocupado até concluir e então fecha.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancelar',
  tone = 'default',
  loading = false,
  onConfirm,
}: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false);
  const working = loading || busy;

  const confirm = async () => {
    setBusy(true);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch {
      // O chamador trata e exibe o erro; o diálogo permanece aberto para nova tentativa.
    } finally {
      setBusy(false);
    }
  };

  return (
    <MotionRoot>
      <AlertDialog.Root open={open} onOpenChange={(next) => (working ? undefined : onOpenChange(next))}>
        <AnimatePresence>
          {open ? (
            <AlertDialog.Portal forceMount>
              <AlertDialog.Overlay asChild forceMount>
                <m.div
                  className="fixed inset-0 z-(--z-overlay) bg-overlay"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: DURATION.base }}
                />
              </AlertDialog.Overlay>
              <div className="pointer-events-none fixed inset-0 z-(--z-modal) grid place-items-center p-4">
                <AlertDialog.Content asChild forceMount>
                  <m.div
                    className="glass-float pointer-events-auto w-full max-w-sm rounded-2xl p-5 outline-none"
                    initial={{ opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.98 }}
                    transition={{ duration: DURATION.slow, ease: EASE_EMPHASIZED }}
                  >
                    <AlertDialog.Title className="text-h3 text-fg">{title}</AlertDialog.Title>
                    <AlertDialog.Description asChild>
                      <div className="mt-2 text-body text-fg-muted">{description}</div>
                    </AlertDialog.Description>
                    <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                      <AlertDialog.Cancel asChild>
                        <Button variant="secondary" disabled={working}>
                          {cancelLabel}
                        </Button>
                      </AlertDialog.Cancel>
                      <Button
                        variant={tone === 'danger' ? 'danger' : 'primary'}
                        loading={working}
                        onClick={() => void confirm()}
                      >
                        {confirmLabel}
                      </Button>
                    </div>
                  </m.div>
                </AlertDialog.Content>
              </div>
            </AlertDialog.Portal>
          ) : null}
        </AnimatePresence>
      </AlertDialog.Root>
    </MotionRoot>
  );
}
