import {
  AUDIT_ACTION_LABELS,
  AUDIT_OUTCOMES,
  ROLE_LABELS,
  type AuditLog,
  type ListAuditLogsInput,
} from '@credenciador/shared';
import { ChevronDown, ChevronRight, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  FilterBar,
  Input,
  PageHeader,
  Pagination,
  Select,
  Skeleton,
} from '@/design-system';
import { useCurrentEvent } from '@/features/events/queries';
import { formatDateTime } from '@/lib/format';
import { dayBoundaryIso } from '../period';
import { useAuditLogs, useStaffOptions } from '../queries';

const ALL = 'all';
const PAGE_SIZE = 25;

/** Grupos de ação (prefixo aceito pela API) com rótulo pt-BR. */
const ACTION_GROUPS: { value: string; label: string }[] = [
  { value: 'auth.', label: 'Acesso e sessões' },
  { value: 'user.', label: 'Equipe' },
  { value: 'profile.', label: 'Perfil' },
  { value: 'customer.', label: 'Participantes' },
  { value: 'checkin.', label: 'Check-in' },
  { value: 'ticket.validation.', label: 'Validações de ingresso' },
  { value: 'ticket.', label: 'Ingressos (todas)' },
  { value: 'import.', label: 'Importações' },
  { value: 'order.', label: 'Pedidos' },
  { value: 'payment.', label: 'Pagamentos' },
  { value: 'discount.', label: 'Descontos' },
  { value: 'cancellation.', label: 'Cancelamentos' },
  { value: 'goal.', label: 'Meta' },
  { value: 'product.', label: 'Cardápio' },
  { value: 'schedule.', label: 'Cronograma' },
  { value: 'template.', label: 'Mensagens' },
  { value: 'announcement.', label: 'Comunicados' },
  { value: 'assistant.', label: 'Atena' },
  { value: 'event.', label: 'Evento' },
];

const ACTION_LABELS: Record<string, string> = AUDIT_ACTION_LABELS;

function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action;
}

/** Perfis gravados no registro (texto: registros antigos podem trazer "CUSTOMER"). */
function rolesLabel(roles: string[]): string {
  const labels: Record<string, string> = ROLE_LABELS;
  return roles.map((role) => labels[role] ?? role).join(', ');
}

