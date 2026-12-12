import { X } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { Dialog } from 'radix-ui';
import type { ReactNode } from 'react';
import { IconButton } from '../actions/IconButton';
import { cn } from '../utils/cn';
import { DURATION, EASE_EMPHASIZED } from '../utils/motion-tokens';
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

const SIZES = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl' } as const;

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
                  className="fixed inset-0 z-(--z-overlay) bg-overlay"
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
                      'glass-float pointer-events-auto flex max-h-[calc(100dvh-2rem)] w-full flex-col rounded-2xl outline-none',
                      SIZES[size],
                    )}
                    initial={{ opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.98 }}
                    transition={{ duration: DURATION.slow, ease: EASE_EMPHASIZED }}
                  >
                    <div className="flex items-start justify-between gap-3 px-5 pb-2 pt-5">
                      <div className="min-w-0">
                        <Dialog.Title className="text-h3 text-fg">{title}</Dialog.Title>
                        {description ? (
                          <Dialog.Description className="mt-1 text-body text-fg-muted">
                            {description}
                          </Dialog.Description>
                        ) : null}
                      </div>
                      <Dialog.Close asChild>
                        <IconButton label="Fechar" icon={<X />} variant="ghost" />
                      </Dialog.Close>
                    </div>
                    <div className="min-h-0 flex-1 overflow-y-auto px-5 py-2">{children}</div>
                    {footer ? (
                      <div className="flex flex-wrap justify-end gap-2 px-5 pb-5 pt-3">{footer}</div>
                    ) : (
                      <div className="h-3" />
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
