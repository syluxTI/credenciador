import type { ValidatedTicket } from '@credenciador/shared';
import { VALIDATION_METHOD_LABELS } from '@credenciador/shared';
import { CircleHelp, CircleX, WifiOff } from 'lucide-react';
import { m } from 'motion/react';
import { useEffect, useRef, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Button, cn } from '@/design-system';
import { useCountdown } from '../use-countdown';
import { formatDateTime } from '@/lib/format';
import { DOOR_PATHS } from '../use-door-paths';
import { describeResult, lookOf, type Look, type ValidationResult as Result } from '../result-text';
import type { FlowPhase } from '../use-validation-flow';
import { CheckinDoneScreen } from './CheckinDoneScreen';

const TONE_CLASS: Record<Look['tone'], string> = {
  valid: 'bg-(--result-valid-bg) text-result-valid-fg',
  used: 'bg-(--result-used-bg) text-result-used-fg',
  invalid: 'bg-(--result-invalid-bg) text-result-invalid-fg',
  neutral: 'bg-canvas text-fg',
};

function TicketSummary({ ticket, className }: { ticket: ValidatedTicket; className?: string }) {
  return (
    <div className={cn('grid gap-1', className)}>
      <p className="display text-display text-balance break-words" data-testid="result-name">
        {ticket.holderName}
      </p>
      <p className="font-mono text-title tabular-nums" data-testid="result-document">
        {ticket.documentMasked}
      </p>
      {ticket.category ? <p className="text-title">{ticket.category}</p> : null}
    </div>
  );
}

interface ShellProps {
  tone: Look['tone'];
  announce: string;
  children: ReactNode;
  actions: ReactNode;
  footer?: ReactNode;
}

function Shell({ tone, announce, children, actions, footer }: ShellProps) {
  return (
    <m.div
      role="alert"
      aria-live="assertive"
      aria-label={announce}
      data-testid="result-screen"
      data-tone={tone}
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.18 }}
      className={cn(
        'fixed inset-0 z-(--z-scanner) flex flex-col overflow-y-auto px-6 pt-[max(2rem,var(--safe-top))] pb-[max(1.5rem,var(--safe-bottom))]',
        TONE_CLASS[tone],
      )}
    >
      <p className="sr-only">{announce}</p>
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 text-center">{children}</div>
      <div className="mx-auto grid w-full max-w-md gap-3 pt-6">{actions}</div>
      {footer}
    </m.div>
  );
}

export interface ValidationResultScreenProps {
  phase: Extract<FlowPhase, { kind: 'result' | 'unverified' | 'error' }>;
  timeZone: string;
  /** Texto do botão que fecha o resultado (padrão: "Próximo ingresso"). */
  nextLabel?: string;
  onNext: () => void;
  onSearch?: (() => void) | undefined;
  onRetry: () => void;
}

/** Resultado em TELA CHEIA com os campos de cor do design system (docs/04 §6). */
export function ValidationResultScreen({
  phase,
  timeZone,
  nextLabel = 'Próximo',
  onNext,
  onSearch,
  onRetry,
}: ValidationResultScreenProps) {
  const nextRef = useRef<HTMLButtonElement>(null);
  // 429: o servidor pediu espera; o botão só libera depois dela (docs/04 §8.6)
  const waitSeconds = phase.kind === 'unverified' ? (phase.retryAfterSeconds ?? 0) : 0;
  const waitLeft = useCountdown(waitSeconds, phase.kind === 'unverified' ? phase.requestId : '');
  useEffect(() => {
    nextRef.current?.focus();
  }, [phase]);

  if (phase.kind === 'unverified') {
    return (
      <Shell
        tone="neutral"
        announce={`NÃO VERIFICADO. ${phase.message}`}
        actions={
          <>
            <Button ref={nextRef} variant="primary" size="xl" fullWidth onClick={onRetry} disabled={waitLeft > 0}>
              {waitLeft > 0 ? `Tentar de novo em ${waitLeft} s` : 'Tentar de novo'}
            </Button>
            {onSearch ? (
              <Button variant="secondary" size="lg" fullWidth onClick={onSearch}>
                Buscar cliente
              </Button>
            ) : null}
            <Button variant="ghost" size="lg" fullWidth onClick={onNext}>
              Cancelar
            </Button>
          </>
        }
      >
        <span aria-hidden="true" className="mx-auto grid size-24 place-items-center rounded-full bg-warning-soft text-warning-text [&_svg]:size-14">
          {phase.offline ? <WifiOff /> : <CircleHelp />}
        </span>
        <h1 className="display text-display">NÃO VERIFICADO</h1>
        <p className="text-body-lg text-fg-muted text-balance" data-testid="result-message">
          {phase.message}
        </p>
      </Shell>
    );
  }

  if (phase.kind === 'error') {
    return (
      <Shell
        tone="neutral"
        announce={`Não foi possível validar. ${phase.message}`}
        actions={
          <Button ref={nextRef} variant="primary" size="xl" fullWidth onClick={onNext}>
            {nextLabel}
          </Button>
        }
      >
        <span aria-hidden="true" className="mx-auto grid size-24 place-items-center rounded-full bg-danger-soft text-danger-text [&_svg]:size-14">
          <CircleX />
        </span>
        <h1 className="text-h1">Não foi possível validar</h1>
        <p className="text-body-lg text-fg-muted text-balance" data-testid="result-message">
          {phase.message}
        </p>
      </Shell>
    );
  }

  const { result } = phase;
  if (result.outcome === 'VALID') {
    return (
      <CheckinDoneScreen result={result} timeZone={timeZone} nextLabel={nextLabel} onNext={onNext} />
    );
  }
  return <OtherResult result={result} timeZone={timeZone} nextLabel={nextLabel} nextRef={nextRef} onNext={onNext} onSearch={onSearch} />;
}

