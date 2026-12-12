import { DecisionDialog } from '@/features/approvals/components/DecisionDialog';
import { DownPaymentNote } from '@/features/approvals/components/DownPaymentNote';
import { PaymentReceipts } from '@/features/approvals/components/PaymentReceipts';
import { useDecidePaymentApproval } from '@/features/approvals/queries';
import { RefundReceiptAction } from '../components/RefundReceiptAction';
import { PendingPayments } from '@/features/cashier/components/PendingPayments';
import {
  formatBRL,
  formatPercentBps,
  formatWhatsapp,
  orderTotalCents,
  type OrderDetail,
  type OrderItemInput,
  type OrderStatus,
} from '@credenciador/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageCircle } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  Button,
  ConfirmDialog,
  ErrorState,
  IconBack,
  InlineAlert,
  Skeleton,
  Switch,
  TicketSeal,
  notify,
} from '@/design-system';
import { useProducts } from '@/features/catalog/queries';
import { CustomerDocuments } from '@/features/participants/components/CustomerDocuments';
import { isApiError } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { openExternal } from '@/lib/open-external';
import { ContractDataSection } from '../components/ContractDataSection';
import { DownPaymentSheet } from '../components/DownPaymentSheet';
import { DiscountSheet } from '../components/DiscountSheet';
import { OrderBuilder } from '../components/OrderBuilder';
import { selectionTotal } from '../order-math';
import { CancellationSheet, ChangeSellerSheet } from '../components/OrderSheets';
import { OrderTimeline } from '../components/OrderTimeline';
import { PriceLockNote } from '../components/PriceLockNote';
import { PricesSheet } from '../components/PricesSheet';
import {
  composeFormReminder,
  orderKeys,
  orderErrorMessage,
  putOrderItems,
  registerWhatsappContact,
  useCloseOrder,
  useDiscardOrder,
  useMarkContractSigned,
  useOrder,
  useRenewFormLink,
  useSetOrderPartner,
  useSetOrderSecondSeat,
  useWithdrawDiscount,
} from '../queries';

const EYEBROW: Record<OrderStatus, string> = {
  OPEN: 'PEDIDO ABERTO',
  CLOSED: 'PEDIDO FECHADO',
  FORM_FILLED: 'PEDIDO FECHADO',
  PAYMENT_REVIEW: 'PAGO, EM APROVAÇÃO',
  PAID: 'PEDIDO PAGO',
  CONTRACT_SIGNED: 'CONTRATO ASSINADO',
  CANCELED: 'PEDIDO CANCELADO',
};

function Header({ title, subtitle, backTo }: { title: string; subtitle?: string | undefined; backTo: string }) {
  // Veio de uma listagem (ex.: Vendas)? Volta para ela. Só caminho interno: "//host" ou "/\host" sairia do app.
  const from = (useLocation().state as { from?: unknown } | null)?.from;
  if (typeof from === 'string' && /^\/(?![/\\])/.test(from)) backTo = from;
  return (
    <header className="flex items-center gap-3">
      <Link to={backTo} aria-label="Voltar" className="grid size-11 shrink-0 place-items-center rounded-md border border-line bg-surface text-fg">
        <IconBack size={22} />
      </Link>
      <div className="flex min-w-0 flex-col">
        <h1 className="text-title text-fg">{title}</h1>
        {subtitle ? <span className="truncate text-caption text-fg-muted">{subtitle}</span> : null}
      </div>
    </header>
  );
}

