import type { ReactNode } from 'react';
import { cn } from '@/design-system';

/** Cartão-indicador do protótipo (rótulo, número grande, linha de apoio); `gold` = cartão ouro (vendas pagas). */
export function Indicator({ label, value, hint, gold = false }: { label: string; value: ReactNode; hint?: ReactNode; gold?: boolean }) {
  return (
    <div
      className={cn('flex flex-col gap-1.5 rounded-2xl border p-5', gold ? 'border-transparent' : 'border-line bg-surface')}
      style={gold ? { backgroundColor: 'var(--fg)', color: 'var(--canvas)' } : undefined}
    >
      <span className={cn('text-label', gold ? '' : 'text-fg-muted')}>{label}</span>
      <span className="text-[28px] font-extrabold leading-tight tabular-nums">{value}</span>
      {hint ? <span className={cn('text-label', gold ? '' : 'text-fg-muted')}>{hint}</span> : null}
    </div>
  );
}

export function Section({ title, aside, children, className }: { title: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('flex flex-col gap-4', className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-title font-bold text-fg">{title}</h2>
        {aside ? <span className="text-label text-fg-muted">{aside}</span> : null}
      </div>
      {children}
    </section>
  );
}

/** Linhas rótulo + valor com divisória (tabelas simples de relatório). */
export function StatRows({ rows, empty = 'Sem dados no período.' }: { rows: { label: ReactNode; value: ReactNode; detail?: ReactNode }[]; empty?: string }) {
  if (rows.length === 0) return <p className="text-body text-fg-muted">{empty}</p>;
  return (
    <ul className="flex flex-col">
      {rows.map((row, index) => (
        <li key={index} className="flex items-baseline justify-between gap-3 border-t border-line py-2.5 last:border-b">
          <span className="min-w-0 truncate text-body text-fg">
            {row.label}
            {row.detail ? <span className="ml-2 text-label text-fg-muted">{row.detail}</span> : null}
          </span>
          <span className="shrink-0 text-body font-semibold tabular-nums text-fg">{row.value}</span>
        </li>
      ))}
    </ul>
  );
}