type Other = Exclude<Result, { outcome: 'VALID' }>;

function OtherResult({
  result,
  timeZone,
  nextLabel,
  nextRef,
  onNext,
  onSearch,
}: {
  result: Other;
  timeZone: string;
  nextLabel: string;
  nextRef: React.RefObject<HTMLButtonElement | null>;
  onNext: () => void;
  onSearch?: (() => void) | undefined;
}) {
  const look = lookOf(result);
  const neutral = look.tone === 'neutral';
  // Resultado que identifica um ingresso: leva à tela do ingresso (QR, etiqueta e impressão).
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const ticketId = result.outcome === 'ALREADY_USED' || (result.outcome === 'INVALID' && result.ticket) ? result.ticket?.id : null;
  // Já na tela deste ingresso (check-in pela própria página): o botão não levaria a lugar nenhum.
  const ticketButton = ticketId && pathname !== DOOR_PATHS.ticket(ticketId) ? (
    <Button variant="secondary" size="lg" fullWidth onClick={() => void navigate(DOOR_PATHS.ticket(ticketId))}>
      Ver ingresso e imprimir
    </Button>
  ) : null;
  const nextButton = (
    <Button ref={nextRef} variant={neutral ? 'secondary' : 'primary'} size="xl" fullWidth onClick={onNext}>
      {nextLabel}
    </Button>
  );
  const iconBubble = (
    <span
      aria-hidden="true"
      className={cn(
        'mx-auto grid size-24 place-items-center rounded-full [&_svg]:size-14',
        neutral ? 'bg-surface-muted text-fg-muted' : 'bg-white/20',
      )}
    >
      {look.icon}
    </span>
  );

  return (
    <Shell
      tone={look.tone}
      announce={describeResult(result, timeZone)}
      actions={
        neutral && onSearch ? (
          <>
            <Button ref={nextRef} variant="primary" size="xl" fullWidth onClick={onSearch}>
              Buscar cliente
            </Button>
            <Button variant="secondary" size="lg" fullWidth onClick={onNext}>
              {nextLabel}
            </Button>
          </>
        ) : (
          <>
            {nextButton}
            {ticketButton}
          </>
        )
      }
    >
      {iconBubble}
      <h1 className="text-h1 tracking-wide">{look.title}</h1>
      <ResultBody result={result} timeZone={timeZone} />
    </Shell>
  );
}

function ResultBody({ result, timeZone }: { result: Exclude<Result, { outcome: 'VALID' }>; timeZone: string }) {
  if (result.outcome === 'ALREADY_USED') {
    return (
      <div className="grid gap-4">
        <TicketSummary ticket={result.ticket} />
        <div className="grid gap-1 rounded-xl bg-black/10 p-4">
          <p className="text-body-lg font-semibold">Check-in de hoje</p>
          <p className="text-body-lg" data-testid="result-first">
            {formatDateTime(result.firstValidatedAt, timeZone)} ·{' '}
            {result.validatedByYou ? 'por você' : `por ${result.firstValidatedByName}`}
          </p>
          <p className="text-label">{VALIDATION_METHOD_LABELS[result.firstValidationMethod]}</p>
          {result.validatedByYou && result.secondsSinceFirstValidation < 120 ? (
            <p className="text-label">Feito por você há {result.secondsSinceFirstValidation} s</p>
          ) : null}
        </div>
        <p className="text-body-lg font-medium">Cada pessoa faz um check-in por dia.</p>
      </div>
    );
  }
  const neutral = result.reason === 'UNRECOGNIZED';
  return (
    <div className="grid gap-4">
      {result.ticket ? <TicketSummary ticket={result.ticket} /> : null}
      <p className={cn('text-body-lg text-balance', neutral && 'text-fg-muted')} data-testid="result-message">
        {result.message}
      </p>
    </div>
  );
}
