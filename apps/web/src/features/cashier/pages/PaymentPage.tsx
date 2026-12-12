import {
  paymentDuplicateMatchSchema,
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  type PaymentDuplicateMatch,
  type OrderDetail,
  type OrderListItem,
  type PaymentMethod,
} from '@credenciador/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import {
  BackButton,
  Button,
  EmptyState,
  ErrorState,
  Field,
  InlineAlert,
  Input,
  notify,
  Skeleton,
  Switch,
} from '@/design-system';
import { useInGroup } from '@/features/auth/roles';
import { useSession } from '@/features/auth/session';
import { isApiError } from '@/lib/api';
import { useOnline } from '@/lib/use-online';
import { newRequestId } from '@/lib/uuid';
import { DuplicateDialog } from '../components/DuplicateDialog';
import { PendingPayments } from '../components/PendingPayments';
import { ReceiptPicker } from '../components/ReceiptPicker';
import { centsToInput, formatBRL, parseBRLToCents } from '../money';
import { enqueuePayment } from '../offline/queue';
import type { QueuedPayment, QueuedPaymentFields } from '../offline/queue-store';
import { sendPayment } from '../offline/send-payment';
import { useOrderDetail } from '../queries';

const MAX_INSTALLMENTS = 36;
const MAX_BALANCE_INSTALLMENTS = 60;

type PaymentOrderView = Pick<
  OrderDetail,
  'id' | 'number' | 'status' | 'customer' | 'seller' | 'totalCents' | 'paidCents' | 'refundedCents' | 'balanceCents' | 'permissions'
>;

/** Offline: usa o item da fila do caixa já carregado (saldo = total menos pago) para ainda guardar o comprovante. */
function fromQueueCache(items: readonly OrderListItem[], canRegister: boolean): PaymentOrderView | null {
  const item = items[0];
  if (!item) return null;
  return {
    id: item.id,
    number: item.number,
    status: item.status,
    customer: item.customer,
    seller: item.seller,
    totalCents: item.totalCents,
    paidCents: item.paidCents,
    refundedCents: 0,
    balanceCents: Math.max(0, item.totalCents - item.paidCents),
    permissions: { canRegisterPayment: canRegister } as OrderDetail['permissions'],
  };
}

