import type { ReactNode } from 'react';
import { cn } from '../utils/cn';

export interface HeroValueProps {
  /** Rótulo-sobrancelha ("META GLOBAL"): 12 px, 2 px de espaçamento, maiúsculas, cor de destaque. */
  eyebrow?: string;
  value: ReactNode;
  /** Texto pequeno ao lado do valor ("pagos de ..."). */
  suffix?: ReactNode;
  /** Linha secundária abaixo. */
  caption?: ReactNode;
  size?: 'phone' | 'tv';
  className?: string;
}

/** Número grande solto no fundo (sem cartão): 40 a 44 px, peso 800, letter-spacing -1 px (telão 140 px). */
export function HeroValue({ eyebrow, value, suffix, caption, size = 'phone', className }: HeroValueProps) {
  const tv = size === 'tv';
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {eyebrow ? (
        <span className="text-overline uppercase" style={{ color: 'var(--act)' }}>
          {eyebrow}
        </span>
      ) : null}
      <div className="flex flex-wrap items-baseline gap-x-2.5">
        <span className={cn('display tabular-nums text-fg', tv ? 'text-tv' : 'text-hero')}>{value}</span>
        {suffix ? <span className="text-[13px] text-fg-muted">{suffix}</span> : null}
      </div>
      {caption ? <span className="text-body text-fg-muted">{caption}</span> : null}
    </div>
  );
}
