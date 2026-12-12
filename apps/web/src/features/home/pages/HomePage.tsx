import { formatBRL, formatBRLCompact } from '@credenciador/shared';
import { Link } from 'react-router';
import {
  Avatar,
  ErrorState,
  EnergyBar,
  HeroValue,
  IconBell,
  IconCalendar,
  IconForward,
  IconMenu,
  IconQr,
  IconSearch,
  Skeleton,
  cn,
} from '@/design-system';
import { inGroup } from '@/features/auth/roles';
import { useSession } from '@/features/auth/session';
import { formatRelative } from '@/lib/format';
import { PersonPhoto } from '@/features/goal/components/PersonPhoto';
import { nextMilestoneText, productsLabel, toEnergyMilestones, windowLabel } from '@/features/goal/format';
import { useGoal, useRanking } from '@/features/goal/queries';
import { usePendingApprovals, useUnreadNotices } from '../queries';
import { SettingsButton } from '@/features/admin-settings/SettingsMenu';

/** Primeira pessoa da faixa "acabou de vender". */
function LastSaleStrip({ goal }: { goal: NonNullable<ReturnType<typeof useGoal>['data']> }) {
  const sale = goal.lastSale;
  if (!sale) {
    return (
      <p className="rounded-2xl bg-surface px-4 py-3 text-body text-fg-muted">
        Ainda não houve venda paga. A primeira aparece aqui.
      </p>
    );
  }
  const who = sale.sellerDisplayName;
  return (
    <div
      role="status"
      data-testid="last-sale"
      className="flex items-center gap-3 rounded-2xl px-4 py-3"
      style={{ backgroundColor: 'var(--oks)' }}
    >
      {who ? <PersonPhoto name={who} photoUrl={sale.sellerPhotoUrl} size="sm" /> : null}
      <p className="min-w-0 flex-1 text-body text-fg">
        {who ? (
          <>
            <b>{who}</b> acabou de vender {sale.productLabel.includes('+') ? '' : 'um '}
            {sale.productLabel}
          </>
        ) : (
          <>Nova venda de {sale.productLabel} no caixa</>
        )}
      </p>
      <span className="shrink-0 text-caption text-fg-muted">{formatRelative(sale.paidAt)}</span>
    </div>
  );
}

interface ShortcutProps {
  to: string;
  label: string;
  icon: React.ReactNode;
  badge?: number | undefined;
}

function Shortcut({ to, label, icon, badge }: ShortcutProps) {
  return (
    <Link
      to={to}
      className="flex min-h-14 items-center gap-4 border-b border-line px-1 py-3 text-fg active:opacity-70"
    >
      <span className="text-fg [&_svg]:size-6">{icon}</span>
      <span className="flex-1 text-h3">{label}</span>
      {badge ? (
        <span className="grid min-w-6 place-items-center rounded-full bg-brand px-2 text-caption font-bold text-on-brand">
          {badge}
        </span>
      ) : null}
      <IconForward size={18} aria-hidden="true" className="text-fg-muted" />
    </Link>
  );
}