/** /pedidos/:orderId: pedido aberto (edição no estilo Pedido) ou pedido fechado (Fechado.dc.html). */
export default function OrderPage() {
  const { orderId } = useParams<{ orderId: string }>();
  const order = useOrder(orderId);

  if (order.isPending) {
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-3" aria-busy="true" aria-label="Carregando o pedido">
        <Skeleton className="h-11 w-48" />
        <Skeleton className="h-44 w-full rounded-xl" />
        <Skeleton className="h-52 w-full rounded-xl" />
      </div>
    );
  }
  if (order.isError) {
    const notFound = isApiError(order.error) && (order.error.status === 404 || order.error.status === 403);
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-3">
        <Header title="Pedido" backTo="/clientes" />
        <ErrorState
          title={notFound ? 'Pedido não encontrado' : 'Não foi possível carregar o pedido'}
          description={notFound ? 'Ele não existe ou não é seu.' : undefined}
          {...(notFound ? {} : { onRetry: () => void order.refetch() })}
        />
      </div>
    );
  }
  return order.data.status === 'OPEN' ? <OpenOrderView order={order.data} /> : <ClosedOrderView order={order.data} />;
}

// ── Pedido aberto ───────────────────────────────────────────────────────────

function OpenOrderView({ order }: { order: OrderDetail }) {
  const navigate = useNavigate();
  const location = useLocation();
  const client = useQueryClient();
  const [params] = useSearchParams();
  const products = useProducts();
  const close = useCloseOrder();
  const discard = useDiscardOrder();
  const withdraw = useWithdrawDiscount();
  const setPartner = useSetOrderPartner(order.id);
  const setSecondSeat = useSetOrderSecondSeat(order.id);
  const [pricesOpen, setPricesOpen] = useState(false);

  const original: OrderItemInput[] = order.items.map((item) => ({ productId: item.product.id, condition: item.condition }));
  const [picked, setPicked] = useState<OrderItemInput[] | null>(null);
  const selection = picked ?? original;
  const dirty = picked !== null && JSON.stringify(picked) !== JSON.stringify(original);
  const [confirmClose, setConfirmClose] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [discountOpen, setDiscountOpen] = useState(params.get('desconto') === '1');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ message: string; blocked: boolean } | null>(null);

  const items = products.data?.items ?? [];
  const catalog = items;
  const localTotal = selectionTotal(catalog, selection);
  const pending = order.discountRequests.find((request) => request.status === 'PENDING');
  const lastDecided = order.discountRequests.find((request) => request.status !== 'PENDING' && request.status !== 'WITHDRAWN');
  // Com sócio, o total local leva o acréscimo (salvar itens zera o desconto): mesma conta da API (orderTotalCents).
  const total = dirty ? orderTotalCents(localTotal, 0, order.includesPartner, order.includesSecondSeat) : order.totalCents;

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const updated = await putOrderItems(order.id, selection);
      client.setQueryData(orderKeys.detail(order.id), updated);
      setPicked(null);
      notify.success('Pedido atualizado', order.discountBps > 0 ? 'O desconto foi zerado: peça de novo se precisar.' : undefined);
    } catch (caught) {
      setError({ message: orderErrorMessage(caught), blocked: false });
    } finally {
      setSaving(false);
    }
  };

  const closeOrder = async () => {
    setError(null);
    try {
      if (dirty) await putOrderItems(order.id, selection);
      await close.mutateAsync(order.id);
      // mantém o state (from) para o voltar seguir levando à listagem de origem
      void navigate(`/pedidos/${order.id}`, { replace: true, state: location.state });
    } catch (caught) {
      setError({ message: orderErrorMessage(caught), blocked: isApiError(caught) && caught.code === 'PRODUCT_ALREADY_CLAIMED' });
    }
  };

  const discardOrder = async () => {
    try {
      await discard.mutateAsync(order.id);
      notify.success('Pedido descartado');
      void navigate(`/clientes/${order.customer.id}`, { replace: true });
    } catch (caught) {
      notify.error(orderErrorMessage(caught, 'Não foi possível descartar'));
      throw caught;
    }
  };

  return (
    <div className="mx-auto flex min-h-full w-full max-w-xl flex-col gap-3.5">
      <Header title={`Pedido ${order.number}`} subtitle={`Pedido para ${order.customer.name}`} backTo={`/clientes/${order.customer.id}`} />

      {products.isPending ? (
        <Skeleton className="h-52 w-full rounded-xl" />
      ) : products.isError ? (
        <ErrorState title="Não foi possível carregar o cardápio" onRetry={() => void products.refetch()} />
      ) : (
        <OrderBuilder products={catalog} selection={selection} onChange={setPicked} disabled={!order.permissions.canEditItems || saving} />
      )}

      {pending ? (
        <InlineAlert tone="warning" title={`Desconto de ${formatPercentBps(pending.percentBps)} aguardando aprovação`}>
          De {formatBRL(pending.fromCents)} para {formatBRL(pending.toCents)}. Você só consegue fechar depois da decisão.
          <div className="mt-2">
            <Button
              size="sm"
              variant="secondary"
              loading={withdraw.isPending}
              onClick={() =>
                withdraw.mutate(pending.id, {
                  onSuccess: () => notify.success('Pedido de desconto retirado'),
                  onError: (caught) => notify.error(orderErrorMessage(caught)),
                })
              }
            >
              Retirar pedido de desconto
            </Button>
          </div>
        </InlineAlert>
      ) : order.discountBps > 0 ? (
        <InlineAlert tone="success" title={`Desconto de ${formatPercentBps(order.discountBps)} aprovado`}>
          {order.discountApprovedBy ? `Por ${order.discountApprovedBy.displayName}. ` : ''}Mexer nos produtos zera o desconto.
        </InlineAlert>
      ) : lastDecided?.status === 'REJECTED' ? (
        <InlineAlert tone="info" title="Desconto não aprovado">
          {lastDecided.decisionNote ?? 'O preço do cardápio continua valendo.'}
        </InlineAlert>
      ) : null}

      <PriceLockNote
        onRequest={order.permissions.canRequestDiscount && !pending && !dirty && selection.length > 0 ? () => setDiscountOpen(true) : undefined}
      />

      {error ? (
        <InlineAlert tone="danger" title={error.blocked ? 'Cliente já atribuído a outro vendedor' : 'Não foi possível concluir'}>
          {error.message}
        </InlineAlert>
      ) : null}

      <div className="mt-auto flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
        <div className="flex items-baseline justify-between">
          <span className="text-body-lg text-fg-muted">Total do pedido</span>
          <span className="text-h2 tabular-nums" style={{ fontWeight: 800 }}>
            {formatBRL(total)}
          </span>
        </div>
        {order.discountBps > 0 && !dirty ? (
          <span className="text-caption text-fg-muted">
            Tabela {formatBRL(order.subtotalCents + order.partnerSurchargeCents + order.secondSeatSurchargeCents)} com {formatPercentBps(order.discountBps)} de desconto
          </span>
        ) : null}
        {order.items.some((item) => item.negotiated) && !dirty ? (
          <span className="text-caption text-fg-muted">Valor negociado pelo admin.</span>
        ) : null}
        {order.permissions.canEditPartner ? (
          <Switch
            label="Incluir sócio (+30%)"
            checked={order.includesPartner}
            disabled={setPartner.isPending}
            onCheckedChange={(checked) =>
              setPartner.mutate(checked, {
                onSuccess: () => notify.success(checked ? 'Sócio incluído' : 'Sócio removido'),
                onError: (caught) => notify.error(orderErrorMessage(caught, 'Não foi possível alterar o sócio')),
              })
            }
          />
        ) : null}
        {order.permissions.canEditSecondSeat ? (
          <Switch
            label="Incluir segunda cadeira (+50%)"
            checked={order.includesSecondSeat}
            disabled={setSecondSeat.isPending}
            onCheckedChange={(checked) =>
              setSecondSeat.mutate(checked, {
                onSuccess: () => notify.success(checked ? 'Segunda cadeira incluída' : 'Segunda cadeira removida'),
                onError: (caught) => notify.error(orderErrorMessage(caught, 'Não foi possível alterar a segunda cadeira')),
              })
            }
          />
        ) : null}
        {order.permissions.canEditPrices && !dirty ? (
          <Button variant="secondary" fullWidth onClick={() => setPricesOpen(true)}>
            Alterar valores negociados
          </Button>
        ) : null}
        {dirty && order.permissions.canEditItems ? (
          <Button variant="secondary" size="lg" fullWidth loading={saving} onClick={() => void save()}>
            Salvar alterações
          </Button>
        ) : null}
        {order.permissions.canClose ? (
          <Button
            variant="primary"
            size="xl"
            fullWidth
            disabled={selection.length === 0 || pending !== undefined}
            loading={close.isPending}
            onClick={() => setConfirmClose(true)}
          >
            Fechar com minha tag
          </Button>
        ) : null}
        {order.permissions.canDiscard ? (
          <Button variant="ghost" fullWidth onClick={() => setConfirmDiscard(true)}>
            Descartar pedido
          </Button>
        ) : null}
      </div>

      <ConfirmDialog
        open={confirmClose}
        onOpenChange={setConfirmClose}
        title="Fechar o pedido com a sua tag?"
        description={`A tag de ${order.customer.name} fica com você neste produto. O valor é ${formatBRL(total)}.`}
        confirmLabel="Fechar pedido"
        onConfirm={closeOrder}
      />
      <ConfirmDialog
        open={confirmDiscard}
        onOpenChange={setConfirmDiscard}
        title="Descartar este pedido?"
        description="Nada foi vendido. O pedido sai da sua lista."
        confirmLabel="Descartar"
        tone="danger"
        onConfirm={discardOrder}
      />
      <DiscountSheet
        orderId={order.id}
        subtotalCents={orderTotalCents(dirty ? localTotal : order.subtotalCents, 0, order.includesPartner, order.includesSecondSeat)}
        open={discountOpen}
        onOpenChange={setDiscountOpen}
      />
      {pricesOpen ? <PricesSheet key={order.subtotalCents} order={order} open onOpenChange={setPricesOpen} /> : null}
    </div>
  );
}

