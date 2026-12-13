import { X } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { Dialog } from 'radix-ui';
import type { ReactNode } from 'react';
import { cn } from '../utils/cn';
import { DURATION, EASE_STANDARD } from '../utils/motion-tokens';
import { MotionRoot } from '../utils/MotionRoot';

export interface ModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
}

/* DS §06: min(100%, 560px) de largura, no máximo 88svh de altura, fundo com blur de 18px. */
const SIZES = {
  sm: 'w-[min(100%,26rem)]',
  md: 'w-[min(100%,35rem)]',
  lg: 'w-[min(100%,46rem)]',
} as const;

/** Diálogo modal centralizado (foco preso, Esc fecha, devolve o foco ao gatilho). */
export function Modal({ open, onOpenChange, title, description, children, footer, size = 'md' }: ModalProps) {
  return (
    <MotionRoot>
      <Dialog.Root open={open} onOpenChange={onOpenChange}>
        <AnimatePresence>
          {open ? (
            <Dialog.Portal forceMount>
              <Dialog.Overlay asChild forceMount>
                <m.div
                  className="fixed inset-0 z-(--z-overlay) bg-overlay backdrop-blur-[18px]"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: DURATION.base }}
                />
              </Dialog.Overlay>
              <div className="pointer-events-none fixed inset-0 z-(--z-modal) grid place-items-center p-4">
                <Dialog.Content
                  asChild
                  forceMount
                  {...(description ? {} : { 'aria-describedby': undefined })}
                >
                  <m.div
                    className={cn(
                      'glass-float pointer-events-auto flex max-h-[88svh] flex-col rounded-2xl outline-none',
                      SIZES[size],
                    )}
                    initial={{ opacity: 0, scale: 0.96, y: 8 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.98, y: 4 }}
                    transition={{ duration: DURATION.slow, ease: EASE_STANDARD }}
                  >
                    {/* Padding de modal do DS: 34 a 36px. */}
                    <div className="flex items-start justify-between gap-4 px-(--modal-pad) pt-(--modal-pad) pb-3">
                      <div className="min-w-0">
                        <Dialog.Title className="text-h3 text-fg">{title}</Dialog.Title>
                        {description ? (
                          <Dialog.Description className="mt-2 text-body text-fg-muted">
                            {description}
                          </Dialog.Description>
                        ) : null}
                      </div>
                      {/* Ação circular do DS: 32px, borda 1px, ícone 12px; no hover o fundo preenche e gira 90°. */}
                      <Dialog.Close
                        aria-label="Fechar"
                        title="Fechar"
                        className={
                          'group/x grid size-8 shrink-0 place-items-center rounded-full border border-line ' +
                          'text-fg-muted transition-[transform,background-color,color,border-color] ' +
                          'duration-(--duration-slow) ease-standard hover:rotate-90 hover:border-(--fg) ' +
                          'hover:bg-(--fg) hover:text-(--canvas)'
                        }
                      >
                        <X aria-hidden="true" className="size-3 stroke-[1.5]" />
                      </Dialog.Close>
                    </div>
                    <div className="min-h-0 flex-1 overflow-y-auto px-(--modal-pad) py-2">{children}</div>
                    {footer ? (
                      <div className="flex flex-wrap justify-end gap-3 px-(--modal-pad) pt-4 pb-(--modal-pad)">
                        {footer}
                      </div>
                    ) : (
                      <div className="h-(--modal-pad)" />
                    )}
                  </m.div>
                </Dialog.Content>
              </div>
            </Dialog.Portal>
          ) : null}
        </AnimatePresence>
      </Dialog.Root>
    </MotionRoot>
  );
}
