import type { NoticeItem, NoticeKind } from '@credenciador/shared';
import { useNavigate } from 'react-router';
import {
  Button,
  Checkbox,
  EmptyState,
  ErrorState,
  Skeleton,
  PageHeader,
  notify,
} from '@/design-system';
import { usePushSubscription } from '@/features/pwa/use-push-subscription';
import { useProfile, useUpdatePreferences } from '@/features/profile/queries';
import { isApiError } from '@/lib/api';
import { formatRelative } from '@/lib/format';
import { useMarkRead, useNoticesList } from '../api';
import { noticeTime } from '../notice-time';

const DOT: Record<NoticeKind, string> = {
  SALE: 'var(--ok)',
  MILESTONE: 'var(--color-gold)',
  ANNOUNCEMENT: 'var(--acc)',
  FORM_FILLED: 'var(--color-info)',
  APPROVAL_REQUESTED: 'var(--color-warning)',
  APPROVAL_DECIDED: 'var(--color-warning)',
  ORDER_CANCELED: 'var(--color-danger)',
  SYSTEM: 'var(--color-fg-subtle)',
};

function target(notice: NoticeItem): string | null {
  const { orderId, approvalId } = notice.metadata;
  // Venda do time vai para toda a equipe: o pedido pode não ser de quem lê, então só marca como lido.
  if (notice.kind === 'SALE') return null;
  if (orderId) return `/pedidos/${orderId}`;
  if (approvalId) return '/aprovacoes';
  return null;
}

function NoticeRow({ notice, onOpen }: { notice: NoticeItem; onOpen: (notice: NoticeItem) => void }) {
  const meta = [noticeTime(notice.sentAt), notice.author?.displayName].filter(Boolean).join(' · ');
  return (
    <li className="border-b border-line last:border-b-0">
      <button
        type="button"
        onClick={() => onOpen(notice)}
        className="flex min-h-14 w-full items-start gap-3 py-3.5 text-left"
      >
        <span
          aria-hidden="true"
          className="mt-2 size-2.5 shrink-0 rounded-full"
          style={{ background: notice.read ? 'transparent' : (DOT[notice.kind]), border: notice.read ? '1.5px solid var(--color-line-strong)' : undefined }}
        />
        <span className="min-w-0 flex-1">
          <span className={notice.read ? 'block text-body text-fg-muted' : 'block text-body-lg font-semibold text-fg'}>
            {notice.title && notice.kind !== 'ANNOUNCEMENT' ? <strong>{notice.title} </strong> : null}
            {notice.body}
          </span>
          <span className="mt-0.5 block text-caption text-fg-subtle">
            {meta}
            {notice.read ? '' : ' · nova'}
          </span>
        </span>
      </button>
    </li>
  );
}

function Preferences() {
  const profile = useProfile();
  const update = useUpdatePreferences();
  const push = usePushSubscription();
  if (!profile.data) return null;
  const change = (body: { notifyEachSale: boolean } | { notifyMilestone: boolean }) =>
    update.mutate(body, {
      onError: (error) => notify.error('Não foi possível salvar', isApiError(error) ? error.message : undefined),
    });
  return (
    <section aria-label="Preferências de aviso" className="mt-8 flex flex-col border-t border-line">
      <div className="border-b border-line py-3">
        <Checkbox
          label="Avisar a cada venda do time"
          checked={profile.data.preferences.notifyEachSale}
          disabled={update.isPending}
          onCheckedChange={(checked) => change({ notifyEachSale: checked })}
        />
      </div>
      <div className="py-3">
        <Checkbox
          label="Avisar quando bater um marco"
          checked={profile.data.preferences.notifyMilestone}
          disabled={update.isPending}
          onCheckedChange={(checked) => change({ notifyMilestone: checked })}
        />
      </div>
      {push.status === 'off' ? (
        <Button variant="secondary" loading={push.busy} onClick={() => void push.enable()}>
          Ligar avisos no celular
        </Button>
      ) : null}
      <p className="text-caption text-fg-subtle">Vale só para a notificação no celular. O histórico fica sempre aqui.</p>
    </section>
  );
}

export default function NoticesPage() {
  const navigate = useNavigate();
  const list = useNoticesList();
  const markRead = useMarkRead();
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  const unread = list.data?.pages[0]?.unreadCount ?? 0;
  const latest = items[0];

  const open = (notice: NoticeItem) => {
    if (!notice.read) markRead.mutate({ ids: [notice.id] });
    const to = target(notice);
    if (to) void navigate(to);
  };

  let body;
  if (list.isPending) {
    body = (
      <div className="flex flex-col gap-3" aria-busy="true" aria-label="Carregando avisos">
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>
    );
  } else if (list.isError) {
    body = <ErrorState onRetry={() => void list.refetch()} />;
  } else if (items.length === 0) {
    body = (
      <EmptyState
        title="Nenhum aviso por enquanto"
        description="Vendas do time, marcos da meta e comunicados aparecem aqui."
      />
    );
  } else {
    body = (
      <>
        {latest && !latest.read ? (
          <button
            type="button"
            onClick={() => open(latest)}
            className="mb-4 flex w-full items-center gap-3 rounded-[20px] bg-surface-muted p-4 text-left"
            aria-label={`Aviso novo: ${latest.body}`}
          >
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-surface-raised text-label font-bold text-fg">
              {(latest.author?.displayName ?? 'M').slice(0, 2).toUpperCase()}
            </span>
            <span className="min-w-0">
              <span className="block text-body-lg text-fg">{latest.body}</span>
              <span className="block text-caption text-fg-muted">
                {formatRelative(latest.sentAt)} · {latest.title ?? 'Mirante'}
              </span>
            </span>
          </button>
        ) : null}
        <ul aria-label="Lista de avisos">
          {items.map((notice) => (
            <NoticeRow key={notice.id} notice={notice} onOpen={open} />
          ))}
        </ul>
        {list.hasNextPage ? (
          <div className="mt-3 flex justify-center">
            <Button variant="secondary" loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
              Ver avisos anteriores
            </Button>
          </div>
        ) : null}
      </>
    );
  }

  return (
    <div>
      <PageHeader
        back
        title="Avisos"
        actions={
          unread > 0 ? (
            <Button
              variant="ghost"
              size="sm"
              loading={markRead.isPending}
              onClick={() => markRead.mutate({ all: true })}
            >
              Marcar tudo como lido ({unread})
            </Button>
          ) : null
        }
      />
      {body}
      <Preferences />
    </div>
  );
}
