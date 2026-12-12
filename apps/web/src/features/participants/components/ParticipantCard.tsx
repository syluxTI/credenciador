import type { ParticipantListItem } from '@credenciador/shared';
import { Link } from 'react-router';
import { StatusPill, TicketSeal } from '@/design-system';
import { activeLabel, initialsOf, negotiationPill } from '../format';

/** Cartão da lista de ativos (tela Busca): iniciais, nome, empresa · cargo, selo do ingresso e situação. */
export function ParticipantCard({ item, showActiveTime }: { item: ParticipantListItem; showActiveTime: boolean }) {
  const pill = negotiationPill(item.negotiation);
  const subtitle = [item.company, item.jobTitle].filter(Boolean).join(' · ');
  return (
    <Link
      to={`/clientes/${item.customerId}`}
      className="flex flex-col gap-2.5 rounded-[18px] border border-line bg-surface p-3.5 text-fg active:opacity-80"
    >
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="grid size-[42px] shrink-0 place-items-center rounded-full bg-(--sf2) text-label font-bold"
        >
          {initialsOf(item.name)}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-title font-semibold">{item.name}</span>
          <span className="truncate text-caption text-fg-muted">{subtitle || 'Empresa não informada'}</span>
        </span>
        <TicketSeal tier={item.category?.tier ?? null} category={item.category?.name ?? null} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill tone={pill.tone}>{pill.label}</StatusPill>
        {showActiveTime ? (
          <span className="text-caption text-fg-muted">
            {item.activeSince ? `Ativo ${activeLabel(item.activeSince)}` : 'Ainda não entrou'}
          </span>
        ) : null}
      </div>
    </Link>
  );
}
