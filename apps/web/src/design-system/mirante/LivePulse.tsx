import { cn } from '../utils/cn';

export interface LivePulseProps {
  /** Texto ao lado do ponto (ex.: "Agora"). Sem texto, o ponto é só decorativo. */
  label?: string;
  className?: string;
}

/** Ponto verde piscando: evento ativo / "Agora". */
export function LivePulse({ label, className }: LivePulseProps) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-caption font-semibold text-fg', className)}>
      <span aria-hidden="true" data-live className="size-2 rounded-full bg-[#8bbf4a] animate-vivo" />
      {label}
    </span>
  );
}
