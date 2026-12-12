import { Toaster as SonnerToaster } from 'sonner';
import { TOAST_DURATION } from './notify';

/** Sonner tematizado com os tokens do sistema. Montar uma única vez no app. */
export function Toaster() {
  return (
    <SonnerToaster
      position="top-center"
      offset={{ top: 'calc(var(--safe-top) + 12px)' }}
      mobileOffset={{ top: 'calc(var(--safe-top) + 12px)' }}
      gap={10}
      visibleToasts={3}
      closeButton
      duration={TOAST_DURATION.default}
      toastOptions={{
        duration: TOAST_DURATION.default,
        unstyled: false,
        classNames: {
          toast: 'glass-float !bg-surface !border-line !rounded-xl !p-4 !text-body !text-fg !font-sans',
          title: '!text-title !text-fg',
          description: '!text-body !text-fg-muted',
          closeButton: '!bg-surface !border-line !text-fg',
          actionButton: '!bg-brand !text-on-brand !rounded-md !px-3',
          cancelButton: '!bg-surface-muted !text-fg !rounded-md !px-3',
          success: '!border-success',
          error: '!border-danger',
        },
        style: { zIndex: 'var(--z-toast)' },
      }}
      style={{ zIndex: 'var(--z-toast)' }}
    />
  );
}
