import { formatNumber, formatPercent } from '@/lib/format';
import { Link, useSearchParams } from 'react-router';
import {
  Button,
  ErrorState,
  RankingRow,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/design-system';
import { ProductLogoMark } from '@/features/catalog/components/ProductMark';
import { useSession } from '@/features/auth/session';
import { SalesList } from '@/features/my-sales/components/SalesList';
import { ApprovalsInline } from '@/features/approvals/components/ApprovalsInline';
import { usePendingApprovalsCount } from '@/features/approvals/queries';
import { PaymentsPanel } from '@/features/finance/components/PaymentsPanel';
import { Indicator, Section, StatRows } from '../components/blocks';
import { brl, brlShort } from '../helpers';
import { ExportMenu, PeriodTabs } from '../components/period';
import { usePeriod } from '../use-period';
import { useSalesReport } from '../queries';

const ABAS = ['resumo', 'pagamentos'] as const;
type Aba = (typeof ABAS)[number];

export default function SalesReportPage() {
  const { period, setPeriod, days, ready } = usePeriod();
  const { roles } = useSession();
  const isAdmin = roles.includes('ADMIN');
  const [searchParams, setSearchParams] = useSearchParams();
  const abaUrl = searchParams.get('aba');
  const aba: Aba = isAdmin && ABAS.includes(abaUrl as Aba) ? (abaUrl as Aba) : 'resumo';
  const query = useSalesReport(period, ready);
  const data = query.data;
  // Aprovações moraram numa aba própria; agora ficam aqui, onde já se olha o resultado das vendas.
  const pendentes = usePendingApprovalsCount();

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-h1 font-bold text-fg">Vendas</h1>
          <p className="text-body text-fg-muted">{data?.scopeLabel ?? 'Todas as vendas do evento'}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <PeriodTabs period={period} onChange={setPeriod} days={days} />
          {isAdmin ? (
            <Button asChild variant="primary" size="sm">
              <Link to="/pedidos/manual">Lançar venda manual</Link>
            </Button>
          ) : null}
          {isAdmin ? <ExportMenu period={period} datasets={['sales-by-seller', 'orders', 'invoices']} /> : null}
        </div>
      </header>

      {isAdmin ? (
        <Tabs
          value={aba}
          onValueChange={(valor) =>
            setSearchParams(
              (prev) => {
                const next = new URLSearchParams(prev);
                if (valor === 'resumo') next.delete('aba');
                else next.set('aba', valor);
                return next;
              },
              { replace: true },
            )
          }
        >
          <TabsList aria-label="O que mostrar">
            <TabsTrigger value="resumo">Resumo</TabsTrigger>
            <TabsTrigger value="pagamentos">Pagamentos</TabsTrigger>
          </TabsList>
          <TabsContent value="pagamentos">
            <PaymentsPanel period={period} />
          </TabsContent>
        </Tabs>
      ) : null}

      {aba === 'pagamentos' ? null : query.isError && !data ? (
        <ErrorState onRetry={() => void query.refetch()} />
      ) : !data ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-busy="true">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-32 rounded-2xl" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Indicator gold label="Vendas pagas" value={brlShort(data.totals.paidCents)} hint={brl(data.totals.paidCents)} />
            <Indicator label="Total vendido" value={brlShort(data.totals.soldCents)} hint={`${formatNumber(data.totals.orders)} pedidos · ${formatNumber(data.totals.items)} itens`} />
            <Indicator label="Ticket médio" value={brlShort(data.totals.averageTicketCents)} hint="por pedido fechado" />
            <Indicator
              label="Com tag x sem credenciamento"
              value={brlShort(data.bySellerVsDirect.sellerPaidCents)}
              hint={`${brlShort(data.bySellerVsDirect.directPaidCents)} sem credenciamento`}
            />
          </div>

          <Section
            title="Aprovações"
            aside={
              pendentes.data
                ? `${pendentes.data} ${pendentes.data === 1 ? 'pedido aguardando' : 'pedidos aguardando'}`
                : undefined
            }
          >
            <div className="glass rounded-xl p-4">
              <ApprovalsInline />
            </div>
          </Section>

          <div className="grid gap-8 lg:grid-cols-2">
            <Section title="Por produto">
              {data.byProduct.length === 0 ? (
                <p className="text-body text-fg-muted">Sem vendas no período.</p>
              ) : (
                <ul className="flex flex-col">
                  {data.byProduct.map((row) => (
                    <li key={row.product.id} className="flex items-center gap-3 border-t border-line py-2.5 last:border-b">
                      <ProductLogoMark name={row.product.name} logoKey={row.product.logoKey} logoUrl={row.product.logoUrl} logoLightUrl={row.product.logoLightUrl} height={22} />
                      <span className="min-w-0 flex-1 truncate text-body text-fg">
                        {row.product.name}
                        <span className="ml-2 text-label text-fg-muted">{row.items} {row.items === 1 ? 'item' : 'itens'}</span>
                      </span>
                      <span className="flex flex-col items-end">
                        <span className="text-body font-semibold tabular-nums">{brl(row.paidCents)}</span>
                        <span className="text-caption text-fg-muted">vendido {brl(row.soldCents)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
            <Section title="Funil de pedidos">
              <StatRows
                rows={[
                  { label: 'Em montagem', value: formatNumber(data.funnel.open) },
                  { label: 'Fechados (aguardando)', value: formatNumber(data.funnel.closed) },
                  { label: 'Formulário preenchido', value: formatNumber(data.funnel.formFilled) },
                  { label: 'Pagos', value: formatNumber(data.funnel.paid) },
                  { label: 'Contrato assinado', value: formatNumber(data.funnel.contractSigned) },
                  { label: 'Cancelados', value: formatNumber(data.funnel.canceled) },
                ]}
              />
            </Section>
          </div>

          <div className="grid gap-8 lg:grid-cols-2">
            <Section title="Conversão por tipo de ingresso" aside="Ativos no período x compradores">
              <StatRows
                empty="Sem participantes ativos no período."
                rows={data.conversionByCategory.map((row) => ({
                  label: row.category ?? 'Sem categoria',
                  detail: `${row.buyers} de ${row.active}`,
                  value: formatPercent(row.rate),
                }))}
              />
            </Section>
            <Section title="Ranking">
              {data.ranking.length === 0 ? (
                <p className="text-body text-fg-muted">Ainda não há vendas pagas com tag no período.</p>
              ) : (
                <div>
                  {data.ranking.map((entry) => (
                    <RankingRow
                      key={entry.userId}
                      position={entry.position}
                      name={entry.displayName}
                      detail={`${entry.itemCount} ${entry.itemCount === 1 ? 'item' : 'itens'}`}
                      value={brl(entry.paidCents)}
                      highlight={entry.isMe}
                    />
                  ))}
                </div>
              )}
            </Section>
          </div>
        </>
      )}

      {aba === 'pagamentos' ? null : (
        <div className="max-w-3xl">
          <SalesList period={period} showDocuments />
        </div>
      )}
    </div>
  );
}
