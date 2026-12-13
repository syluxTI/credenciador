import { formatBRL, formatDocument, PARTICIPANT_DATA_SOURCE_LABELS, TICKET_ORIGIN_LABELS, ORDER_STATUS_LABELS } from '@credenciador/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import {
  BackButton,
  Button,
  ErrorState,
  IconChat,
  IconEdit,
  IconPlus,
  InlineAlert,
  Skeleton,
  StatusPill,
  TicketSeal,
  notify,
} from '@/design-system';
import { inGroup } from '@/features/auth/roles';
import { useSession } from '@/features/auth/session';
import { formatDate, formatWhatsapp } from '@/lib/format';
import { EditPhoneSheet } from '../components/EditPhoneSheet';
import { activeLabel, initialsOf, negotiationPill, negotiationSentence } from '../format';
import { useParticipant, useRevealParticipantDocument } from '../queries';

const REVEAL_MS = 30_000;

function Row({ label, children, last = false }: { label: string; children: ReactNode; last?: boolean }) {
  return (
    <div className={`flex items-center justify-between gap-4 py-2.5 ${last ? '' : 'border-b border-line'}`}>
      <span className="shrink-0 text-body text-fg-muted">{label}</span>
      <span className="min-w-0 break-words text-right text-body font-semibold text-fg">{children}</span>
    </div>
  );
}

const missing = <span className="font-normal text-fg-muted">Não informado</span>;

