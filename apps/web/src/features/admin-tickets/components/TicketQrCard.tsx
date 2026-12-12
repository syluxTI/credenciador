import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect } from 'react';
import { Button, Card, CardContent, CardHeader, CardTitle, ErrorState, InlineAlert, Skeleton } from '@/design-system';
import { NOTICE_CLASS } from '@/features/door/components/TicketScreenBody';
import { fetchBadgeLabel } from '@/features/door/label/api';
import { BadgeLabelView } from '@/features/door/label/BadgeLabelView';
import { PrintTargetPicker } from '@/features/door/label/PrintTargetPicker';
import { useTicketPrint } from '@/features/door/label/use-ticket-print';
import { useEventTimeZone } from '@/features/door/use-door-paths';
import { isApiError } from '@/lib/api';
import { formatDateTime } from '@/lib/format';

/** Chave da consulta do QR do ingresso (invalidada ao reemitir). */
export const ticketQrQueryKey = (ticketId: string) => ['badge-labels', 'ticket', ticketId] as const;

export interface TicketQrCardProps {
  ticketId: string;
  /** Acabou de reemitir: destaca o QR novo e a impressão (o anterior deixou de valer). */
  reissued?: boolean;
}

/**
 * QR Code de credenciamento do ingresso (o mesmo que a porta lê e que vai na etiqueta do crachá) e impressão da
 * etiqueta (90 x 29 mm, fita DK-11201, Brother QL). O QR carrega só a credencial do ingresso, nunca dado pessoal.
 */
export function TicketQrCard({ ticketId, reissued = false }: TicketQrCardProps) {
  const query = useQuery({
    queryKey: ticketQrQueryKey(ticketId),
    queryFn: ({ signal }) => fetchBadgeLabel(ticketId, signal),
    retry: false,
  });
  // Mesma impressão do credenciamento: no computador host imprime aqui; nos demais aparelhos (celular do admin)
  // manda para o computador de impressão escolhido em "Imprimir em", nunca para a impressão do próprio aparelho.
  const timeZone = useEventTimeZone();
  const print = useTicketPrint(ticketId, { auto: false, timeZone, initialLabel: query.data ?? null });
  const succeeded = print.notice?.tone === 'success';
  const { refetch } = query;
  useEffect(() => {
    if (succeeded) void refetch();
  }, [succeeded, refetch]);

  return (
    <Card data-testid="ticket-qr">
      <CardHeader>
        <CardTitle>QR Code de credenciamento</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        {reissued ? (
          <InlineAlert tone="warning" title="Novo QR Code gerado">
            O QR Code anterior, inclusive impresso ou salvo no celular, não vale mais. Imprima a nova etiqueta.
          </InlineAlert>
        ) : null}
        {query.isPending ? <Skeleton className="h-56 w-56" /> : null}
        {query.isError ? (
          isApiError(query.error) && query.error.status === 409 ? (
            <p className="text-body text-fg-muted">Ingresso revogado: não há QR Code válido.</p>
          ) : (
            <ErrorState onRetry={() => void query.refetch()} />
          )
        ) : null}
        {query.data ? (
          // Celular: QR em cima e etiqueta embaixo (lado a lado, a etiqueta de 62 mm vazava do cartão e alargava a página).
          <div className="grid gap-6 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start">
            <div className="w-fit rounded-xl bg-white p-3" data-testid="ticket-qr-code">
              <QRCodeSVG value={query.data.qrPayload} size={208} level="M" marginSize={2} bgColor="#ffffff" fgColor="#000000" />
            </div>
            <div className="grid min-w-0 gap-3">
              <p className="text-body text-fg-muted">
                Este é o QR Code que a porta lê no check-in. A etiqueta do crachá leva o mesmo QR.
              </p>
              <div className="w-fit max-w-full overflow-x-auto rounded-lg border border-line">
                <BadgeLabelView
                  name={query.data.name}
                  tier={query.data.tier}
                  category={query.data.category}
                  qrPayload={query.data.qrPayload}
                />
              </div>
              <p className="text-label text-fg-muted" data-testid="ticket-qr-prints">
                {query.data.printCount === 0
                  ? 'Etiqueta ainda não impressa.'
                  : `Etiqueta impressa ${query.data.printCount} ${query.data.printCount === 1 ? 'vez' : 'vezes'}${
                      query.data.lastPrintedAt ? `, a última em ${formatDateTime(query.data.lastPrintedAt)}` : ''
                    }.`}
              </p>
              {print.notice ? (
                <p
                  className={NOTICE_CLASS[print.notice.tone]}
                  role={print.notice.tone === 'danger' ? 'alert' : 'status'}
                  data-testid={print.notice.testId}
                >
                  {print.notice.text}
                </p>
              ) : null}
              {print.mode === 'remote' ? <PrintTargetPicker /> : null}
              <div>
                <Button
                  variant={reissued ? 'primary' : 'secondary'}
                  leftIcon={<Printer />}
                  loading={print.busy}
                  disabled={print.busy}
                  onClick={print.print}
                >
                  Imprimir etiqueta
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
