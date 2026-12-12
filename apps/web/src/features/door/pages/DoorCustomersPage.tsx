import type { DoorPresenceFilter } from '@credenciador/shared';
import { UserPlus, UserRound, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Button, EmptyState, ErrorState, SearchField, Skeleton, StatusBadge, Badge, cn } from '@/design-system';
import { formatTime } from '@/lib/format';
import { useDoorCustomers } from '../customers-query';
import { DOOR_PATHS, useEventTimeZone } from '../use-door-paths';

const DEBOUNCE_MS = 300;
const MIN_TERM = 2;

const FILTERS: { value: DoorPresenceFilter; label: string }[] = [
  { value: 'ALL', label: 'Todos' },
  { value: 'PRESENT_TODAY', label: 'Presentes hoje' },
  { value: 'NOT_PRESENT_TODAY', label: 'Ainda não chegaram' },
];

function useDebounced(value: string, delay: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/** Lista de clientes do evento para o credenciador: busca, filtro de presença e acesso ao ingresso. */
export default function DoorCustomersPage() {
  const timeZone = useEventTimeZone();
  const [text, setText] = useState('');
  const debounced = useDebounced(text.trim(), DEBOUNCE_MS);
  // Menos de 2 caracteres não é busca válida (a API recusa): lista sem termo.
  const q = debounced.length >= MIN_TERM ? debounced : '';
  const [presence, setPresence] = useState<DoorPresenceFilter>('ALL');
  const list = useDoorCustomers({ q, presence });
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  const total = list.data?.pages[0]?.total;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-3.5 pb-4">
      <header className="flex items-baseline justify-between gap-3 pt-2">
        <h1 className="text-h2 text-fg">Clientes</h1>
        {total !== undefined ? (
          <span data-testid="customers-total" className="text-caption font-semibold text-fg-muted">
            {total.toLocaleString('pt-BR')} {total === 1 ? 'cliente' : 'clientes'}
          </span>
        ) : null}
      </header>

      <Button asChild variant="secondary" size="md" leftIcon={<UserPlus aria-hidden="true" />}>
        <Link to={DOOR_PATHS.newParticipant} data-testid="add-participant">
          Novo cliente
        </Link>
      </Button>

      <SearchField
        value={text}
        onChange={setText}
        placeholder="Nome, empresa ou CPF"
        label="Buscar cliente"
        loading={list.isFetching && !list.isPending}
      />

      <div role="group" aria-label="Filtros" className="flex flex-wrap gap-2">
        {FILTERS.map((filter) => (
          <button
            key={filter.value}
            type="button"
            aria-pressed={presence === filter.value}
            onClick={() => setPresence(filter.value)}
            className={cn(
              'min-h-9 rounded-full px-3.5 text-caption font-bold active:opacity-80',
              presence === filter.value ? 'bg-fg text-canvas' : 'bg-surface-muted text-fg',
            )}
          >
            {filter.label}
          </button>
        ))}
      </div>

      {list.isPending ? (
        <div className="grid gap-2" role="status" aria-label="Carregando clientes">
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
        </div>
      ) : list.isError ? (
        <ErrorState title="Não foi possível carregar os clientes" onRetry={() => void list.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Users />}
          title="Nenhum cliente encontrado"
          description={q || presence !== 'ALL' ? 'Ajuste a busca ou o filtro.' : 'Ainda não há clientes com ingresso neste evento.'}
        />
      ) : (
        <>
          <ul className="grid gap-2" aria-label="Clientes">
            {items.map((customer) => (
              <li key={customer.id} className="grid gap-2 rounded-2xl bg-surface p-3" data-testid="customer-item">
                <div className="flex items-center gap-3">
                  <UserRound aria-hidden="true" className="size-5 shrink-0 text-fg-muted" />
                  <div className="min-w-0">
                    <p className="truncate text-title text-fg">{customer.name}</p>
                    <p className="truncate text-label text-fg-muted">
                      {[customer.company, customer.documentMasked].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                </div>
                <ul className="grid gap-1.5" aria-label={`Ingressos de ${customer.name}`}>
                  {customer.tickets.map((ticket) => (
                    <li key={ticket.id}>
                      <Link
                        to={DOOR_PATHS.ticket(ticket.id)}
                        className="flex min-h-11 items-center justify-between gap-2 rounded-xl bg-surface-muted px-3 py-2 active:opacity-80"
                      >
                        <span className="grid min-w-0">
                          <span className="truncate text-body text-fg">{ticket.category ?? 'Ingresso'}</span>
                          {ticket.holderName && ticket.holderName !== customer.name ? (
                            <span className="truncate text-label text-fg-muted" data-testid="ticket-holder">
                              {ticket.holderName}
                            </span>
                          ) : null}
                        </span>
                        {ticket.status === 'REVOKED' ? (
                          <StatusBadge kind="ticket" status={ticket.status} />
                        ) : ticket.validatedAt ? (
                          <Badge tone="success">Presente {formatTime(ticket.validatedAt, timeZone).replace(':', 'h')}</Badge>
                        ) : (
                          <Badge>Aguardando</Badge>
                        )}
                      </Link>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          {list.hasNextPage ? (
            <Button variant="secondary" size="lg" fullWidth loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
              Carregar mais
            </Button>
          ) : null}
        </>
      )}
    </div>
  );
}
