import { formatBRL, formatDocument, formatDayMonth, type StaffUserDetail } from '@credenciador/shared';
import { Ban, KeyRound, MessageCircle, Pencil, RotateCcw, Send, UserCheck, UserX } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router';
import {
  Button,
  ConfirmDialog,
  InlineAlert,
  ErrorState,
  KeyValue,
  PageHeader,
  Sheet,
  Skeleton,
  StatusPill,
  notify,
} from '@/design-system';
import { formatDateTime, formatNumber, formatTime, formatWhatsapp } from '@/lib/format';
import { isApiError } from '@/lib/api';
import { UserAvatar } from '@/features/shared/UserAvatar';
import { InviteSheet } from '../components/InviteSheet';
import { StaffForm } from '../components/StaffForm';
import { accessLine, rolesText, STATUS_TEXT, STATUS_TONE } from '../labels';
import {
  useAccessMessagesOverview,
  useInvite,
  useSendAccessMessage,
  useUpdateUser,
  useUser,
  useUserAction,
  type UserAction,
} from '../queries';

const ACTION_COPY: Record<UserAction, { title: string; confirm: string; done: string; danger: boolean; text: (name: string) => string }> = {
  block: {
    title: 'Bloquear acesso?',
    confirm: 'Bloquear',
    done: 'Acesso bloqueado',
    danger: true,
    text: (n) => `${n} perde o acesso na hora e as sessões abertas são encerradas. Dá para desbloquear depois.`,
  },
  unblock: {
    title: 'Desbloquear acesso?',
    confirm: 'Desbloquear',
    done: 'Acesso liberado',
    danger: false,
    text: (n) => `${n} volta a entrar no app.`,
  },
  deactivate: {
    title: 'Desativar pessoa?',
    confirm: 'Desativar',
    done: 'Pessoa desativada',
    danger: true,
    text: (n) => `${n} deixa de entrar no app. As vendas dela continuam creditadas e no ranking. Nada é apagado.`,
  },
  reactivate: {
    title: 'Reativar pessoa?',
    confirm: 'Reativar',
    done: 'Pessoa reativada',
    danger: false,
    text: (n) => `${n} volta a ter acesso.`,
  },
};

export default function StaffPage() {
  const { userId = '' } = useParams();
  const query = useUser(userId);
  if (query.isPending) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-40 rounded-2xl" />
      </div>
    );
  }
  if (query.isError) {
    return <ErrorState {...(isApiError(query.error) && query.error.status === 404 ? { title: 'Pessoa não encontrada' } : {})} onRetry={() => void query.refetch()} />;
  }
  return <StaffDetail user={query.data} />;
}

