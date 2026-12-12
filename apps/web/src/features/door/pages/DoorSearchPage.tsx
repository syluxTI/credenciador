import type { CustomerSearchResult, DoorTicket } from '@credenciador/shared';
import { Search, UserPlus, UserRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { Link } from 'react-router';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  InlineAlert,
  ListRow,
  SearchField,
  Sheet,
  Skeleton,
  StatusBadge,
} from '@/design-system';
import { formatTime } from '@/lib/format';
import { searchCustomers } from '../api';
import { NotInBaseSheet } from '../components/NotInBaseSheet';
import { ReauthSheet } from '../components/ReauthSheet';
import { ValidationResultScreen } from '../components/ValidationResultScreen';
import { unlockAudio } from '../sound';
import { DOOR_PATHS, useEventTimeZone } from '../use-door-paths';
import { useValidationFlow } from '../use-validation-flow';

const DEBOUNCE_MS = 250;
const MIN_TERM = 3;

function useDebounced(value: string, delay: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/** Busca da porta: nome, CPF/CNPJ completo ou código do ingresso/pedido. Check-in manual por ingresso. */
export default function DoorSearchPage() {
  const client = useQueryClient();
  const timeZone = useEventTimeZone();
  const [text, setText] = useState('');
  const term = useDebounced(text.trim(), DEBOUNCE_MS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notInBase, setNotInBase] = useState(false);
  const { phase, submit, retry, resumeAfterReauth, reset } = useValidationFlow();

  const enabled = term.length >= MIN_TERM;
  const query = useQuery({
    queryKey: ['door', 'search', term],
    queryFn: ({ signal }) => searchCustomers(term, signal),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: 0,
  });

  const items = enabled ? (query.data?.items ?? []) : [];
  const selected = items.find((customer) => customer.id === selectedId) ?? null;
  const typing = text.trim() !== term;

  const credential = (ticketId: string) => {
    unlockAudio();
    setSelectedId(null);
    void submit({ method: 'MANUAL', ticketId });
  };

  const finish = () => {
    reset();
    void client.invalidateQueries({ queryKey: ['door', 'search'] });
  };

  return (
    <div className="mx-auto grid w-full max-w-2xl gap-4">
      <header className="grid gap-1 px-2">
        <h1 className="text-h1 text-fg">Buscar participante</h1>
        <p className="text-body text-fg-muted">Nome, CPF/CNPJ completo ou código do ingresso ou do pedido.</p>
      </header>

      <SearchField
        value={text}
        onChange={setText}
        placeholder="Nome, CPF ou código"
        label="Buscar participante"
        loading={enabled && (query.isFetching || typing)}
        autoFocus
      />

      {!enabled ? (
        <EmptyState
          icon={<Search />}
          title="Encontre o participante"
          description="Digite ao menos 3 caracteres. Para CPF ou CNPJ, digite o documento completo."
        />
      ) : query.isPending ? (
        <div className="grid gap-2" role="status" aria-label="Buscando">
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      ) : query.isError ? (
        <ErrorState title="Não foi possível buscar" onRetry={() => void query.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<UserRound />}
          title="Ninguém encontrado"
          description="Confira a grafia do nome, o documento completo ou o código. Quem não tem ingresso neste evento não aparece."
          action={
            <div className="grid gap-2">
              <Button asChild variant="primary" size="lg" leftIcon={<UserPlus aria-hidden="true" />}>
                <Link to={DOOR_PATHS.newParticipant} data-testid="new-customer">
                  Cadastrar novo cliente
                </Link>
              </Button>
              <Button variant="secondary" size="lg" onClick={() => setNotInBase(true)}>
                Registrar pessoa fora da base
              </Button>
            </div>
          }
        />
      ) : (
        <>
          {query.data?.truncated ? (
            <InlineAlert tone="info">Há mais resultados. Digite mais letras do nome para refinar a busca.</InlineAlert>
          ) : null}
          <ul className="grid gap-2" aria-label="Resultados da busca">
            {items.map((customer) => (
              <li key={customer.id}>
                <ListRow
                  icon={<UserRound />}
                  title={customer.name}
                  description={`${customer.documentMasked} · ${summarize(customer)}`}
                  onClick={() => setSelectedId(customer.id)}
                />
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap justify-center gap-2">
            <Button asChild variant="ghost" size="md" leftIcon={<UserPlus aria-hidden="true" />}>
              <Link to={DOOR_PATHS.newParticipant}>Cadastrar novo cliente</Link>
            </Button>
            <Button variant="ghost" size="md" onClick={() => setNotInBase(true)}>
              Não é nenhum destes? Registrar fora da base
            </Button>
          </div>
        </>
      )}

      <Sheet
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedId(null);
        }}
        title={selected?.name ?? 'Participante'}
        {...(selected ? { description: [selected.company, `${selected.documentType} ${selected.documentMasked}`].filter(Boolean).join(' · ') } : {})}
      >
        {selected ? (
          <div className="grid gap-3" data-testid="customer-panel">
            {selected.tickets.map((ticket) => (
              <TicketCard key={ticket.id} ticket={ticket} timeZone={timeZone} onCredential={() => credential(ticket.id)} />
            ))}
          </div>
        ) : null}
      </Sheet>

      <NotInBaseSheet open={notInBase} onOpenChange={setNotInBase} initialName={/\d/.test(term) ? '' : term} />

      {phase.kind === 'result' || phase.kind === 'unverified' || phase.kind === 'error' ? (
        <ValidationResultScreen phase={phase} timeZone={timeZone} nextLabel="Concluir" onNext={finish} onRetry={retry} />
      ) : null}
      <ReauthSheet open={phase.kind === 'reauth'} pending onSuccess={resumeAfterReauth} onCancel={reset} />
      {phase.kind === 'verifying' ? (
        <div role="status" aria-live="assertive" className="fixed inset-0 z-(--z-scanner) grid place-items-center bg-overlay text-white">
          <p className="text-title">Verificando…</p>
        </div>
      ) : null}
    </div>
  );
}

function summarize(customer: CustomerSearchResult): string {
  const present = customer.tickets.filter((ticket) => ticket.validatedAt).length;
  const total = customer.tickets.length;
  if (total === 1) {
    const only = customer.tickets[0];
    return `${only?.category ?? 'Ingresso'}${only?.validatedAt ? ' · presente hoje' : ''}`;
  }
  return `${total} ingressos${present ? `, ${present} presente${present > 1 ? 's' : ''} hoje` : ''}`;
}

/** Check-in é por dia: `validatedAt` preenchido = já credenciado HOJE (a API devolve PENDING nos demais casos). */
function TicketCard({
  ticket,
  timeZone,
  onCredential,
}: {
  ticket: DoorTicket;
  timeZone: string;
  onCredential: () => void;
}) {
  const presentToday = ticket.validatedAt !== null;
  return (
    <div className="grid gap-3 rounded-lg bg-surface-muted p-4" data-testid="ticket-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="grid min-w-0">
          <p className="text-title text-fg">{ticket.category ?? 'Ingresso'}</p>
          {ticket.holderName ? (
            <p className="truncate text-label text-fg-muted" data-testid="ticket-holder">
              {ticket.holderName}
            </p>
          ) : null}
        </div>
        {presentToday ? <Badge tone="success">Presente hoje</Badge> : <StatusBadge kind="ticket" status={ticket.status} />}
      </div>
      {ticket.externalTicketId || ticket.externalOrderId ? (
        <p className="flex flex-wrap gap-2 text-label text-fg-muted">
          {ticket.externalTicketId ? <Badge>Ingresso {ticket.externalTicketId}</Badge> : null}
          {ticket.externalOrderId ? <Badge>Pedido {ticket.externalOrderId}</Badge> : null}
        </p>
      ) : null}
      {presentToday ? (
        <p className="text-body text-fg-muted">
          Check-in feito às {formatTime(ticket.validatedAt, timeZone).replace(':', 'h')}
          {ticket.validatedByName ? ` por ${ticket.validatedByName}` : ''}
        </p>
      ) : null}
      {ticket.status === 'REVOKED' ? (
        <p className="text-body text-fg-muted">Sem autorização para o evento. Procure a organização.</p>
      ) : null}
      {ticket.status !== 'REVOKED' && !presentToday ? (
        <Button variant="primary" size="xl" fullWidth onClick={onCredential}>
          Fazer check-in
        </Button>
      ) : null}
      <Link to={DOOR_PATHS.ticket(ticket.id)} className="text-label font-semibold text-act underline">
        Ver ingresso
      </Link>
    </div>
  );
}
