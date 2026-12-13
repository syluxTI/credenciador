import { X } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { Dialog } from 'radix-ui';
import type { ReactNode } from 'react';
import { IconButton } from '../actions/IconButton';
import { cn } from '../utils/cn';
import { DURATION, EASE_EMPHASIZED, EASE_EXIT } from '../utils/motion-tokens';
import { MotionRoot } from '../utils/MotionRoot';
import { useMediaQuery } from '../utils/useMediaQuery';

export interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
}

/** Folha inferior no mobile; painel lateral (direita) a partir de md. Vidro com blur (DS §05-06). */
export function Sheet({ open, onOpenChange, title, description, children, footer }: SheetProps) {
  const desktop = useMediaQuery('(min-width: 768px)');
  const hidden = desktop ? { x: '110%', y: 0 } : { x: 0, y: '100%' };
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
              <Dialog.Content asChild forceMount {...(description ? {} : { 'aria-describedby': undefined })}>
                <m.div
                  className={cn(
                    'glass-float fixed inset-x-0 bottom-0 z-(--z-modal) flex max-h-[88svh] flex-col rounded-t-2xl outline-none',
                    'md:inset-y-3 md:left-auto md:right-3 md:max-h-none md:w-[28rem] md:rounded-2xl',
                  )}
                  initial={hidden}
                  animate={{ x: 0, y: 0 }}
                  exit={{ ...hidden, transition: { duration: DURATION.base, ease: EASE_EXIT } }}
                  transition={{ duration: DURATION.slow, ease: EASE_EMPHASIZED }}
                >
                  <div
                    aria-hidden="true"
                    className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong md:hidden"
                  />
                  <div className="flex items-start justify-between gap-3 px-5 pb-2 pt-4">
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
                    <div className="px-5 pb-[max(1.25rem,var(--safe-bottom))] pt-3">{footer}</div>
                  ) : (
                    <div className="h-[max(1rem,var(--safe-bottom))] shrink-0" />
                  )}
                </m.div>
              </Dialog.Content>
            </Dialog.Portal>
          ) : null}
        </AnimatePresence>
      </Dialog.Root>
    </MotionRoot>
  );
}
