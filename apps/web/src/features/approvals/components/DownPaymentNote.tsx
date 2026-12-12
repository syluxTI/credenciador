import { formatBRL } from '@credenciador/shared';

export interface DownPaymentInfo {
  totalCents: number;
  balanceCents: number;
  balanceInstallments: number;
  balanceNote: string | null;
}

/** Resumo de uma venda com entrada, para o líder decidir sabendo que o restante será parcelado. */
export function DownPaymentNote({ paidCents, info }: { paidCents: number; info: DownPaymentInfo }) {
  return (
    <div className="rounded-xl border border-line bg-surface-muted px-3.5 py-3 text-body" aria-label="Venda com entrada">
      <p className="font-semibold text-fg">
        Entrada {formatBRL(paidCents)} de {formatBRL(info.totalCents)} · saldo {formatBRL(info.balanceCents)} em{' '}
        {info.balanceInstallments} {info.balanceInstallments === 1 ? 'parcela' : 'parcelas'}
      </p>
      {info.balanceNote ? <p className="mt-1 text-fg-muted">{info.balanceNote}</p> : null}
    </div>
  );
}