/** Ficha do cliente (tela Ficha): dados, situação da negociação, WhatsApp editável e CPF com revelação auditada. */
export default function ParticipantPage() {
  const { customerId = '' } = useParams();
  const { roles } = useSession();
  const detail = useParticipant(customerId);
  const reveal = useRevealParticipantDocument(customerId);
  const [revealedState, setRevealed] = useState<{ customerId: string; document: string } | null>(null);
  // O CPF completo só vale para o cliente que o pediu.
  const revealed = revealedState?.customerId === customerId ? revealedState.document : null;
  const [editing, setEditing] = useState(false);

  // O CPF completo some sozinho; nunca fica guardado além da tela.
  useEffect(() => {
    if (!revealed) return;
    const timer = setTimeout(() => setRevealed(null), REVEAL_MS);
    return () => clearTimeout(timer);
  }, [revealed]);

  if (detail.isPending) {
    return (
      <div className="flex flex-col gap-4 pt-2" aria-busy="true" aria-label="Carregando a ficha">
        <Skeleton className="h-11 w-11 rounded-2xl" />
        <Skeleton className="h-16 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-[18px]" />
      </div>
    );
  }
  if (detail.isError) {
    const notFound = (detail.error as { status?: number }).status === 404;
    return (
      <div className="flex flex-col gap-4 pt-2">
        <BackButton to="/clientes" />
        <ErrorState
          title={notFound ? 'Cliente não encontrado' : 'Não foi possível carregar a ficha'}
          {...(notFound ? {} : { onRetry: () => void detail.refetch() })}
        />
      </div>
    );
  }

  const p = detail.data;
  const pill = negotiationPill(p.negotiation);
  const sentence = negotiationSentence(p.negotiation);
  const bannerStyle =
    p.negotiation.state === 'FREE'
      ? { bg: 'var(--oks)', dot: 'var(--ok)' }
      : p.negotiation.state === 'PAID'
        ? { bg: 'var(--acs)', dot: 'var(--fg)' }
        : { bg: 'var(--was)', dot: 'var(--wa)' };
  const canSell = inGroup(roles, 'SALES');
  const newOrderPath = `/pedidos/novo?cliente=${p.customerId}${canSell ? '' : '&direto=1'}`;
  const showReveal = () =>
    reveal.mutate(undefined, {
      onSuccess: (result) => setRevealed({ customerId, document: result.document }),
      onError: () => notify.error('Não foi possível mostrar o documento agora.'),
    });
  const phoneChanged = p.phoneChangedAt !== null;
  const companyDocument = p.companyDocument ? formatDocument(p.companyDocument) : null;

  return (
    <div className="flex flex-col gap-4 pb-4">
      <div className="flex items-center justify-between pt-1">
        <BackButton to="/clientes" />
        <span className="text-body text-fg-muted">Ficha do cliente</span>
        <span className="w-11" aria-hidden="true" />
      </div>

      <div className="flex items-center gap-3.5">
        <span
          aria-hidden="true"
          className="grid size-16 shrink-0 place-items-center rounded-full bg-(--sf2) text-h3 font-bold"
          style={{ border: `1px solid ${p.category?.tier === 'VIP' ? 'var(--fg)' : 'var(--line)'}` }}
        >
          {initialsOf(p.name)}
        </span>
        <div className="flex min-w-0 flex-col gap-1.5">
          <h1 className="break-words text-h2 text-fg">{p.name}</h1>
          <div className="flex flex-wrap gap-1.5">
            <TicketSeal tier={p.category?.tier ?? null} category={p.category?.name ?? null} />
            {p.origin ? (
              <span className="rounded-full bg-(--sf2) px-2.5 py-1 text-caption font-semibold text-fg">
                {TICKET_ORIGIN_LABELS[p.origin]}
              </span>
            ) : null}
            {p.activeSince ? (
              <span className="rounded-full px-2.5 py-1 text-caption font-semibold text-fg" style={{ backgroundColor: 'var(--oks)' }}>
                Ativo {activeLabel(p.activeSince)}
              </span>
            ) : (
              <span className="rounded-full bg-(--sf2) px-2.5 py-1 text-caption font-semibold text-fg-muted">Não entrou hoje</span>
            )}
          </div>
        </div>
      </div>

      {p.negotiation.orderId ? (
        <Link
          to={`/pedidos/${p.negotiation.orderId}`}
          data-testid="negotiation-banner"
          className="flex items-center gap-2.5 rounded-2xl px-3.5 py-3 text-label text-fg"
          style={{ backgroundColor: bannerStyle.bg }}
        >
          <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: bannerStyle.dot }} />
          <span className="min-w-0 flex-1">
            <b>{sentence.strong}</b> {sentence.rest} Pedido {p.negotiation.orderNumber}.
          </span>
        </Link>
      ) : (
        <div
          data-testid="negotiation-banner"
          className="flex items-center gap-2.5 rounded-2xl px-3.5 py-3 text-label text-fg"
          style={{ backgroundColor: bannerStyle.bg }}
        >
          <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: bannerStyle.dot }} />
          <span>
            <b>{sentence.strong}</b> {sentence.rest}
          </span>
        </div>
      )}
      <span className="sr-only">{pill.label}</span>

      <section aria-label="Dados do cliente" className="rounded-[18px] border border-line bg-surface px-4 py-1">
        <Row label="Empresa">{p.company ?? missing}</Row>
        <Row label="Cargo">{p.jobTitle ?? missing}</Row>
        <Row label="Faturamento">{p.revenueRange ?? missing}</Row>
        <Row label="Colaboradores">{p.employeeCount ?? missing}</Row>
        <div className="flex items-center justify-between gap-3 border-b border-line py-2">
          <span className="shrink-0 text-body text-fg-muted">WhatsApp</span>
          <span className="flex min-w-0 items-center gap-2 text-body font-semibold text-fg">
            {p.phone ? formatWhatsapp(p.phone) : missing}
            <button
              type="button"
              aria-label="Editar telefone"
              onClick={() => setEditing(true)}
              className="grid size-9 shrink-0 place-items-center rounded-xl text-fg active:opacity-70"
              style={{ backgroundColor: 'var(--acs)' }}
            >
              <IconEdit size={16} />
            </button>
          </span>
        </div>
        {phoneChanged ? (
          <p className="border-b border-line py-2 text-caption text-fg-muted" data-testid="phone-history">
            Alterado por {p.phoneChangedByDisplayName ?? 'alguém da equipe'} em {formatDate(p.phoneChangedAt)}.
            {p.phoneOriginal ? ` Original: ${formatWhatsapp(p.phoneOriginal)}.` : ''}
          </p>
        ) : null}
        <Row label="E-mail">{p.email ?? missing}</Row>
        <div className="flex items-center justify-between gap-3 border-b border-line py-2.5">
          <span className="shrink-0 text-body text-fg-muted">{p.documentType === 'CNPJ' ? 'CNPJ' : 'CPF'}</span>
          <span className="flex min-w-0 items-center gap-2 text-body font-semibold text-fg">
            <span data-testid="document">{revealed ?? p.documentMasked}</span>
            {revealed ? (
              <Button size="sm" variant="ghost" onClick={() => setRevealed(null)}>
                Ocultar
              </Button>
            ) : (
              <Button size="sm" variant="secondary" loading={reveal.isPending} onClick={showReveal}>
                Mostrar {p.documentType === 'CNPJ' ? 'CNPJ' : 'CPF'}
              </Button>
            )}
          </span>
        </div>
        <Row label="CNPJ da empresa" last>
          {companyDocument ?? missing}
        </Row>
      </section>
      {revealed ? (
        <InlineAlert tone="info">O documento completo some sozinho em 30 segundos. Cada consulta fica registrada.</InlineAlert>
      ) : null}

      {p.checkinDays.length > 0 ? (
        <p className="text-label text-fg-muted">Presente em: {p.checkinDays.map((day) => formatDate(`${day}T12:00:00-03:00`)).join(', ')}</p>
      ) : null}
      <p className="text-caption text-fg-muted">Origem dos dados: {PARTICIPANT_DATA_SOURCE_LABELS[p.dataSource]}.</p>

      {p.orders.length > 0 ? (
        <section aria-label="Pedidos" className="flex flex-col gap-2">
          <h2 className="text-title text-fg">Pedidos</h2>
          <ul className="flex flex-col gap-2">
            {p.orders.map((order) => (
              <li key={order.id}>
                <Link
                  to={`/pedidos/${order.id}`}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-fg active:opacity-80"
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-body font-semibold">
                      Pedido {order.number}
                      {order.productNames.length ? ` · ${order.productNames.join(', ')}` : ''}
                    </span>
                    <span className="text-caption text-fg-muted">
                      {order.sellerDisplayName ?? 'Sem vendedor'} · {formatBRL(order.totalCents)}
                    </span>
                  </span>
                  <StatusPill tone={order.status === 'PAID' || order.status === 'CONTRACT_SIGNED' ? 'cash' : order.status === 'OPEN' ? 'neutral' : 'wait'}>
                    {ORDER_STATUS_LABELS[order.status]}
                  </StatusPill>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="sticky bottom-24 z-10 grid grid-cols-2 gap-3 pt-2">
        <Link
          to={`/clientes/${p.customerId}/whatsapp`}
          className="flex h-14 items-center justify-center gap-2 rounded-2xl border border-line bg-surface text-title text-fg active:opacity-80"
        >
          <IconChat size={20} />
          WhatsApp
        </Link>
        <Link
          to={newOrderPath}
          className="flex h-14 items-center justify-center gap-2 rounded-full text-title text-(--canvas) active:opacity-80"
          style={{ backgroundColor: 'var(--fg)' }}
        >
          <IconPlus size={20} />
          Montar pedido
        </Link>
      </div>

      <EditPhoneSheet open={editing} onOpenChange={setEditing} customerId={p.customerId} current={p.phone} />
    </div>
  );
}