export default function HomePage() {
  const { user, roles } = useSession();
  const goal = useGoal();
  const ranking = useRanking('ALL', 'VALUE', 1);
  const unread = useUnreadNotices();
  const canApprove = inGroup(roles, 'APPROVERS');
  const approvals = usePendingApprovals(canApprove);

  const canSearch = inGroup(roles, 'CLIENT_DESK');
  const canCheckin = inGroup(roles, 'CHECKIN');
  const scanTo = canSearch ? '/clientes?qr=1' : '/credenciamento';
  const unreadCount = unread.data?.unreadCount ?? 0;
  const next = goal.data ? nextMilestoneText(goal.data) : null;
  const me = ranking.data?.me ?? null;

  return (
    <div className="flex flex-col gap-5 pb-4">
      <header className="flex items-center gap-4 pt-2">
        <Link to="/perfil" aria-label="Meu perfil" className="shrink-0 rounded-full">
          {user?.photoUrl ? (
            <PersonPhoto name={user.displayName} photoUrl={user.photoUrl} size="lg" />
          ) : (
            <Avatar name={user?.displayName ?? 'Equipe'} size="lg" />
          )}
        </Link>
        <h1 className="min-w-0 flex-1 truncate text-h1 text-fg">Olá, {user?.firstName ?? 'equipe'}!</h1>
        <SettingsButton />
        <Link
          to="/avisos"
          aria-label={unreadCount > 0 ? `Avisos, ${unreadCount} não lidos` : 'Avisos'}
          className="relative grid size-12 shrink-0 place-items-center rounded-2xl border border-line bg-surface text-fg"
        >
          <IconBell size={22} />
          {unreadCount > 0 ? (
            <span
              data-testid="unread-dot"
              className="absolute right-2.5 top-2.5 size-2.5 rounded-full"
              style={{ backgroundColor: '#ef8219' }}
            />
          ) : null}
        </Link>
      </header>

      {goal.isPending ? (
        <div className="flex flex-col gap-4" aria-busy="true" aria-label="Carregando a meta">
          <Skeleton className="h-14 w-full rounded-2xl" />
          <Skeleton className="h-40 w-full rounded-2xl" />
        </div>
      ) : goal.isError ? (
        <ErrorState title="Não foi possível carregar a meta" onRetry={() => void goal.refetch()} />
      ) : (
        <>
          <LastSaleStrip goal={goal.data} />
          <section aria-label="Meta global" className="flex flex-col gap-4">
            <div className="flex items-baseline justify-between">
              <span className="text-overline uppercase" style={{ color: 'var(--act)' }}>
                Meta global
              </span>
              <span className="text-caption text-fg-muted">{windowLabel(goal.data.windowStart, goal.data.windowEnd)}</span>
            </div>
            <HeroValue
              value={formatBRLCompact(goal.data.paidCents)}
              suffix={goal.data.targetCents ? `pagos de ${formatBRLCompact(goal.data.targetCents)}` : 'pagos'}
            />
            {goal.data.milestones.length > 0 ? (
              <EnergyBar paid={goal.data.paidCents} milestones={toEnergyMilestones(goal.data)} />
            ) : null}
            <p className="text-body text-fg" data-testid="goal-remaining">
              {next ? (
                <>
                  Faltam <b>{next.remaining}</b> para o {next.prize}
                  {next.units ? `, ${next.units}` : ''}.
                </>
              ) : goal.data.milestones.length > 0 ? (
                'Meta batida! Todos os marcos foram atingidos.'
              ) : (
                'Os marcos da meta ainda não foram cadastrados.'
              )}
            </p>
          </section>
        </>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Link
          to={scanTo}
          className="flex min-h-36 flex-col justify-between rounded-3xl bg-brand p-4 text-on-brand active:opacity-80"
        >
          <IconQr size={28} />
          <span className="text-h3">Ler crachá</span>
        </Link>
        {canSearch ? (
          <Link
            to="/clientes"
            className="flex min-h-36 flex-col justify-between rounded-3xl border border-line bg-surface p-4 text-fg active:opacity-80"
          >
            <IconSearch size={28} />
            <span className="text-h3">Buscar cliente</span>
          </Link>
        ) : (
          <Link
            to="/credenciamento/buscar"
            className="flex min-h-36 flex-col justify-between rounded-3xl border border-line bg-surface p-4 text-fg active:opacity-80"
          >
            <IconSearch size={28} />
            <span className="text-h3">Buscar cliente</span>
          </Link>
        )}
      </div>

      <nav aria-label="Atalhos" className="flex flex-col border-t border-line">
        <Shortcut to="/cardapio" label="Cardápio do evento" icon={<IconMenu />} />
        <Shortcut to="/cronograma" label="Cronograma do evento" icon={<IconCalendar />} />
        {canCheckin ? <Shortcut to="/credenciamento" label="Credenciamento" icon={<IconQr />} /> : null}
        {inGroup(roles, 'CASHIER_DESK') ? <Shortcut to="/caixa" label="Caixa" icon={<IconMenu />} /> : null}
        {canApprove ? (
          <Shortcut to="/aprovacoes" label="Aprovações" icon={<IconMenu />} badge={approvals.data?.pendingCount} />
        ) : null}
        {(roles.includes('LEADER') || canCheckin) ? <Shortcut to="/clientes/novo" label="Nova inscrição" icon={<IconMenu />} /> : null}
        {roles.includes('ADMIN') ? <Shortcut to="/painel" label="Painel" icon={<IconMenu />} /> : null}
        {roles.includes('ADMIN') ? <Shortcut to="/pedidos/manual" label="Lançar venda manual" icon={<IconMenu />} /> : null}
        {!roles.includes('ADMIN') && roles.includes('LEADER') ? (
          <Shortcut to="/painel/vendas" label="Vendas do time" icon={<IconMenu />} />
        ) : null}
        {roles.includes('ADMIN') ? <Shortcut to="/painel/comunicados" label="Comunicado" icon={<IconBell />} /> : null}
        {roles.includes('ADMIN') ? <Shortcut to="/painel/equipe" label="Equipe" icon={<IconMenu />} /> : null}
        <Shortcut to="/telao" label="Telão" icon={<IconMenu />} />
      </nav>

      <Link
        to="/ranking"
        data-testid="my-position"
        className={cn('flex items-center gap-4 rounded-2xl border border-line px-4 py-3 text-fg active:opacity-80')}
      >
        <span
          className="grid size-14 shrink-0 place-items-center rounded-2xl text-h2"
          style={{ backgroundColor: 'var(--acs)', color: 'var(--act)' }}
        >
          {me ? `${me.position}º` : '-'}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-h3">Sua posição no ranking</span>
          <span className="truncate text-caption text-fg-muted">
            {ranking.isPending
              ? 'Carregando...'
              : me
                ? `${productsLabel(me.itemCount)} · ${formatBRL(me.paidCents)} pagos`
                : 'Sem venda paga ainda. Veja quem lidera.'}
          </span>
        </span>
      </Link>
    </div>
  );
}
