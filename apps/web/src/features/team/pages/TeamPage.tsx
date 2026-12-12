import { ROLE_LABELS, ROLES, type StaffUser, type UserStatus } from '@credenciador/shared';
import { MessageCircle, UserPlus, Users } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Pagination,
  SearchField,
  Select,
  Skeleton,
  StatusPill,
  notify,
} from '@/design-system';
import { isApiError } from '@/lib/api';
import { useSession } from '@/features/auth/session';
import { useDebouncedValue } from '@/features/admin-customers/use-debounced-value';
import { UserAvatar } from '@/features/shared/UserAvatar';
import { AccessMessagesSheet } from '../components/AccessMessagesSheet';
import { InviteSheet } from '../components/InviteSheet';
import { ACCESS_STATUS_TONE, accessLine, staffLine, STATUS_TEXT, STATUS_TONE } from '../labels';
import { useInvite, useUsers } from '../queries';

const ALL = 'all';
const PAGE_SIZE = 25;

export default function TeamPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [role, setRole] = useState(ALL);
  const [status, setStatus] = useState(ALL);
  const [page, setPage] = useState(1);
  const term = useDebouncedValue(search.trim());
  const query = useUsers({
    page,
    pageSize: PAGE_SIZE,
    search: term || undefined,
    role: role === ALL ? undefined : (role as (typeof ROLES)[number]),
    status: status === ALL ? undefined : (status as UserStatus),
  });
  const invite = useInvite();
  const { roles } = useSession();
  const [accessOpen, setAccessOpen] = useState(false);
  const [invitee, setInvitee] = useState<{ user: StaffUser; link: NonNullable<typeof invite.data> } | null>(null);

  const resend = (user: StaffUser) =>
    invite.mutate(user.id, {
      onSuccess: (link) => setInvitee({ user, link }),
      onError: (error) => notify.error('Não foi possível gerar o convite', isApiError(error) ? error.message : undefined),
    });

  const counts = query.data?.counts;
  const filtered = Boolean(term) || role !== ALL || status !== ALL;
  const subtitle = counts
    ? [
        `${counts.active} ${counts.active === 1 ? 'ativo' : 'ativos'}`,
        counts.invited > 0 ? `${counts.invited} ${counts.invited === 1 ? 'convidado' : 'convidados'}` : null,
        counts.blocked > 0 ? `${counts.blocked} ${counts.blocked === 1 ? 'bloqueado' : 'bloqueados'}` : null,
        counts.deactivated > 0 ? `${counts.deactivated} ${counts.deactivated === 1 ? 'desativado' : 'desativados'}` : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : 'Carregando...';

  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-h1 font-bold text-fg">Equipe</h1>
          <p className="text-body text-fg-muted">{subtitle}</p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {roles.includes('ADMIN') ? (
            <Button variant="secondary" leftIcon={<MessageCircle />} onClick={() => setAccessOpen(true)}>
              Enviar acessos pelo WhatsApp
            </Button>
          ) : null}
          <Button variant="primary" leftIcon={<UserPlus />} onClick={() => void navigate('/painel/equipe/nova')}>
            Cadastrar
          </Button>
        </div>
      </header>

      <div className="flex flex-col gap-3 sm:flex-row">
        <SearchField value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Buscar pessoa" label="Buscar pessoa" className="flex-1" />
        <Select
          value={role}
          onValueChange={(v) => { setRole(v); setPage(1); }}
          aria-label="Filtrar por perfil"
          options={[{ value: ALL, label: 'Todos os perfis' }, ...ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))]}
        />
        <Select
          value={status}
          onValueChange={(v) => { setStatus(v); setPage(1); }}
          aria-label="Filtrar por situação"
          options={[
            { value: ALL, label: 'Todas as situações' },
            ...(Object.keys(STATUS_TEXT) as UserStatus[]).map((s) => ({ value: s, label: STATUS_TEXT[s] })),
          ]}
        />
      </div>

      {query.isError && !query.data ? (
        <ErrorState onRetry={() => void query.refetch()} />
      ) : query.isPending ? (
        <div className="flex flex-col gap-3" aria-busy="true">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-16 rounded-xl" />
          ))}
        </div>
      ) : query.data.items.length === 0 ? (
        <EmptyState
          icon={<Users />}
          title={filtered ? 'Ninguém encontrado' : 'A equipe está vazia'}
          description={filtered ? 'Tente outro nome, CPF ou WhatsApp, ou limpe os filtros.' : 'Cadastre a primeira pessoa para gerar o convite dela.'}
          action={filtered ? undefined : <Button variant="primary" onClick={() => void navigate('/painel/equipe/nova')}>Cadastrar</Button>}
        />
      ) : (
        <>
          <ul className="flex flex-col">
            {query.data.items.map((user) => (
              <li key={user.id} className="flex items-center gap-3.5 border-t border-line py-3.5 last:border-b">
                <button
                  type="button"
                  onClick={() => void navigate(`/painel/equipe/${user.id}`)}
                  className="flex min-w-0 flex-1 items-center gap-3.5 text-left"
                  aria-label={`Abrir ${user.displayName}`}
                >
                  <UserAvatar name={user.displayName} photoUrl={user.photoUrl} size={40} />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate font-semibold text-fg">{user.displayName}</span>
                    <span className="truncate text-label text-fg-muted">{staffLine(user)}</span>
                    {user.lastAccessMessage ? (
                      <span className="pt-0.5">
                        <Badge tone={ACCESS_STATUS_TONE[user.lastAccessMessage.status]}>{accessLine(user.lastAccessMessage)}</Badge>
                      </span>
                    ) : null}
                  </span>
                </button>
                {user.status === 'INVITED' ? (
                  <Button variant="ghost" size="sm" className="underline" loading={invite.isPending && invite.variables === user.id} onClick={() => resend(user)}>
                    Reenviar convite
                  </Button>
                ) : (
                  <StatusPill tone={STATUS_TONE[user.status]}>{STATUS_TEXT[user.status]}</StatusPill>
                )}
              </li>
            ))}
          </ul>
          <Pagination page={query.data.page} totalPages={query.data.totalPages} total={query.data.total} onPageChange={setPage} />
        </>
      )}

      <AccessMessagesSheet open={accessOpen} onOpenChange={setAccessOpen} />
      <InviteSheet
        open={invitee !== null}
        onOpenChange={(open) => !open && setInvitee(null)}
        personName={invitee?.user.displayName ?? ''}
        invite={invitee?.link ?? null}
      />
    </div>
  );
}
