import { toast } from 'sonner';

/** Toasts: sucesso 4s, erro 7s (docs/02 §5). */
export const TOAST_DURATION = { success: 4000, error: 7000, default: 5000 } as const;

/** Atalhos com as durações do sistema. */
export const notify = {
  success: (message: string, description?: string) =>
    toast.success(message, { description, duration: TOAST_DURATION.success }),
  error: (message: string, description?: string) =>
    toast.error(message, { description, duration: TOAST_DURATION.error }),
};

export { toast };
