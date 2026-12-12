import {
  createAnnouncementRequestSchema,
  ROLE_AUDIENCE_LABELS,
  type Announcement,
  type Role,
} from '@credenciador/shared';
import { useState } from 'react';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  notify,
  OwlTile,
  PageHeader,
  SegmentedControl,
  Skeleton,
  Textarea,
  cn,
} from '@/design-system';
import { useSession } from '@/features/auth/session';
import { isApiError } from '@/lib/api';
import { zonedInputToIso } from '@/features/admin-event/zoned-time';
import { noticeTime } from '@/features/notices/notice-time';
import {
  useAnnouncements,
  useAudienceCount,
  useCancelAnnouncement,
  useCreateAnnouncement,
  useEventTimezone,
} from '../api';

/** Perfis oferecidos como público (a barra do protótipo: equipe toda, vendedores, caixa, credenciamento, líderes). */
const AUDIENCE_ROLES: Role[] = ['SELLER', 'CASHIER', 'CREDENTIALER', 'LEADER'];
const MAX = 500;

function Chip({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        'min-h-11 rounded-full px-4 text-label font-bold transition-colors',
        selected ? 'bg-brand text-on-brand' : 'bg-surface-muted text-fg',
      )}
    >
      {children}
    </button>
  );
}

function SentRow({ item, onCancel }: { item: Announcement; onCancel: (item: Announcement) => void }) {
  let status: string;
  if (item.canceledAt) status = 'cancelado';
  else if (item.sentAt) status = `${noticeTime(item.sentAt)} · ${String(item.readCount)} ${item.readCount === 1 ? 'lido' : 'lidos'}`;
  else status = `agendado ${item.scheduledFor ? noticeTime(item.scheduledFor) : ''}`.trim();
  const pending = !item.sentAt && !item.canceledAt;
  return (
    <li className="flex items-start justify-between gap-3 border-t border-line py-3">
      <span className={cn('text-body text-fg', item.canceledAt && 'line-through opacity-60')}>{item.body}</span>
      <span className="flex shrink-0 flex-col items-end gap-1 text-caption text-fg-muted">
        <span>{status}</span>
        {pending ? (
          <Button size="sm" variant="ghost" onClick={() => onCancel(item)}>
            Cancelar envio
          </Button>
        ) : null}
      </span>
    </li>
  );
}