function StaffDetail({ user }: { user: StaffUserDetail }) {
  const invite = useInvite();
  const action = useUserAction();
  const update = useUpdateUser(user.id);
  const [pending, setPending] = useState<UserAction | null>(null);
  const [editing, setEditing] = useState(false);
  const [link, setLink] = useState<Awaited<ReturnType<typeof invite.mutateAsync>> | null>(null);
  const access = useAccessMessagesOverview(true);
  const sendAccess = useSendAccessMessage(user.id);
  const [accessConfirm, setAccessConfirm] = useState(false);

  const sendInvite = () =>
    invite.mutate(user.id, {
      onSuccess: setLink,
      onError: (e) => notify.error('Não foi possível gerar o convite', isApiError(e) ? e.message : undefined),
    });

  const confirm = () => {
    if (!pending) return;
    const copy = ACTION_COPY[pending];
    action.mutate(
      { id: user.id, action: pending },
      {
        onSuccess: () => notify.success(copy.done),
        onError: (e) => notify.error('Não foi possível concluir', isApiError(e) ? e.message : undefined),
        onSettled: () => setPending(null),
      },
    );
  };

  const canInvite = user.status === 'INVITED' || user.status === 'ACTIVE';
  // Motivo visível quando o envio pelo WhatsApp não é possível (a API também recusa com 409).
  const accessBlock =
    user.status === 'BLOCKED'
      ? 'Pessoa bloqueada: desbloqueie para enviar o acesso.'
      : user.status === 'DEACTIVATED'
        ? 'Pessoa desativada: reative para enviar o acesso.'
        : !user.whatsapp
          ? 'Sem WhatsApp cadastrado: edite a pessoa para informar o número.'
          : access.isPending
            ? 'Verificando a conexão do WhatsApp…'
            : access.isError
              ? 'Não foi possível verificar a conexão do WhatsApp.'
              : !access.data?.configured
                ? 'WhatsApp não configurado. Configure em Configurações > WhatsApp.'
                : null;

  const confirmAccess = () =>
    sendAccess.mutate(undefined, {
      onSuccess: () => {
        setAccessConfirm(false);
        notify.success('Acesso na fila para envio');
      },
      onError: (e) => {
        setAccessConfirm(false);
        notify.error('Não foi possível enviar o acesso', isApiError(e) ? e.message : undefined);
      },
    });

  return (
    <div className="flex max-w-3xl flex-col gap-8">
      <PageHeader
        back="/painel/equipe"
        title={user.displayName}
        description={rolesText(user.roles)}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill tone={STATUS_TONE[user.status]}>{STATUS_TEXT[user.status]}</StatusPill>
            <Button variant="secondary" leftIcon={<Pencil />} onClick={() => setEditing(true)}>
              Editar
            </Button>
          </div>
        }
      />

      <div className="flex items-center gap-4">
        <UserAvatar name={user.displayName} photoUrl={user.photoUrl} size={72} />
        <div className="flex flex-col">
          <span className="text-title font-bold text-fg">{user.name}</span>
          <span className="text-label text-fg-muted">
            {user.teamName ?? 'Sem time'}
            {user.leader ? ` · Líder ${user.leader.displayName}` : ''}
          </span>
        </div>
      </div>

      <section className="grid gap-4 sm:grid-cols-3">
        <Stat label="Check-ins" value={formatNumber(user.stats.checkins)} />
        <Stat label="Pedidos pagos" value={formatNumber(user.stats.paidOrders)} />
        <Stat label="Vendas pagas" value={formatBRL(user.stats.paidCents)} />
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-title font-bold text-fg">Dados</h2>
        <KeyValue
          items={[
            { label: 'CPF', value: user.cpf ? formatDocument(user.cpf) : 'Não informado' },
            { label: 'WhatsApp', value: formatWhatsapp(user.whatsapp) },
            { label: 'E-mail', value: user.email ?? 'Não informado' },
            { label: 'Último acesso', value: user.lastLoginAt ? formatDateTime(user.lastLoginAt) : 'Ainda não entrou' },
            ...(user.pendingInviteExpiresAt ? [{ label: 'Convite aberto até', value: formatDateTime(user.pendingInviteExpiresAt) }] : []),
          ]}
        />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-title font-bold text-fg">Ações</h2>
        <div className="flex flex-wrap gap-3">
          <Button
            variant="secondary"
            leftIcon={<Send />}
            disabled={accessBlock !== null}
            loading={sendAccess.isPending}
            onClick={() => setAccessConfirm(true)}
          >
            Enviar acesso pelo WhatsApp
          </Button>
          {canInvite ? (
            <Button
              variant={user.status === 'INVITED' ? 'primary' : 'secondary'}
              leftIcon={user.status === 'INVITED' ? <MessageCircle /> : <KeyRound />}
              loading={invite.isPending}
              onClick={sendInvite}
            >
              {user.status === 'INVITED' ? (user.pendingInviteExpiresAt ? 'Reenviar convite' : 'Gerar convite') : 'Novo convite de acesso'}
            </Button>
          ) : null}
          {user.status === 'BLOCKED' ? (
            <Button leftIcon={<UserCheck />} disabled={user.roles.length === 0} onClick={() => setPending('unblock')}>
              Desbloquear
            </Button>
          ) : null}
          {user.status === 'ACTIVE' || user.status === 'INVITED' ? (
            <Button variant="secondary" leftIcon={<Ban />} onClick={() => setPending('block')}>
              Bloquear
            </Button>
          ) : null}
          {user.status === 'DEACTIVATED' ? (
            <Button leftIcon={<RotateCcw />} onClick={() => setPending('reactivate')}>
              Reativar
            </Button>
          ) : (
            <Button variant="secondary" leftIcon={<UserX />} onClick={() => setPending('deactivate')}>
              Desativar
            </Button>
          )}
        </div>
        {accessBlock ? <p className="text-label text-fg-muted">{accessBlock}</p> : null}
        {user.lastAccessMessage ? (
          <div className="grid gap-1 text-label text-fg-muted">
            <span>Último envio pelo WhatsApp: {accessLine(user.lastAccessMessage)}</span>
            {user.lastAccessMessage.status === 'FAILED' && user.lastAccessMessage.error ? (
              <InlineAlert tone="danger">{user.lastAccessMessage.error}</InlineAlert>
            ) : null}
          </div>
        ) : null}
        <ConfirmDialog
          open={accessConfirm}
          onOpenChange={(open) => !open && setAccessConfirm(false)}
          title="Enviar acesso pelo WhatsApp?"
          description="Gera um convite novo; o link anterior deixa de valer."
          confirmLabel="Enviar"
          loading={sendAccess.isPending}
          onConfirm={confirmAccess}
        />
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-title font-bold text-fg">Diárias (acessos por dia)</h2>
        {user.accessDays.length === 0 ? (
          <p className="text-body text-fg-muted">Nenhum acesso registrado ainda.</p>
        ) : (
          <ul className="flex flex-col">
            {user.accessDays.map((day) => (
              <li key={day.day} className="flex flex-wrap items-baseline justify-between gap-2 border-t border-line py-2.5 last:border-b">
                <span className="font-semibold text-fg">{formatDayMonth(day.day)}</span>
                <span className="text-label text-fg-muted">
                  {formatTime(day.firstSeenAt)} até {formatTime(day.lastSeenAt)}
                  {day.device ? ` · ${day.device}` : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Sheet open={editing} onOpenChange={setEditing} title="Editar pessoa">
        <StaffForm
          mode="edit"
          initial={{
            name: user.name,
            displayName: user.displayName,
            cpf: user.cpf ? formatDocument(user.cpf) : '',
            whatsapp: user.whatsapp ? formatWhatsapp(user.whatsapp) : '',
            email: user.email ?? '',
            roles: user.roles,
            teamName: user.teamName ?? '',
            leaderId: user.leader?.id ?? '',
          }}
          submitLabel="Salvar"
          pending={update.isPending}
          error={update.error}
          onCancel={() => setEditing(false)}
          onSubmit={(body) =>
            update.mutate(body, {
              onSuccess: () => {
                notify.success('Dados salvos');
                setEditing(false);
              },
            })
          }
        />
      </Sheet>

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title={pending ? ACTION_COPY[pending].title : ''}
        description={pending ? ACTION_COPY[pending].text(user.displayName) : ''}
        confirmLabel={pending ? ACTION_COPY[pending].confirm : ''}
        tone={pending && ACTION_COPY[pending].danger ? 'danger' : 'default'}
        loading={action.isPending}
        onConfirm={confirm}
      />
      <InviteSheet open={link !== null} onOpenChange={(o) => !o && setLink(null)} personName={user.displayName} invite={link} />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-2xl border border-line bg-surface p-4">
      <span className="text-label text-fg-muted">{label}</span>
      <span className="text-title font-extrabold tabular-nums text-fg">{value}</span>
    </div>
  );
}
