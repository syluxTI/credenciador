import type { BadgeLabel, TicketStatus } from '@credenciador/shared';
import { Printer } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Badge, Button, cn } from '@/design-system';
import { formatDate, formatDateTime, formatTime } from '@/lib/format';
import { BadgeLabelView } from '../label/BadgeLabelView';
import { LabelPrinterStatus } from '../label/LabelPrinterStatus';
import { PrintTargetPicker } from '../label/PrintTargetPicker';
import type { TicketPrint } from '../label/use-ticket-print';

export interface TicketScreenBodyProps {
  holder: { name: string; documentMasked: string; company: string | null };
  category: string | null;
  area?: string | null;
  tier: string | null;
  status: TicketStatus;
  validatedAt: string | null;
  validatedByName: string | null;
  print: TicketPrint;
  timeZone: string;
  /** A tela que embute já mostra o nome em destaque. */
  hideName?: boolean;
  /** Mantém "Reimprimir etiqueta" no botão mesmo antes de a etiqueta sair (tela do check-in). */
  alwaysReprint?: boolean;
  /** Cadastro corrigido depois da impressão: o botão ganha destaque. */
  highlightPrint?: boolean;
  /** Mostra o estado da impressora neste computador (QL-800). */
  showPrinterStatus?: boolean;
}

export const NOTICE_CLASS: Record<string, string> = {
  muted: 'text-body text-fg-muted',
  info: 'text-body text-info-text',
  success: 'text-body text-success-text',
  warning: 'text-body font-semibold text-warning-text',
  danger: 'text-body text-danger-text',
};

/** Situação do ingresso em uma linha ("Presente hoje às 10h32 por Caio"). */
export function presenceText(
  status: TicketStatus,
  validatedAt: string | null,
  validatedByName: string | null,
  timeZone: string,
): string {
  if (status === 'REVOKED') return 'Ingresso revogado';
  if (status !== 'VALIDATED' || !validatedAt) return 'Ainda não fez check-in';
  const by = validatedByName ? ` por ${validatedByName}` : '';
  if (formatDate(validatedAt, timeZone) === formatDate(new Date(), timeZone)) {
    return `Presente hoje às ${formatTime(validatedAt, timeZone).replace(':', 'h')}${by}`;
  }
  return `Check-in em ${formatDateTime(validatedAt, timeZone)}${by}`;
}

/**
 * Tela do ingresso do participante (compartilhada pelo check-in feito e pela página do ingresso): dados do titular,
 * situação, QR de credenciamento grande, prévia da etiqueta, estado da impressão e botão de imprimir.
 */
export function TicketScreenBody({
  holder,
  category,
  area = null,
  tier,
  status,
  validatedAt,
  validatedByName,
  print,
  timeZone,
  hideName = false,
  alwaysReprint = false,
  highlightPrint = false,
  showPrinterStatus = true,
}: TicketScreenBodyProps) {
  const label: BadgeLabel | null = print.label;
  const revoked = status === 'REVOKED';
  const tone = revoked ? 'danger' : status === 'VALIDATED' ? 'success' : 'neutral';
  const buttonText = print.printed || alwaysReprint ? 'Reimprimir etiqueta' : 'Imprimir etiqueta';
  return (
    <div className="grid gap-5" data-testid="ticket-screen">
      <div className="grid gap-2">
        {hideName ? null : (
          <h2 className="text-h1 text-balance break-words" data-testid="ticket-name">
            {holder.name}
          </h2>
        )}
        <p className="font-mono text-title tabular-nums text-fg-muted" data-testid="ticket-document">
          {holder.documentMasked}
        </p>
        {holder.company ? (
          <p className="text-body" data-testid="ticket-company">
            {holder.company}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          {tier ? <Badge tone="brand">{tier}</Badge> : null}
          {category && category !== tier ? <Badge tone="neutral">{category}</Badge> : null}
          {area ? (
            <Badge tone="neutral">
              <span data-testid="ticket-area">{area}</span>
            </Badge>
          ) : null}
          <Badge tone={tone}>
            <span data-testid="ticket-presence">{presenceText(status, validatedAt, validatedByName, timeZone)}</span>
          </Badge>
        </div>
      </div>

      {revoked || !label ? (
        <p className="text-body text-fg-muted" data-testid="ticket-no-qr">
          {revoked ? 'Ingresso revogado: não há QR Code nem etiqueta válidos.' : 'Carregando o QR Code…'}
        </p>
      ) : (
        <>
          <div className="grid justify-items-center gap-2">
            <div className="rounded-2xl bg-white p-3" data-testid="ticket-qr-code">
              <QRCodeSVG value={label.qrPayload} size={224} level="M" marginSize={2} bgColor="#ffffff" fgColor="#000000" />
            </div>
            <p className="text-label text-fg-muted">QR Code de credenciamento deste ingresso.</p>
          </div>
          <div className="grid gap-2" data-testid="label-preview">
            <p className="text-label font-semibold tracking-widest text-fg-muted uppercase">Etiqueta do crachá</p>
            <div className="grid justify-items-center overflow-hidden rounded-2xl bg-(--ink-2) p-3">
              <div className="max-w-full">
                <BadgeLabelView
                  name={label.name}
                  tier={label.tier}
                  category={label.category}
                  area={label.area ?? null}
                  qrPayload={label.qrPayload}
                />
              </div>
            </div>
          </div>
        </>
      )}

      <div className="grid gap-3" data-testid="label-section">
        {print.notice ? (
          <p
            className={cn(NOTICE_CLASS[print.notice.tone])}
            role={print.notice.tone === 'danger' ? 'alert' : 'status'}
            data-testid={print.notice.testId}
          >
            {print.notice.text}
          </p>
        ) : null}
        {print.mode === 'remote' && !revoked ? <PrintTargetPicker /> : null}
        {revoked ? null : (
          <Button
            variant={highlightPrint ? 'primary' : 'secondary'}
            size="lg"
            fullWidth
            leftIcon={<Printer aria-hidden="true" />}
            disabled={print.busy || !label}
            onClick={print.print}
          >
            {buttonText}
          </Button>
        )}
        {showPrinterStatus && print.mode === 'local' ? <LabelPrinterStatus withSwitch={false} /> : null}
      </div>
    </div>
  );
}
