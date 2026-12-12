import type { HTMLAttributes } from 'react';
import { cn } from '../utils/cn';

/** Bloco de carregamento com brilho deslizante (1,4s). Decorativo: o contêiner deve anunciar o estado. */
export function Skeleton({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'motion-safe-shimmer animate-shimmer rounded-sm bg-surface-muted',
        'bg-[linear-gradient(90deg,transparent_0%,color-mix(in_srgb,var(--fg)_7%,transparent)_50%,transparent_100%)] bg-[length:200%_100%]',
        className,
      )}
      {...rest}
    />
  );
}