function AuditRow({ log, timeZone }: { log: AuditLog; timeZone: string }) {
  const [open, setOpen] = useState(false);
  const detailsId = `audit-${log.id}`;
  const metadata = Object.entries(log.metadata);
  const actor = log.actor.label ?? 'Sistema / não identificado';
  return (
    <li className="py-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailsId}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-start gap-3 rounded-md p-1 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        <span aria-hidden="true" className="mt-0.5 text-fg-muted">
          {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-body font-medium text-fg">{actionLabel(log.action)}</span>
            <Badge tone={log.outcome === 'SUCCESS' ? 'success' : 'danger'}>
              {log.outcome === 'SUCCESS' ? 'Sucesso' : 'Falha'}
            </Badge>
          </span>
          <span className="text-caption text-fg-muted">
            {actor}
            {log.actor.roles.length > 0 ? ` (${rolesLabel(log.actor.roles)})` : ''} · {formatDateTime(log.occurredAt, timeZone)}
            {log.ip ? ` · IP ${log.ip}` : ''}
          </span>
        </span>
      </button>
      {open ? (
        <dl id={detailsId} className="mt-2 ml-8 grid gap-1 rounded-md bg-surface-muted p-3 text-caption">
          <div className="flex gap-2">
            <dt className="text-fg-subtle">Código da ação:</dt>
            <dd className="font-mono text-fg">{log.action}</dd>
          </div>
          {log.entityType ? (
            <div className="flex gap-2">
              <dt className="text-fg-subtle">Registro:</dt>
              <dd className="font-mono break-all text-fg">
                {log.entityType}
                {log.entityId ? ` · ${log.entityId}` : ''}
              </dd>
            </div>
          ) : null}
          {log.userAgent ? (
            <div className="flex gap-2">
              <dt className="text-fg-subtle">Dispositivo:</dt>
              <dd className="break-all text-fg">{log.userAgent}</dd>
            </div>
          ) : null}
          {metadata.map(([key, value]) => (
            <div key={key} className="flex gap-2">
              <dt className="text-fg-subtle">{key}:</dt>
              <dd className="font-mono break-all text-fg">
                {typeof value === 'string' ? value : JSON.stringify(value)}
              </dd>
            </div>
          ))}
          {metadata.length === 0 && !log.entityType ? <dd className="text-fg-muted">Sem detalhes adicionais.</dd> : null}
        </dl>
      ) : null}
    </li>
  );
}

export default function AuditPage() {
  const event = useCurrentEvent();
  const timeZone = event.data?.timezone ?? 'America/Sao_Paulo';
  const staff = useStaffOptions();
  const [group, setGroup] = useState(ALL);
  const [action, setAction] = useState(ALL);
  const [outcome, setOutcome] = useState(ALL);
  const [actor, setActor] = useState(ALL);
  const [fromDay, setFromDay] = useState('');
  const [toDay, setToDay] = useState('');
  const [page, setPage] = useState(1);

  const actionFilter = action !== ALL ? action : group !== ALL ? group : undefined;
  const from = dayBoundaryIso(fromDay, timeZone, 'start');
  const to = dayBoundaryIso(toDay, timeZone, 'end');
  const params: ListAuditLogsInput = {
    page,
    pageSize: PAGE_SIZE,
    ...(actionFilter ? { action: actionFilter } : {}),
    ...(outcome !== ALL ? { outcome: outcome as ListAuditLogsInput['outcome'] } : {}),
    ...(actor !== ALL ? { actorUserId: actor } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  };
  const query = useAuditLogs(params);
  const hasFilters = group !== ALL || action !== ALL || outcome !== ALL || actor !== ALL || fromDay !== '' || toDay !== '';

  const filter = <T,>(setter: (value: T) => void) => (value: T) => {
    setter(value);
    setPage(1);
  };
  const actionsInGroup = Object.keys(AUDIT_ACTION_LABELS).filter((key) => group === ALL || key.startsWith(group));
  const clear = () => {
    setGroup(ALL);
    setAction(ALL);
    setOutcome(ALL);
    setActor(ALL);
    setFromDay('');
    setToDay('');
    setPage(1);
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Auditoria" description="Registro permanente de quem fez o quê, quando e de onde." />
      <FilterBar>
        <Select
          aria-label="Grupo de ações"
          value={group}
          onValueChange={(value) => {
            setGroup(value);
            setAction(ALL);
            setPage(1);
          }}
          options={[{ value: ALL, label: 'Todos os grupos' }, ...ACTION_GROUPS]}
        />
        <Select
          aria-label="Ação"
          value={action}
          onValueChange={filter(setAction)}
          options={[
            { value: ALL, label: 'Todas as ações' },
            ...actionsInGroup.map((key) => ({ value: key, label: actionLabel(key) })),
          ]}
        />
        <Select
          aria-label="Resultado"
          value={outcome}
          onValueChange={filter(setOutcome)}
          options={[
            { value: ALL, label: 'Qualquer resultado' },
            ...AUDIT_OUTCOMES.map((o) => ({ value: o, label: o === 'SUCCESS' ? 'Sucesso' : 'Falha' })),
          ]}
        />
        <Select
          aria-label="Usuário"
          value={actor}
          onValueChange={filter(setActor)}
          options={[
            { value: ALL, label: 'Todos os usuários' },
            ...(staff.data?.items ?? []).map((u) => ({ value: u.id, label: u.name })),
          ]}
        />
        <Field label="De">
          <Input type="date" value={fromDay} max={toDay || undefined} onChange={(e) => filter(setFromDay)(e.target.value)} />
        </Field>
        <Field label="Até">
          <Input type="date" value={toDay} min={fromDay || undefined} onChange={(e) => filter(setToDay)(e.target.value)} />
        </Field>
        {hasFilters ? (
          <Button variant="ghost" size="sm" onClick={clear}>
            Limpar filtros
          </Button>
        ) : null}
      </FilterBar>

      {query.isPending ? (
        <Card className="flex flex-col gap-3 p-4" aria-busy="true" aria-label="Carregando registros">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </Card>
      ) : query.isError && !query.data ? (
        <ErrorState
          title="Não foi possível carregar a auditoria"
          description={query.error.message}
          onRetry={() => void query.refetch()}
        />
      ) : query.data && query.data.items.length === 0 ? (
        <EmptyState
          icon={<ShieldCheck aria-hidden="true" />}
          title={hasFilters ? 'Nenhum registro com esses filtros' : 'Nenhum registro de auditoria'}
          description={hasFilters ? 'Ajuste ou limpe os filtros.' : 'As ações do sistema aparecem aqui.'}
          action={
            hasFilters ? (
              <Button variant="secondary" onClick={clear}>
                Limpar filtros
              </Button>
            ) : undefined
          }
        />
      ) : query.data ? (
        <>
          <Card className="p-4">
            <ul className="divide-y divide-line" aria-label="Registros de auditoria">
              {query.data.items.map((log) => (
                <AuditRow key={log.id} log={log} timeZone={timeZone} />
              ))}
            </ul>
          </Card>
          <Pagination
            page={query.data.page}
            totalPages={query.data.totalPages}
            total={query.data.total}
            onPageChange={setPage}
          />
        </>
      ) : null}
    </div>
  );
}