function duplicateMatches(error: unknown): PaymentDuplicateMatch[] {
  const raw = isApiError(error) ? (error.meta as { matches?: unknown } | undefined)?.matches : undefined;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    const parsed = paymentDuplicateMatchSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

/** Comprovante e registro de pagamento (Comprovante.dc.html). */
export default function PaymentPage() {
  const { orderId } = useParams();
  const navigate = useNavigate();
  const client = useQueryClient();
  const { user } = useSession();
  const online = useOnline();
  const atCashier = useInGroup('CASHIER_DESK');
  const order = useOrderDetail(orderId);

  const [receipt, setReceipt] = useState<File | null>(null);
  const [method, setMethod] = useState<PaymentMethod>('PIX');
  const [amountText, setAmountText] = useState<string | null>(null);
  const [installments, setInstallments] = useState('1');
  const [acquirer, setAcquirer] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [payerName, setPayerName] = useState('');
  const [payerDocument, setPayerDocument] = useState('');
  const [isDownPayment, setIsDownPayment] = useState(false);
  const [balanceInstallments, setBalanceInstallments] = useState('');
  const [balanceNote, setBalanceNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState<PaymentDuplicateMatch[] | null>(null);
  // Mesmo identificador em toda tentativa deste formulário: retry nunca duplica o pagamento.
  const requestId = useRef(newRequestId());

  const cached = client
    .getQueriesData<{ items: OrderListItem[] }>({ queryKey: ['orders', 'cashier-queue'] })
    .flatMap(([, value]) => value?.items ?? [])
    .filter((item) => item.id === orderId);
  const fallback = !order.data && (!online || (order.isError && isApiError(order.error) && order.error.isNetwork)) ? fromQueueCache(cached, atCashier) : null;

  if (!order.data && !fallback && !online) {
    return (
      <div className="flex flex-col gap-4">
        <BackButton to={atCashier ? '/caixa' : '/pedidos'} />
        <InlineAlert tone="warning" title="Sem internet e sem dados deste pedido">
          Abra o pedido pela fila do caixa enquanto houver conexão. Depois disso, o comprovante pode ser guardado no aparelho.
        </InlineAlert>
      </div>
    );
  }
  if (order.isPending && !fallback) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true" aria-label="Carregando pedido">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-36 w-full rounded-2xl" />
        <Skeleton className="h-12 w-full rounded-2xl" />
      </div>
    );
  }
  if (order.isError && !fallback) {
    const notFound = isApiError(order.error) && order.error.status === 404;
    return notFound ? (
      <EmptyState title="Pedido não encontrado" description="Ele pode ter sido removido ou não é seu." />
    ) : (
      <ErrorState title="Não foi possível carregar o pedido" onRetry={() => void order.refetch()} />
    );
  }

  const data: PaymentOrderView = (order.data ?? fallback) as PaymentOrderView;
  const balance = data.balanceCents;
  const amountCents = parseBRLToCents(amountText ?? centsToInput(balance));
  const isCard = method === 'CREDIT' || method === 'DEBIT';
  const installmentsNumber = Number(installments);
  // Parcela do saldo: pedido já pago (venda com entrada) que ainda tem saldo; só abate, sem aprovação.
  const isBalanceInstallment = data.status === 'PAID' || data.status === 'CONTRACT_SIGNED';
  const payable =
    data.permissions.canRegisterPayment &&
    balance > 0 &&
    (data.status === 'CLOSED' || data.status === 'FORM_FILLED' || isBalanceInstallment);
  const canBeDownPayment = !isBalanceInstallment && amountCents !== null && amountCents > 0 && amountCents < balance;
  const downPaymentOn = canBeDownPayment && isDownPayment;
  const balanceCountNumber = Number(balanceInstallments);
  const balanceCountError =
    downPaymentOn &&
    (balanceInstallments.trim() === '' ||
      !Number.isInteger(balanceCountNumber) ||
      balanceCountNumber < 1 ||
      balanceCountNumber > MAX_BALANCE_INSTALLMENTS)
      ? `Entre 1 e ${MAX_BALANCE_INSTALLMENTS} parcelas`
      : undefined;
  const amountError =
    amountCents === null || amountCents <= 0
      ? 'Informe um valor válido'
      : amountCents > balance
        ? `O valor passa do saldo (${formatBRL(balance)})`
        : undefined;
  const installmentsError =
    method === 'CREDIT' && (!Number.isInteger(installmentsNumber) || installmentsNumber < 1 || installmentsNumber > MAX_INSTALLMENTS)
      ? `Entre 1 e ${MAX_INSTALLMENTS} parcelas`
      : undefined;
  const canSubmit = payable && receipt !== null && !amountError && !installmentsError && !balanceCountError && !submitting;
  const backPath = atCashier ? '/caixa' : `/pedidos/${data.id}`;

  const finish = (sentToReview: boolean, downPayment: boolean) => {
    void client.invalidateQueries({
      predicate: (q) => ['orders', 'payments', 'my-sales', 'goal', 'ranking'].includes(String(q.queryKey[0])),
    });
    if (downPayment) {
      notify.success(
        sentToReview ? 'Entrada registrada. A venda foi para aprovação do líder.' : 'Entrada registrada. Venda confirmada.',
        `Pedido ${data.number}`,
      );
    } else if (isBalanceInstallment) notify.success('Parcela registrada', `Pedido ${data.number}`);
    else if (sentToReview) notify.success('Pagamento registrado', `Pedido ${data.number}: a venda foi para aprovação do líder.`);
    else notify.success('Pagamento registrado', `Pedido ${data.number}`);
    void navigate(backPath);
  };

  const submit = async (confirmDuplicate: boolean) => {
    if (!receipt || amountCents === null) return;
    const fields: QueuedPaymentFields = {
      method,
      amountCents,
      installments: method === 'CREDIT' ? installmentsNumber : 1,
      ...(isCard && acquirer.trim() ? { acquirer: acquirer.trim() } : {}),
      ...(transactionId.trim() ? { transactionId: transactionId.trim() } : {}),
      ...(payerName.trim() ? { payerName: payerName.trim() } : {}),
      ...(payerDocument.trim() ? { payerDocument: payerDocument.trim() } : {}),
      ...(confirmDuplicate ? { confirmDuplicate: true } : {}),
      ...(downPaymentOn
        ? { downPayment: { balanceInstallments: balanceCountNumber, ...(balanceNote.trim() ? { balanceNote: balanceNote.trim() } : {}) } }
        : {}),
    };
    const entry: QueuedPayment = {
      clientRequestId: requestId.current,
      userId: user?.id ?? '',
      orderId: data.id,
      orderNumber: data.number,
      customerName: data.customer.name,
      payment: fields,
      file: receipt,
      fileName: receipt.name,
      createdAt: new Date().toISOString(),
      attempts: 0,
      state: 'PENDING',
      errorCode: null,
      errorMessage: null,
    };
    setFormError(null);
    setSubmitting(true);
    const keepOffline = async () => {
      await enqueuePayment(entry);
      notify.success('Comprovante guardado no aparelho', 'Será enviado assim que a conexão voltar.');
      void navigate(backPath);
    };
    try {
      if (!online) {
        await keepOffline();
        return;
      }
      const result = await sendPayment(entry);
      setDuplicate(null);
      finish(result.order.sentToReview, result.order.downPayment);
    } catch (error) {
      if (isApiError(error) && error.isNetwork) {
        try {
          await keepOffline();
        } catch {
          setFormError('Sem conexão e não foi possível guardar o comprovante no aparelho. Tente de novo.');
        }
      } else if (isApiError(error) && error.code === 'PAYMENT_POSSIBLE_DUPLICATE') {
        setDuplicate(duplicateMatches(error));
      } else {
        setDuplicate(null);
        setFormError(isApiError(error) ? error.message : 'Não foi possível registrar o pagamento.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      className="flex min-h-[calc(100dvh-8rem)] flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (canSubmit) void submit(false);
      }}
      noValidate
    >
      <BackButton to={backPath} />
      <div className="flex flex-col gap-1.5">
        <h1 className="text-h1 tabular-nums text-fg">{formatBRL(balance)}</h1>
        <p className="text-body-lg text-fg-muted">
          {data.customer.name} · pedido {data.number} · {data.seller ? `tag ${data.seller.displayName}` : 'sem tag'}
        </p>
        {isBalanceInstallment ? (
          <p className="text-label font-semibold text-fg">Parcela do saldo</p>
        ) : null}
        {data.paidCents > 0 ? (
          <p className="text-label text-fg-muted">
            Já pago {formatBRL(data.paidCents)} de {formatBRL(data.totalCents - data.refundedCents)}
          </p>
        ) : null}
      </div>

      <PendingPayments />

      {!payable ? (
        <InlineAlert tone="warning" title="Este pedido não aceita pagamento agora">
          {data.status === 'PAYMENT_REVIEW'
            ? 'O pagamento já foi registrado e está em aprovação do líder.'
            : data.status === 'PAID' || data.status === 'CONTRACT_SIGNED'
            ? balance > 0
              ? 'Você não tem permissão para registrar pagamento neste pedido.'
              : 'O pedido já está quitado.'
            : data.status === 'CANCELED'
              ? 'O pedido foi cancelado.'
              : data.status === 'OPEN'
                ? 'O vendedor ainda não fechou o pedido.'
                : 'Você não tem permissão para registrar pagamento neste pedido.'}
        </InlineAlert>
      ) : (
        <>
          <ReceiptPicker file={receipt} onChange={setReceipt} disabled={submitting} />

          <div role="radiogroup" aria-label="Forma de pagamento" className="flex flex-wrap gap-x-5 gap-y-2 border-b border-line">
            {PAYMENT_METHODS.map((value) => {
              const active = value === method;
              return (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setMethod(value)}
                  className={
                    'border-b-2 pb-3 text-body focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ' +
                    (active ? 'border-acc font-semibold text-fg' : 'border-transparent text-fg-muted')
                  }
                >
                  {PAYMENT_METHOD_LABELS[value]}
                </button>
              );
            })}
          </div>

          <Field label="Valor" error={amountError} hint={`Saldo a receber: ${formatBRL(balance)}. Para pagar em partes, informe o valor desta parcela.`}>
            <Input
              inputMode="decimal"
              value={amountText ?? centsToInput(balance)}
              onChange={(event) => setAmountText(event.target.value)}
              placeholder="0,00"
            />
          </Field>
          {isBalanceInstallment ? (
            <p className="text-body text-fg-muted">
              Parcela do saldo: o valor só abate o saldo do pedido, sem nova aprovação.
            </p>
          ) : null}
          {canBeDownPayment ? (
            <div className="flex flex-col gap-4 rounded-2xl border border-line bg-surface px-4 py-3">
              <Switch
                label="É a entrada (o restante será pago em parcelas)"
                checked={isDownPayment}
                disabled={submitting}
                onCheckedChange={setIsDownPayment}
              />
              {downPaymentOn ? (
                <>
                  <Field label="Parcelas do saldo" required error={balanceCountError}>
                    <Input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={MAX_BALANCE_INSTALLMENTS}
                      value={balanceInstallments}
                      onChange={(event) => setBalanceInstallments(event.target.value)}
                    />
                  </Field>
                  <Field label="Como será pago o saldo" hint="Opcional. Ex.: boleto mensal a partir de 10/12.">
                    <Input value={balanceNote} maxLength={200} onChange={(event) => setBalanceNote(event.target.value)} />
                  </Field>
                  {!balanceCountError ? (
                    <p className="text-body text-fg-muted">
                      Saldo de {formatBRL(balance - (amountCents ?? 0))} em {balanceCountNumber}{' '}
                      {balanceCountNumber === 1 ? 'parcela' : 'parcelas'}
                    </p>
                  ) : null}
                </>
              ) : null}
            </div>
          ) : null}
          {method === 'CREDIT' ? (
            <Field label="Parcelas no cartão" error={installmentsError}>
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_INSTALLMENTS}
                value={installments}
                onChange={(event) => setInstallments(event.target.value)}
              />
            </Field>
          ) : null}
          {isCard ? (
            <Field label="Adquirente">
              <Input value={acquirer} maxLength={60} onChange={(event) => setAcquirer(event.target.value)} placeholder="Maquininha ou banco" />
            </Field>
          ) : null}
          <Field label="ID da transação">
            <Input
              value={transactionId}
              maxLength={120}
              onChange={(event) => setTransactionId(event.target.value)}
              placeholder="Opcional, ajuda na conferência"
            />
          </Field>
          <details className="rounded-2xl border border-line bg-surface px-4 py-3">
            <summary className="cursor-pointer text-label font-semibold text-fg">Dados do pagador (opcional)</summary>
            <div className="mt-3 flex flex-col gap-4">
              <Field label="Nome do pagador">
                <Input value={payerName} maxLength={160} onChange={(event) => setPayerName(event.target.value)} />
              </Field>
              <Field label="CPF ou CNPJ do pagador">
                <Input
                  inputMode="numeric"
                  value={payerDocument}
                  maxLength={18}
                  onChange={(event) => setPayerDocument(event.target.value)}
                />
              </Field>
            </div>
          </details>
        </>
      )}

      <div className="flex-1" />
      {formError ? (
        <InlineAlert tone="danger" title="Pagamento não registrado">
          {formError}
        </InlineAlert>
      ) : null}
      {payable ? (
        <>
          {!online ? (
            <InlineAlert tone="info">Sem internet: o comprovante será guardado e enviado quando a conexão voltar.</InlineAlert>
          ) : (
            <p className="text-label text-fg-muted">
              Sem internet, o comprovante fica guardado e é enviado quando a conexão voltar.
            </p>
          )}
          {receipt === null ? <p className="text-caption text-fg-muted">Anexe o comprovante para confirmar.</p> : null}
          <Button type="submit" variant="primary" size="xl" fullWidth loading={submitting} disabled={!canSubmit}>
            Confirmar pagamento
          </Button>
        </>
      ) : null}

      <DuplicateDialog
        open={duplicate !== null}
        matches={duplicate ?? []}
        loading={submitting}
        onCancel={() => setDuplicate(null)}
        onConfirm={() => void submit(true)}
      />
    </form>
  );
}
