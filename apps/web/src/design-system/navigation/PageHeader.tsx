import type { ReactNode } from 'react';
import { BackButton } from './BackButton';

export interface PageHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  /** Caminho de destino, ou `true` para voltar à página anterior. */
  back?: string | boolean;
  actions?: ReactNode;
}

/** Cabeçalho de página: voltar opcional, título (h1), descrição e ações à direita. */
export function PageHeader({ title, description, back, actions }: PageHeaderProps) {
  return (
    <header className="mb-6 flex flex-col gap-3">
      {back ? <BackButton {...(typeof back === 'string' ? { to: back } : {})} /> : null}
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-[min(100%,16rem)] flex-1">
          <h1 className="text-h1 text-fg">{title}</h1>
          {description ? <p className="mt-1 text-body-lg text-fg-muted">{description}</p> : null}
        </div>
        {actions ? <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </header>
  );
}
