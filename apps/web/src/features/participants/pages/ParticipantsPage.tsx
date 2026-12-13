import { ticketTierFromCategory, type NegotiationState } from '@credenciador/shared';
import { useEffect, useMemo, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Button, EmptyState, ErrorState, IconQr, SearchField, Skeleton, Switch, cn } from '@/design-system';
import { newCustomerPath } from '@/features/customers/paths';
import { BadgeScannerSheet } from '../components/BadgeScannerSheet';
import { ParticipantCard } from '../components/ParticipantCard';
import { useParticipantCategories, useParticipantList } from '../queries';

const DEBOUNCE_MS = 200;

function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

const CHIP_BASE = 'min-h-9 rounded-full px-3.5 text-caption font-bold active:opacity-80';

/** Estilo do chip por faixa (protótipo Busca): VIP ouro, Gold laranja suave, Silver superfície forte. */
function chipStyle(tier: 'VIP' | 'GOLD' | 'SILVER' | null, active: boolean): React.CSSProperties {
  if (tier === 'VIP') return { backgroundColor: 'var(--fg)', color: 'var(--canvas)', opacity: active ? 1 : 0.55 };
  if (tier === 'GOLD') return { backgroundColor: 'var(--was)', color: 'var(--tx)', opacity: active ? 1 : 0.7 };
  return { backgroundColor: 'var(--sf2)', color: 'var(--tx)', opacity: active ? 1 : 0.8 };
}

