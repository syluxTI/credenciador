import { hasAnyRole, type ValidateTicketResponse } from '@credenciador/shared';
import { Check } from 'lucide-react';
import { m } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/design-system';
import { useSession } from '@/features/auth/session';
import { formatTime } from '@/lib/format';
import { useTicketPrint } from '../label/use-ticket-print';
import { CorrectionSheet } from './CorrectionSheet';
import { TicketScreenBody } from './TicketScreenBody';

type Valid = Extract<ValidateTicketResponse, { outcome: 'VALID' }>;

export interface CheckinDoneScreenProps {
  result: Valid;
  timeZone: string;
  /** Texto do botão principal (padrão do protótipo: "Próximo"). */
  nextLabel?: string;
  onNext: () => void;
}

/** "14h03" (o protótipo usa "h" no lugar de ":"). */
function atTime(iso: string, timeZone: string): string {
  return formatTime(iso, timeZone).replace(':', 'h');
}

/** Check-in feito (tela CheckinOk): "Próximo" volta à câmera; "Corrigir dados" abre a correção do cadastro. */
export function CheckinDoneScreen({ result, timeZone, nextLabel = 'Próximo', onNext }: CheckinDoneScreenProps) {
  const nextRef = useRef<HTMLButtonElement>(null);
  const [correcting, setCorrecting] = useState(false);
  // Depois de corrigir, a tela mostra o cadastro já atualizado.
  const [shown, setShown] = useState({ name: result.ticket.holderName, company: result.ticket.company });
  // Nome corrigido depois de a etiqueta sair: a etiqueta impressa está errada e precisa de reimpressão.
  const [nameChanged, setNameChanged] = useState(false);
  useEffect(() => {
    nextRef.current?.focus();
  }, []);
  // Etiqueta: sai sozinha no primeiro check-in (neste computador ou, no celular, no computador do portão escolhido);
  // leitura repetida (replayed) nunca imprime sozinha.
  const { roles } = useSession();
  const reviewFirst = hasAnyRole(roles, ['LEADER', 'ADMIN']);
  const labelFlow = useTicketPrint(result.ticket.id, { auto: !result.replayed && !reviewFirst, fetchLabel: true, timeZone });

  const firstName = shown.name.split(/\s+/)[0] ?? shown.name;
  const detail = [result.ticket.category, shown.company].filter(Boolean).join(' · ');

  return (
    <m.div
      role="alert"
      aria-live="assertive"
      aria-label={`Check-in feito. ${shown.name}.`}
      data-testid="result-screen"
      data-tone="valid"
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.18 }}
      className="fixed inset-0 z-(--z-scanner) flex flex-col gap-7 overflow-y-auto bg-canvas px-7 pt-[max(3rem,var(--safe-top))] pb-[max(2rem,var(--safe-bottom))] text-fg"
    >
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6">
        <span
          aria-hidden="true"
          className="grid size-16 place-items-center rounded-full bg-success text-(--canvas) [&_svg]:size-9"
        >
          <Check strokeWidth={1.5} />
        </span>
        <div className="grid gap-2">
          <p className="text-body-lg text-fg-muted" data-testid="result-time">
            Check-in feito às {atTime(result.validatedAt, timeZone)}
            {result.replayed ? ' (leitura já registrada)' : ''}
          </p>
          <h1 className="display text-display text-balance break-words" data-testid="result-name">
            {shown.name}
          </h1>
          {detail ? (
            <p className="text-body-lg" data-testid="result-detail">
              {detail}
            </p>
          ) : null}
        </div>
        <p className="text-body text-fg-muted">
          {firstName} agora aparece como ativo para toda a equipe de vendas.
        </p>
        {reviewFirst && !labelFlow.printed && !nameChanged ? (
          <p className="text-body font-semibold text-fg" role="status" data-testid="label-review-first">
            Confira o nome. Se precisar, toque em "Corrigir dados" e depois em "Imprimir etiqueta".
          </p>
        ) : null}
        {nameChanged ? (
          <p className="text-body font-semibold text-warning-text" role="status" data-testid="label-name-changed">
            Nome corrigido. Toque em "Reimprimir etiqueta" para o crachá sair com o nome certo.
          </p>
        ) : null}
        <TicketScreenBody
          holder={{ name: shown.name, documentMasked: result.ticket.documentMasked, company: shown.company }}
          category={result.ticket.category}
          tier={result.ticket.tier}
          status="VALIDATED"
          validatedAt={result.validatedAt}
          validatedByName={result.validatedByName}
          print={{ ...labelFlow, print: () => { setNameChanged(false); labelFlow.print(); } }}
          timeZone={timeZone}
          hideName
          alwaysReprint={!reviewFirst}
          highlightPrint={nameChanged}
        />
        <p className="text-label text-fg-muted">Cole a etiqueta no crachá. O QR abre a ficha do cliente no app dos vendedores.</p>
      </div>
      <div className="mx-auto grid w-full max-w-md gap-3">
        <Button ref={nextRef} variant="primary" size="xl" fullWidth onClick={onNext}>
          {nextLabel}
        </Button>
        <Button variant="ghost" size="lg" fullWidth className="underline" onClick={() => setCorrecting(true)}>
          Corrigir dados
        </Button>
      </div>
      <CorrectionSheet
        open={correcting}
        onOpenChange={setCorrecting}
        ticketId={result.ticket.id}
        name={shown.name}
        company={shown.company}
        canEditTicket
        onCorrected={(next) => {
          // A prévia da etiqueta passa a mostrar o cadastro corrigido (antes ficava com o nome antigo).
          if (next.name !== shown.name) setNameChanged(true);
          void labelFlow.refresh();
          setShown(next);
        }}
      />
    </m.div>
  );
}