export default function AnnouncementsPage() {
  const { user } = useSession();
  const timezone = useEventTimezone();
  const [roles, setRoles] = useState<Role[]>([]);
  const [body, setBody] = useState('');
  const [mode, setMode] = useState<'now' | 'later'>('now');
  const [when, setWhen] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [confirm, setConfirm] = useState(false);
  const [canceling, setCanceling] = useState<Announcement | null>(null);

  const audience = useAudienceCount(roles);
  const list = useAnnouncements();
  const create = useCreateAnnouncement();
  const cancel = useCancelAnnouncement();

  const toggle = (role: Role) =>
    setRoles((current) => (current.includes(role) ? current.filter((r) => r !== role) : [...current, role]));
  const count = audience.data?.count;

  const request = () => {
    const scheduledFor = mode === 'later' ? zonedInputToIso(when, timezone) : null;
    if (mode === 'later' && !scheduledFor) return { error: 'Escolha o dia e o horário do envio' } as const;
    const parsed = createAnnouncementRequestSchema.safeParse({
      body,
      audienceRoles: roles,
      ...(scheduledFor ? { scheduledFor } : {}),
    });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Confira a mensagem' } as const;
    return { value: parsed.data } as const;
  };

  const review = () => {
    const result = request();
    if ('error' in result) {
      setError(result.error);
      return;
    }
    setError(undefined);
    setConfirm(true);
  };

  const send = async () => {
    const result = request();
    if ('error' in result) return;
    try {
      const sent = await create.mutateAsync(result.value);
      notify.success(sent.sentAt ? 'Comunicado enviado' : 'Comunicado agendado');
      setBody('');
      setWhen('');
      setMode('now');
    } catch (e) {
      notify.error('Não foi possível enviar', isApiError(e) ? e.message : undefined);
    }
  };

  const label = count === undefined ? 'Enviar comunicado' : `${mode === 'later' ? 'Agendar' : 'Enviar'} para ${String(count)} ${count === 1 ? 'pessoa' : 'pessoas'}`;

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6 pb-6">
      <PageHeader title="Comunicado" description="Chega como notificação no celular de todos." />

      <section aria-labelledby="para-quem" className="flex flex-col gap-3">
        <h2 id="para-quem" className="text-label font-bold uppercase tracking-wider text-brand-text">
          Para quem
        </h2>
        <div className="flex flex-wrap gap-2">
          <Chip selected={roles.length === 0} onClick={() => setRoles([])}>
            {`Toda a equipe${roles.length === 0 && count !== undefined ? ` · ${String(count)}` : ''}`}
          </Chip>
          {AUDIENCE_ROLES.map((role) => (
            <Chip key={role} selected={roles.includes(role)} onClick={() => toggle(role)}>
              {ROLE_AUDIENCE_LABELS[role]}
            </Chip>
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <Field label="Mensagem" error={error} hint={`${String(body.length)}/${String(MAX)}`}>
          <Textarea
            value={body}
            rows={4}
            maxLength={MAX}
            placeholder="Escreva o recado para a equipe"
            onChange={(e) => setBody(e.target.value)}
          />
        </Field>
        <SegmentedControl
          aria-label="Quando enviar"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'now', label: 'Enviar agora' },
            { value: 'later', label: 'Agendar' },
          ]}
        />
        {mode === 'later' ? (
          <Field label="Enviar em" hint="Até 30 dias, no horário do evento.">
            <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
          </Field>
        ) : null}
      </section>

      <section aria-label="Como chega no celular" className="flex flex-col gap-2">
        <p className="text-caption text-fg-muted">Como chega no celular</p>
        <div className="flex items-start gap-3 rounded-[20px] bg-surface-muted p-3.5">
          <OwlTile size="bar" bordered={false} className="!size-[52px] !rounded-[16px]" />
          <div className="min-w-0 flex-1">
            <div className="flex justify-between gap-2 text-label">
              <strong className="text-fg">Mirante · {user?.displayName ?? 'Admin'}</strong>
              <span className="text-fg-muted">agora</span>
            </div>
            <p className="whitespace-pre-wrap break-words text-body text-fg">
              {body.trim() || 'Sua mensagem aparece aqui.'}
            </p>
          </div>
        </div>
      </section>

      <section aria-labelledby="enviados" className="flex flex-col">
        <h2 id="enviados" className="mb-1 text-caption text-fg-muted">
          Enviados hoje
        </h2>
        {list.isPending ? (
          <Skeleton className="h-14 w-full" />
        ) : list.isError ? (
          <ErrorState onRetry={() => void list.refetch()} />
        ) : list.data.items.length === 0 ? (
          <EmptyState title="Nada enviado hoje" description="Os comunicados enviados e agendados aparecem aqui." />
        ) : (
          <ul>
            {list.data.items.map((item) => (
              <SentRow key={item.id} item={item} onCancel={setCanceling} />
            ))}
          </ul>
        )}
      </section>

      <div className="sticky bottom-3">
        <Button
          variant="primary"
          size="lg"
          fullWidth
          loading={create.isPending}
          disabled={body.trim().length < 3}
          onClick={review}
        >
          {label}
        </Button>
      </div>

      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={mode === 'later' ? 'Agendar comunicado?' : 'Enviar comunicado?'}
        description={`A mensagem vai para ${count === undefined ? 'a equipe' : `${String(count)} ${count === 1 ? 'pessoa' : 'pessoas'}`} e não dá para desfazer depois do envio.`}
        confirmLabel={mode === 'later' ? 'Agendar' : 'Enviar'}
        loading={create.isPending}
        onConfirm={send}
      />
      <ConfirmDialog
        open={canceling !== null}
        onOpenChange={(open) => !open && setCanceling(null)}
        title="Cancelar o envio agendado?"
        description="O comunicado não será enviado."
        confirmLabel="Cancelar envio"
        cancelLabel="Voltar"
        tone="danger"
        onConfirm={async () => {
          if (!canceling) return;
          try {
            await cancel.mutateAsync(canceling.id);
            notify.success('Envio cancelado');
          } catch (e) {
            notify.error('Não foi possível cancelar', isApiError(e) ? e.message : undefined);
          }
          setCanceling(null);
        }}
      />
    </div>
  );
}
