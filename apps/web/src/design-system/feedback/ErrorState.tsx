import { CircleAlert, RotateCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '../actions/Button';
import { cn } from '../utils/cn';

export interface ErrorStateProps {
  title?: string;
  description?: ReactNode;
  onRetry?: () => void;
  className?: string;
}

/** Estado de erro de carregamento, com "Tentar novamente" quando há como repetir. */
export function ErrorState({
  title = 'Não foi possível carregar',
  description = 'Verifique sua conexão e tente novamente.',
  onRetry,
  className,
}: ErrorStateProps) {
  return (
    <div role="alert" className={cn('flex flex-col items-center gap-3 px-6 py-12 text-center', className)}>
      <div
        aria-hidden="true"
        className="grid size-14 place-items-center rounded-2xl bg-danger-soft text-danger-text"
      >
        <CircleAlert className="size-7 stroke-[1.75]" />
      </div>
      <h3 className="text-h3 text-fg">{title}</h3>
      {description ? <p className="max-w-sm text-body text-fg-muted">{description}</p> : null}
      {onRetry ? (
        <Button
          variant="secondary"
          leftIcon={<RotateCw className="size-4" />}
          onClick={onRetry}
          className="mt-2"
        >
          Tentar novamente
        </Button>
      ) : null}
    </div>
  );
}
