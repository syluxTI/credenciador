import { cn } from '../utils/cn';

export interface LivePulseProps {
  /** Texto ao lado do ponto (ex.: "Agora"). Sem texto, o ponto é só decorativo. */
  label?: string;
  className?: string;
}

/** Ponto pulsante de "ao vivo": o acento OK em ponto pequeno, o único uso que o DS §02 permite. */
export function LivePulse({ label, className }: LivePulseProps) {
  return (
    <span className={cn('inline-flex items-center gap-2 text-caption font-medium text-fg', className)}>
      <span aria-hidden="true" data-live className="size-1.5 rounded-full bg-ok animate-vivo" />
      {label}
    </span>
  );
}