/** Clientes ativos do dia (tela Busca): busca em tempo real, leitura do crachá e filtros. */
export default function ParticipantsPage() {
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const q = useDebounced(text.trim(), DEBOUNCE_MS);
  const [categoryId, setCategoryId] = useState<string | undefined>();
  const [negotiation, setNegotiation] = useState<NegotiationState | undefined>();
  const [includeAll, setIncludeAll] = useState(false);
  // "Ler crachá" do Início chega com ?qr=1: abre o leitor ao montar.
  const [searchParams, setSearchParams] = useSearchParams();
  const [scanning, setScanning] = useState(() => searchParams.get('qr') === '1');
  const setScanningAndUrl = (open: boolean) => {
    setScanning(open);
    if (!open && searchParams.has('qr')) {
      const next = new URLSearchParams(searchParams);
      next.delete('qr');
      setSearchParams(next, { replace: true });
    }
  };

  const categories = useParticipantCategories();
  const params = useMemo(
    () => ({
      scope: includeAll ? ('ALL' as const) : ('ACTIVE_TODAY' as const),
      ...(q ? { q } : {}),
      ...(categoryId ? { categoryId } : {}),
      ...(negotiation ? { negotiation } : {}),
    }),
    [includeAll, q, categoryId, negotiation],
  );
  const list = useParticipantList(params);

  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  const activeCount = list.data?.pages[0]?.activeTodayCount;
  const filtered = categoryId !== undefined || negotiation !== undefined || q !== '';
  const sortedCategories = [...(categories.data?.items ?? [])].sort((a, b) => {
    const order = (tier: string | null) => (tier === 'VIP' ? 0 : tier === 'GOLD' ? 1 : tier === 'SILVER' ? 2 : 3);
    return order(a.tier ?? ticketTierFromCategory(a.name)) - order(b.tier ?? ticketTierFromCategory(b.name));
  });

  return (
    <div className="flex flex-col gap-3.5 pb-4">
      <header className="flex items-baseline justify-between gap-3 pt-2">
        <h1 className="text-h2 text-fg">Clientes ativos</h1>
        {activeCount !== undefined ? (
          <span
            data-testid="active-count"
            className="whitespace-nowrap rounded-full px-2.5 py-1 text-caption font-semibold text-fg"
            style={{ backgroundColor: 'var(--oks)' }}
          >
            {activeCount.toLocaleString('pt-BR')} no evento
          </span>
        ) : null}
      </header>

      <div className="flex gap-2.5">
        <SearchField
          className="min-w-0 flex-1"
          value={text}
          onChange={setText}
          placeholder="Nome, empresa ou CPF"
          label="Buscar cliente"
          loading={list.isFetching && !list.isPending}
        />
        <button
          type="button"
          aria-label="Ler QR do crachá"
          onClick={() => setScanning(true)}
          className="grid size-[52px] shrink-0 place-items-center rounded-full text-(--canvas) active:opacity-80"
          style={{ backgroundColor: 'var(--fg)' }}
        >
          <IconQr size={24} />
        </button>
      </div>

      <Button asChild variant="secondary" size="md" leftIcon={<UserPlus aria-hidden="true" />}>
        <Link to={newCustomerPath({ back: '/clientes', next: '/clientes/:customerId' })} data-testid="new-customer">
          Novo cliente
        </Link>
      </Button>

      <div role="group" aria-label="Filtros" className="flex flex-wrap gap-2">
        <button
          type="button"
          aria-pressed={categoryId === undefined && negotiation === undefined}
          onClick={() => {
            setCategoryId(undefined);
            setNegotiation(undefined);
          }}
          className={cn(CHIP_BASE, 'bg-fg text-canvas')}
          style={categoryId === undefined && negotiation === undefined ? undefined : { opacity: 0.7 }}
        >
          Todos
        </button>
        {sortedCategories.map((category) => {
          const tier = category.tier ?? ticketTierFromCategory(category.name);
          const active = categoryId === category.id;
          return (
            <button
              key={category.id}
              type="button"
              aria-pressed={active}
              onClick={() => setCategoryId(active ? undefined : category.id)}
              className={CHIP_BASE}
              style={chipStyle(tier, active)}
            >
              {category.name} {category.activeTodayCount}
            </button>
          );
        })}
        <button
          type="button"
          aria-pressed={negotiation === 'FREE'}
          onClick={() => setNegotiation(negotiation === 'FREE' ? undefined : 'FREE')}
          className={CHIP_BASE}
          style={{ backgroundColor: 'var(--oks)', color: 'var(--tx)', opacity: negotiation === 'FREE' ? 1 : 0.7 }}
        >
          Livres
        </button>
      </div>

      <Switch checked={includeAll} onCheckedChange={setIncludeAll} label="Incluir quem ainda não entrou" />

      {list.isPending ? (
        <div className="flex flex-col gap-2.5" aria-busy="true" aria-label="Carregando clientes">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-[110px] w-full rounded-[18px]" />
          ))}
        </div>
      ) : list.isError ? (
        <ErrorState title="Não foi possível carregar os clientes" onRetry={() => void list.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          title={filtered ? 'Nenhum cliente encontrado' : 'Ninguém entrou ainda hoje'}
          description={
            filtered
              ? includeAll
                ? 'Confira o nome, a empresa ou o CPF digitado.'
                : 'Tente incluir quem ainda não entrou ou mude o filtro.'
              : 'Os clientes aparecem aqui assim que fazem o check-in.'
          }
        />
      ) : (
        <ul className="flex flex-col gap-2.5" aria-label="Clientes">
          {items.map((item) => (
            <li key={item.ticketId}>
              <ParticipantCard item={item} showActiveTime={includeAll} />
            </li>
          ))}
          {list.hasNextPage ? (
            <li>
              <button
                type="button"
                onClick={() => void list.fetchNextPage()}
                disabled={list.isFetchingNextPage}
                className="h-12 w-full rounded-2xl border border-line bg-surface text-label font-bold text-fg active:opacity-80 disabled:opacity-60"
              >
                {list.isFetchingNextPage ? 'Carregando...' : 'Ver mais'}
              </button>
            </li>
          ) : null}
        </ul>
      )}

      <BadgeScannerSheet
        open={scanning}
        onOpenChange={setScanningAndUrl}
        onFound={(customerId) => void navigate(`/clientes/${customerId}`)}
      />
    </div>
  );
}