// ── Pedido fechado ──────────────────────────────────────────────────────────

function ClosedOrderView({ order }: { order: OrderDetail }) {
  const [cancelOpen, setCancelOpen] = useState(false);
  const [sellerOpen, setSellerOpen] = useState(false);
  const [signing, setSigning] = useState(false);
  const signContract = useMarkContractSigned();
  const setPartner = useSetOrderPartner(order.id);
  const setSecondSeat = useSetOrderSecondSeat(order.id);
  const [pricesOpen, setPricesOpen] = useState(false);
  const [downPaymentOpen, setDownPaymentOpen] = useState(false);
  const renewLink = useRenewFormLink(order.id);
  const [removePartnerOpen, setRemovePartnerOpen] = useState(false);
  const decidePayment = useDecidePaymentApproval();
  const [paymentDecision, setPaymentDecision] = useState<{ approve: boolean } | null>(null);
  const [paymentDecisionError, setPaymentDecisionError] = useState<string | null>(null);

  const canceled = order.status === 'CANCELED';
  const awaitingPayment = order.status === 'CLOSED' || order.status === 'FORM_FILLED';
  const canResend =
    order.formUrl !== null && order.formPending && (order.status === 'CLOSED' || order.status === 'FORM_FILLED' || order.status === 'PAID');
  const linkExpired = order.formExpiresAt !== null && new Date(order.formExpiresAt).getTime() < Date.now();
  const canRenew = order.permissions.canRenewFormLink && order.formPending && linkExpired;
  const pendingCancellation = order.cancellationRequests.find((request) => request.status === 'PENDING');
  const paymentApproval = order.paymentApproval;
  const inReview = order.status === 'PAYMENT_REVIEW' && paymentApproval?.status === 'PENDING';
  const rejectedPayment =
    paymentApproval?.status === 'REJECTED' && order.status !== 'PAYMENT_REVIEW' && order.status !== 'PAID' && !canceled
      ? paymentApproval
      : null;
  const canDecidePayment = order.permissions.canDecidePayment && inReview;

  const submitPaymentDecision = (note: string) => {
    if (!paymentDecision || !paymentApproval) return;
    setPaymentDecisionError(null);
    decidePayment.mutate(
      { approvalId: paymentApproval.id, decision: { approve: paymentDecision.approve, ...(note ? { note } : {}) } },
      {
        onSuccess: () => {
          notify.success(paymentDecision.approve ? 'Pagamento aprovado' : 'Pagamento recusado', `Pedido ${order.number}`);
          setPaymentDecision(null);
        },
        onError: (caught) => setPaymentDecisionError(orderErrorMessage(caught, 'Não foi possível registrar a decisão')),
      },
    );
  };

  const changePartner = (includesPartner: boolean) =>
    setPartner.mutate(includesPartner, {
      onSuccess: () => notify.success(includesPartner ? 'Sócio incluído' : 'Sócio removido'),
      onError: (caught) => notify.error(orderErrorMessage(caught, 'Não foi possível alterar o sócio')),
    });

  const renewFormLink = () =>
    renewLink.mutate(undefined, {
      onSuccess: () => notify.success('Link renovado por 7 dias', 'Agora você pode reenviar o formulário no WhatsApp.'),
      onError: (caught) => notify.error(orderErrorMessage(caught, 'Não foi possível renovar o link')),
    });

  // A mensagem é preparada antes do toque: a abertura do WhatsApp acontece dentro do próprio toque, sem janela vazia.
  // Sempre com o número ATUAL do cliente: refaz ao abrir a tela, ao voltar para o app e a cada 15 s (o telefone pode
  // ter sido corrigido na ficha, por outra pessoa ou pelo próprio cliente no formulário).
  const reminder = useQuery({
    queryKey: ['orders', order.id, 'form-reminder'],
    queryFn: () => composeFormReminder(order.customer.id, order.id),
    enabled: canResend && !linkExpired,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchInterval: 15_000,
  });

  const resendForm = () => {
    if (reminder.isError) {
      // Falhou ao preparar a mensagem: tenta de novo (o próximo toque abre o WhatsApp).
      void reminder.refetch();
      notify.error('Não foi possível preparar a mensagem', 'Toque de novo em instantes.');
      return;
    }
    if (reminder.isFetching) {
      // Mensagem sendo refeita (telefone pode ter mudado): nunca abre com o número antigo.
      notify.success('Atualizando o número do cliente', 'Toque de novo em instantes.');
      return;
    }
    const template = reminder.data?.template;
    if (!template?.waUrl) {
      notify.error('Cliente sem WhatsApp válido', 'Corrija o telefone na ficha do cliente.');
      return;
    }
    openExternal(template.waUrl);
    void registerWhatsappContact(order.customer.id, template.id, order.id).catch(() => undefined);
  };

  return (
    <div className="mx-auto flex min-h-full w-full max-w-xl flex-col gap-4">
      <Header title={`Pedido ${order.number}`} backTo={`/clientes/${order.customer.id}`} />

      <section
        aria-label="Resumo do pedido"
        className="flex flex-col gap-3.5 rounded-2xl p-[18px]"
        style={{ backgroundColor: 'var(--acs)', border: '1.5px solid var(--act)' }}
      >
        <div className="flex items-center gap-3">
          <img src="/brand/asterisco_ouro.png" alt="" className="size-[34px]" draggable={false} />
          <div className="flex min-w-0 flex-col">
            <span className="text-overline">{EYEBROW[order.status]}</span>
            <span className="truncate text-h3">{order.seller ? `Tag de ${order.seller.displayName}` : 'Venda sem credenciamento'}</span>
          </div>
        </div>
        <Row label="Cliente">
          <span className="flex items-center justify-end gap-2">
            <span className="truncate">{order.customer.name}</span>
            <TicketSeal tier={order.customer.tier} category={order.customer.category} />
          </span>
        </Row>
        <Row label="CPF e CNPJ">
          <CustomerDocuments
            customerId={order.customer.id}
            customerName={order.customer.name}
            hint="ocultos"
            className="justify-end"
          />
        </Row>
        <Row label="Produto">{order.itemsLabel}</Row>
        {order.partnerSurchargeCents > 0 || order.secondSeatSurchargeCents > 0 ? (
          <Row label="Valor da condição">{formatBRL(order.subtotalCents)}</Row>
        ) : null}
        {order.partnerSurchargeCents > 0 ? <Row label="Sócio adicional (+30%)">{formatBRL(order.partnerSurchargeCents)}</Row> : null}
        {order.secondSeatSurchargeCents > 0 ? <Row label="Segunda cadeira (+50%)">{formatBRL(order.secondSeatSurchargeCents)}</Row> : null}
        {order.items.some((item) => item.negotiated) ? <Row label="Valor">negociado pelo admin</Row> : null}
        <div className="flex items-baseline justify-between">
          <span className="text-label text-fg-muted">Valor</span>
          <span className="text-h1 tabular-nums" style={{ fontWeight: 800 }}>
            {formatBRL(order.totalCents)}
          </span>
        </div>
        {order.discountBps > 0 ? (
          <span className="text-caption text-fg-muted">
            Tabela {formatBRL(order.subtotalCents + order.partnerSurchargeCents + order.secondSeatSurchargeCents)} com {formatPercentBps(order.discountBps)} de desconto
          </span>
        ) : null}
        {order.paidCents > 0 && !canceled ? (
          <Row label="Recebido">
            {formatBRL(order.paidCents)}
            {order.balanceCents > 0 ? ` · saldo ${formatBRL(order.balanceCents)}` : ''}
          </Row>
        ) : null}
      </section>

      {order.balancePlan && !canceled ? (
        <section aria-label="Venda com entrada" className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
          <h2 className="text-label font-semibold text-fg">Venda com entrada</h2>
          <Row label="Entrada">{formatBRL(order.balancePlan.downPaymentCents)}</Row>
          <Row label="Saldo a receber">{formatBRL(order.balanceCents)}</Row>
          <Row label="Parcelas do saldo">
            {order.balancePlan.balanceInstallments} {order.balancePlan.balanceInstallments === 1 ? 'parcela' : 'parcelas'}
          </Row>
          {order.balancePlan.balanceNote ? <span className="text-caption text-fg-muted">{order.balancePlan.balanceNote}</span> : null}
        </section>
      ) : null}

      {!canceled && (order.permissions.canEditPartner || order.includesPartner) ? (
        <section aria-label="Sócio" className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
          {order.permissions.canEditPartner ? (
            <Switch
              label="Incluir sócio (+30%)"
              checked={order.includesPartner}
              disabled={setPartner.isPending}
              onCheckedChange={(checked) => {
                if (!checked && order.partner) {
                  setRemovePartnerOpen(true);
                  return;
                }
                changePartner(checked);
              }}
            />
          ) : (
            <span className="text-label font-semibold">Contrato com sócio (+30%)</span>
          )}
          {order.partner ? (
            <dl className="flex flex-col gap-1 text-label">
              <PartnerLine label="Sócio" value={order.partner.fullName} />
              <PartnerLine label="CPF" value={order.partner.documentMasked} />
              <PartnerLine label="Cargo" value={order.partner.jobTitle} />
              <PartnerLine label="E-mail" value={order.partner.email} />
              <PartnerLine label="WhatsApp" value={formatWhatsapp(order.partner.phone)} />
            </dl>
          ) : order.includesPartner ? (
            <span className="text-caption text-fg-muted">
              {order.formFilledAt
                ? 'Faltam os dados do sócio: peça ao cliente para abrir o link do formulário de novo e completar.'
                : 'O cliente informa os dados do sócio no formulário.'}
            </span>
          ) : null}
        </section>
      ) : null}

      {!canceled && (order.permissions.canEditSecondSeat || order.includesSecondSeat) ? (
        <section aria-label="Segunda cadeira" className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
          {order.permissions.canEditSecondSeat ? (
            <Switch
              label="Incluir segunda cadeira (+50%)"
              checked={order.includesSecondSeat}
              disabled={setSecondSeat.isPending}
              onCheckedChange={(checked) =>
                setSecondSeat.mutate(checked, {
                  onSuccess: () => notify.success(checked ? 'Segunda cadeira incluída' : 'Segunda cadeira removida'),
                  onError: (caught) => notify.error(orderErrorMessage(caught, 'Não foi possível alterar a segunda cadeira')),
                })
              }
            />
          ) : (
            <span className="text-label font-semibold">Contrato com segunda cadeira (+50%)</span>
          )}
        </section>
      ) : null}

      {order.formExpiresAt && order.formPending && !canceled ? (
        <span className="px-1 text-caption text-fg-muted">{linkExpired ? 'O link do formulário venceu em' : 'Link do formulário vale até'} {' '}{formatDateTime(order.formExpiresAt)}.</span>
      ) : null}

      {order.formFilledAt ? <ContractDataSection key={order.id} orderId={order.id} /> : null}

      {canceled ? (
        <InlineAlert tone="danger" title="Pedido cancelado">
          {order.cancelReason ?? 'Este pedido não conta na meta nem no ranking.'}
        </InlineAlert>
      ) : (
        <OrderTimeline order={order} />
      )}

      {inReview ? (
        <InlineAlert tone="warning" title="Pagamento em análise">
          A venda foi para aprovação do líder e ainda não conta na meta nem no ranking.
        </InlineAlert>
      ) : null}
      {inReview && paymentApproval?.downPayment ? (
        <DownPaymentNote paidCents={paymentApproval.amountCents} info={paymentApproval.downPayment} />
      ) : null}
      {rejectedPayment ? (
        <InlineAlert tone="danger" title="Pagamento recusado">
          Pagamento recusado por {rejectedPayment.decidedBy?.displayName ?? 'o líder'}
          {rejectedPayment.decisionNote ? `: ${rejectedPayment.decisionNote}` : ''}.{' '}
          {order.permissions.canRegisterPayment && awaitingPayment
            ? 'Registre o pagamento certo com outro comprovante.'
            : 'O pedido voltou a aguardar pagamento.'}
        </InlineAlert>
      ) : null}
      {order.payments.length > 0 && !canceled ? (
        <section aria-label="Pagamentos" className="flex flex-col gap-2">
          <h2 className="text-label text-fg-muted">Pagamentos</h2>
          <PaymentReceipts payments={order.payments} orderNumber={order.number} />
        </section>
      ) : null}

      <PendingPayments />
      <RefundReceiptAction order={order} />

      {pendingCancellation ? (
        <InlineAlert tone="warning" title="Cancelamento aguardando aprovação">
          Pedido por {pendingCancellation.requestedBy.displayName}: {pendingCancellation.reason}
        </InlineAlert>
      ) : null}

      <div className="mt-auto flex flex-col gap-3">
        {canRenew ? (
          <Button variant="secondary" size="lg" fullWidth loading={renewLink.isPending} onClick={renewFormLink}>
            Renovar link por 7 dias
          </Button>
        ) : null}
        {canResend && !linkExpired ? (
          <Button variant="secondary" size="lg" fullWidth loading={reminder.isPending || (reminder.isError && reminder.isFetching)} leftIcon={<MessageCircle />} onClick={resendForm}>
            Enviar formulário no WhatsApp
          </Button>
        ) : null}
        {canDecidePayment ? (
          <div className="grid grid-cols-2 gap-2.5">
            <Button
              variant="secondary"
              size="lg"
              onClick={() => {
                setPaymentDecisionError(null);
                setPaymentDecision({ approve: false });
              }}
            >
              Recusar pagamento
            </Button>
            <Button
              variant="primary"
              size="lg"
              onClick={() => {
                setPaymentDecisionError(null);
                setPaymentDecision({ approve: true });
              }}
            >
              Aprovar pagamento
            </Button>
          </div>
        ) : null}
        {order.permissions.canRegisterPayment && awaitingPayment ? (
          <Button asChild variant="primary" size="xl" fullWidth>
            <Link to={`/pedidos/${order.id}/pagamento`}>Receber pagamento agora</Link>
          </Button>
        ) : null}
        {order.permissions.canConfirmDownPayment ? (
          <Button variant="secondary" size="lg" fullWidth onClick={() => setDownPaymentOpen(true)}>
            Confirmar como entrada
          </Button>
        ) : null}
        {order.permissions.canRegisterPayment && order.balancePlan && order.balanceCents > 0 && !awaitingPayment && !canceled ? (
          <Button asChild variant="secondary" size="lg" fullWidth>
            <Link to={`/pedidos/${order.id}/pagamento`}>Registrar parcela</Link>
          </Button>
        ) : null}
        {order.permissions.canMarkContractSigned ? (
          <Button variant="secondary" fullWidth onClick={() => setSigning(true)}>
            Marcar contrato assinado
          </Button>
        ) : null}
        {order.permissions.canEditPrices ? (
          <Button variant="secondary" fullWidth onClick={() => setPricesOpen(true)}>
            Alterar valores negociados
          </Button>
        ) : null}
        {order.permissions.canChangeSeller ? (
          <Button variant="ghost" fullWidth onClick={() => setSellerOpen(true)}>
            Trocar tag
          </Button>
        ) : null}
        {order.permissions.canRequestCancellation && !pendingCancellation ? (
          <Button variant="ghost" fullWidth onClick={() => setCancelOpen(true)}>
            {order.permissions.canCancelDirectly ? 'Cancelar pedido' : 'Pedir cancelamento'}
          </Button>
        ) : null}
      </div>

      <DecisionDialog
        key={paymentDecision ? `payment-${paymentDecision.approve}` : 'payment-closed'}
        open={paymentDecision !== null}
        approve={paymentDecision?.approve ?? true}
        summary={`Pagamento do pedido ${order.number} · ${formatBRL(paymentApproval?.amountCents ?? 0)}`}
        warning="Ao aprovar, a venda entra na meta, no ranking e no vendido do vendedor."
        loading={decidePayment.isPending}
        error={paymentDecisionError}
        onSubmit={submitPaymentDecision}
        onClose={() => setPaymentDecision(null)}
      />

      <ConfirmDialog
        open={signing}
        onOpenChange={setSigning}
        title="Marcar o contrato como assinado?"
        description="O formulário deixa de aceitar alterações do cliente."
        confirmLabel="Marcar como assinado"
        onConfirm={async () => {
          try {
            await signContract.mutateAsync(order.id);
            notify.success('Contrato marcado como assinado');
          } catch (caught) {
            notify.error(orderErrorMessage(caught));
            throw caught;
          }
        }}
      />
      <ConfirmDialog
        open={removePartnerOpen}
        onOpenChange={setRemovePartnerOpen}
        title="Remover o sócio do pedido?"
        description="Os dados do sócio enviados pelo cliente serão apagados e o valor volta ao da condição."
        confirmLabel="Remover sócio"
        tone="danger"
        onConfirm={async () => {
          try {
            await setPartner.mutateAsync(false);
            notify.success('Sócio removido');
          } catch (caught) {
            notify.error(orderErrorMessage(caught, 'Não foi possível alterar o sócio'));
            throw caught;
          }
        }}
      />
      <CancellationSheet orderId={order.id} open={cancelOpen} onOpenChange={setCancelOpen} direct={order.permissions.canCancelDirectly} />
      {sellerOpen ? <ChangeSellerSheet orderId={order.id} currentSellerId={order.seller?.id ?? null} open onOpenChange={setSellerOpen} /> : null}
      {pricesOpen ? <PricesSheet key={order.subtotalCents} order={order} open onOpenChange={setPricesOpen} /> : null}
      {downPaymentOpen ? <DownPaymentSheet order={order} open onOpenChange={setDownPaymentOpen} /> : null}
    </div>
  );
}

function PartnerLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-fg-muted">{label}</dt>
      <dd className="min-w-0 truncate text-right font-semibold">{value}</dd>
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 text-label">
      <span className="text-fg-muted">{label}</span>
      <span className="min-w-0 text-right font-semibold">{children}</span>
    </div>
  );
}
