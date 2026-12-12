import { ROLE_GROUPS, doorTicketViewSchema, hasAnyRole } from '@credenciador/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, UserCheck } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router';
import { Button, ErrorState, PageHeader, Skeleton } from '@/design-system';
import { useSession } from '@/features/auth/session';
import { apiFetch } from '@/lib/api';
import { CorrectionSheet } from '../components/CorrectionSheet';
import { ReauthSheet } from '../components/ReauthSheet';
import { TicketScreenBody } from '../components/TicketScreenBody';
import { ValidationResultScreen } from '../components/ValidationResultScreen';
import { useTicketPrint } from '../label/use-ticket-print';
import { unlockAudio } from '../sound';
import { DOOR_PATHS, useEventTimeZone } from '../use-door-paths';
import { useValidationFlow } from '../use-validation-flow';

const viewKey = (ticketId: string) => ['door', 'ticket', ticketId] as const;

/** Tela do ingresso do participante (rota /credenciamento/ingresso/:ticketId): QR, etiqueta, impressão e check-in. */
export default function DoorTicketPage() {
  const { ticketId = '' } = useParams();
  const client = useQueryClient();
  const timeZone = useEventTimeZone();
  const query = useQuery({
    queryKey: viewKey(ticketId),
    queryFn: ({ signal }) =>
      apiFetch(`/badge-labels/tickets/${ticketId}/view`, { schema: doorTicketViewSchema, signal }),
    enabled: ticketId !== '',
    retry: false,
  });
  const { phase, submit, retry, resumeAfterReauth, reset } = useValidationFlow();
  const view = query.data;
  const print = useTicketPrint(ticketId, { auto: false, timeZone, initialLabel: view?.label ?? null });
  const { roles } = useSession();
  const canEdit = hasAnyRole(roles, ROLE_GROUPS.CHECKIN);
  const [editing, setEditing] = useState(false);

  const checkIn = () => {
    unlockAudio();
    void submit({ method: 'MANUAL', ticketId });
  };
  const finish = () => {
    reset();
    void client.invalidateQueries({ queryKey: viewKey(ticketId) });
    void client.invalidateQueries({ queryKey: ['door', 'search'] });
  };

  return (
    <div className="mx-auto grid w-full max-w-md gap-4" data-testid="door-ticket-page">
      <PageHeader title="Ingresso" back={DOOR_PATHS.scan} />
      {query.isPending ? (
        <div className="grid gap-3" role="status" aria-label="Carregando o ingresso">
          <Skeleton className="h-20" />
          <Skeleton className="h-56" />
        </div>
      ) : query.isError || !view ? (
        <ErrorState title="Não foi possível abrir o ingresso" onRetry={() => void query.refetch()} />
      ) : (
        <>
          <h2 className="text-h1 text-balance break-words" data-testid="ticket-name">
            {view.customer.name}
          </h2>
          <TicketScreenBody
            holder={view.customer}
            category={view.ticket.category}
            area={view.ticket.area ?? null}
            tier={view.label?.tier ?? null}
            status={view.ticket.status}
            validatedAt={view.ticket.validatedAt}
            validatedByName={view.ticket.validatedByName}
            print={print}
            timeZone={timeZone}
            hideName
          />
          {canEdit && view.ticket.status !== 'REVOKED' ? (
            <Button variant="secondary" size="lg" fullWidth leftIcon={<Pencil aria-hidden="true" />} onClick={() => setEditing(true)} data-testid="edit-holder">
              Editar dados
            </Button>
          ) : null}
          {canEdit ? (
            <CorrectionSheet
              open={editing}
              onOpenChange={setEditing}
              ticketId={ticketId}
              name={view.customer.name}
              company={view.customer.company}
              canEditTicket
              onCorrected={() => {
                void client.invalidateQueries({ queryKey: viewKey(ticketId) });
                void print.refresh();
              }}
            />
          ) : null}
          {view.ticket.status !== 'REVOKED' && !view.ticket.validatedAt ? (
            <Button variant="primary" size="xl" fullWidth leftIcon={<UserCheck aria-hidden="true" />} onClick={checkIn}>
              Fazer check-in
            </Button>
          ) : null}
        </>
      )}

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
