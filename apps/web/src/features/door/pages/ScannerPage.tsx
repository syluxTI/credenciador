import { Keyboard, List, MapPin, Printer, Search, TimerReset, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Button, Field, InlineAlert, Input, Sheet, Spinner } from '@/design-system';
import { useSessionExpiry } from '@/features/auth/session';
import { formatNumber, formatTime } from '@/lib/format';
import { useOnline } from '@/lib/use-online';
import { useWakeLock } from '@/lib/use-wake-lock';
import { useCheckinSummary } from '../api';
import { CodeEntrySheet } from '../components/CodeEntrySheet';
import { LabelPrinterStatus } from '../label/LabelPrinterStatus';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { QrScanner } from '../components/qr-scanner/QrScanner';
import type { QrReaderFactory } from '../components/qr-scanner/detector';
import { ReauthSheet } from '../components/ReauthSheet';
import { ValidationResultScreen } from '../components/ValidationResultScreen';
import { lastEntryOf } from '../result-text';
import { installAudioUnlock, vibrate } from '../sound';
import { DOOR_PATHS, loadEntryPoint, saveEntryPoint, useEventTimeZone } from '../use-door-paths';
import { useValidationFlow } from '../use-validation-flow';

/**
 * O mesmo QR só vale como nova leitura depois de ficar fora da câmera por este tempo (continuidade, não
 * janela fixa): quem segue segurando o celular na frente da lente nunca gera "JÁ FEZ CHECK-IN" falso.
 */
const SAME_QR_ABSENCE_MS = 1000;

interface LastEntry {
  name: string;
  category: string | null;
  at: Date;
  label: string;
}

export interface ScannerPageProps {
  /** Fábrica do leitor de QR (injetada nos testes; produção usa o padrão). */
  createReader?: QrReaderFactory;
}

/** Credenciamento (tela Scanner): lê o QR do crachá, o servidor decide e o resultado aparece em tela cheia. */
export default function ScannerPage({ createReader }: ScannerPageProps = {}) {
  const navigate = useNavigate();
  const timeZone = useEventTimeZone();
  const online = useOnline();
  const summary = useCheckinSummary();
  const { phase, submit, retry, resumeAfterReauth, reset } = useValidationFlow();
  const expiry = useSessionExpiry();
  const [reauthOpen, setReauthOpen] = useState(false);
  const [codeOpen, setCodeOpen] = useState(false);
  const [pointOpen, setPointOpen] = useState(false);
  const [entryPoint, setEntryPoint] = useState(() => loadEntryPoint());
  const [last, setLast] = useState<LastEntry | null>(null);
  /** Último QR enviado e a última vez que a câmera ainda o viu (continuidade). */
  const lastRead = useRef<{ text: string; lastSeenAt: number } | null>(null);
  useWakeLock();

  // O áudio destrava em qualquer gesto e volta depois do segundo plano.
  useEffect(() => installAudioUnlock(), []);

  const handleSeen = useCallback((text: string) => {
    const previous = lastRead.current;
    if (previous && previous.text === text) previous.lastSeenAt = Date.now();
  }, []);

  const handleRead = useCallback(
    (text: string) => {
      if (phase.kind !== 'idle') return; // nada de leitura enquanto há requisição ou resultado
      const now = Date.now();
      const previous = lastRead.current;
      if (previous && previous.text === text) {
        const stillThere = now - previous.lastSeenAt < SAME_QR_ABSENCE_MS;
        previous.lastSeenAt = now;
        if (stillThere) return;
      }
      lastRead.current = { text, lastSeenAt: now };
      vibrate('read');
      void submit({ method: 'QR', payload: text });
    },
    [phase.kind, submit],
  );

  const next = useCallback(() => {
    if (phase.kind === 'result') setLast({ ...lastEntryOf(phase.result), at: new Date() });
    reset();
  }, [phase, reset]);

  const goSearch = useCallback(() => {
    reset();
    void navigate(DOOR_PATHS.search);
  }, [navigate, reset]);

  const scannerPaused = phase.kind !== 'idle' || codeOpen || reauthOpen || pointOpen;
  const showResult = phase.kind === 'result' || phase.kind === 'unverified' || phase.kind === 'error';
  const data = summary.data;
  const subtitle = [
    entryPoint.trim() || null,
    data ? `${formatNumber(data.presentToday)} de ${formatNumber(data.expected)} presentes` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-9rem)] w-full max-w-md flex-col gap-5">
      <header className="grid gap-1 px-2">
        <h1 className="text-h1 text-fg">Credenciamento</h1>
        <button
          type="button"
          onClick={() => setPointOpen(true)}
          className="flex w-fit items-center gap-1.5 text-body text-fg-muted"
          aria-label="Alterar o ponto de entrada"
          data-testid="door-subtitle"
        >
          <MapPin className="size-4" aria-hidden="true" />
          {subtitle || (summary.isError ? 'Defina o ponto de entrada' : 'Carregando…')}
        </button>
      </header>

      {!online ? (
        <InlineAlert tone="warning" title="Sem conexão">
          O credenciamento só funciona com internet. Reconecte para registrar check-ins.
        </InlineAlert>
      ) : null}

      {expiry.expiring && expiry.minutesLeft !== null ? (
        <InlineAlert tone="warning" title={`Sua sessão expira em ${expiry.minutesLeft} min`}>
          <span className="grid gap-2">
            Entre de novo agora para não ser interrompido na porta.
            <Button variant="secondary" size="sm" leftIcon={<TimerReset aria-hidden="true" />} onClick={() => setReauthOpen(true)}>
              Entrar de novo
            </Button>
          </span>
        </InlineAlert>
      ) : null}

      <div className="relative flex min-h-[22rem] flex-1">
        <QrScanner
          onRead={handleRead}
          onSeen={handleSeen}
          paused={scannerPaused}
          className="aspect-auto min-h-[22rem] flex-1 rounded-3xl"
          {...(createReader ? { createReader } : {})}
        />
        {phase.kind === 'verifying' ? (
          <div
            role="status"
            aria-live="assertive"
            className="absolute inset-0 z-10 grid place-items-center rounded-3xl bg-black/70 text-white"
          >
            <div className="grid justify-items-center gap-3">
              <Spinner size="lg" />
              <p className="text-title">{phase.slow ? 'Rede lenta, tentando de novo…' : 'Verificando…'}</p>
            </div>
          </div>
        ) : null}
        <p className="pointer-events-none absolute inset-x-0 bottom-6 text-center text-body text-white/80">
          Aponte para o QR do ingresso
        </p>
      </div>

      {/* Ação principal da porta: o vidro-lente de exemplos/button sobre o fundo Ink. */}
      <Button variant="glass" size="xl" fullWidth leftIcon={<Search aria-hidden="true" />} onClick={goSearch}>
        Buscar por nome ou CPF
      </Button>
      <Button
        variant="glass"
        size="lg"
        fullWidth
        leftIcon={<List aria-hidden="true" />}
        onClick={() => void navigate(DOOR_PATHS.customers)}
        data-testid="open-customer-list"
      >
        Listar clientes
      </Button>
      <Button variant="ghost" size="md" fullWidth leftIcon={<Keyboard aria-hidden="true" />} onClick={() => setCodeOpen(true)}>
        Digitar o código do ingresso
      </Button>
      <Button
        variant="secondary"
        size="md"
        fullWidth
        leftIcon={<Printer aria-hidden="true" />}
        onClick={() => void navigate(DOOR_PATHS.printHost)}
        data-testid="open-print-host"
      >
        Computador de impressão
      </Button>

      <LabelPrinterStatus />

      {last ? (
        <p className="flex items-center justify-center gap-1 text-center text-label text-fg-muted" data-testid="last-entry">
          {!online ? <WifiOff className="size-3.5" aria-hidden="true" /> : null}
          Último: {last.name}
          {last.category ? ` · ${last.category}` : ''} · {formatTime(last.at.toISOString(), timeZone)} · {last.label}
        </p>
      ) : null}

      <EntryPointSheet
        open={pointOpen}
        onOpenChange={setPointOpen}
        value={entryPoint}
        onSave={(value) => {
          saveEntryPoint(value);
          setEntryPoint(value);
        }}
      />

      <CodeEntrySheet
        open={codeOpen}
        onOpenChange={setCodeOpen}
        onSubmit={(code) => {
          setCodeOpen(false);
          void submit({ method: 'CODE', code });
        }}
      />

      <ReauthSheet
        open={phase.kind === 'reauth' || reauthOpen}
        pending={phase.kind === 'reauth'}
        onSuccess={() => {
          setReauthOpen(false);
          resumeAfterReauth();
        }}
        onCancel={() => {
          setReauthOpen(false);
          if (phase.kind === 'reauth') reset();
        }}
      />

      <ConfirmationSheet
        open={phase.kind === 'confirm'}
        ticket={phase.kind === 'confirm' ? phase.result.ticket : null}
        loading={false}
        onCancel={next}
        onConfirm={() => {
          if (phase.kind === 'confirm' && phase.input.method === 'QR') {
            void submit({ ...phase.input, confirm: true });
          }
        }}
      />

      {showResult ? (
        <ValidationResultScreen phase={phase} timeZone={timeZone} onNext={next} onSearch={goSearch} onRetry={retry} />
      ) : null}
    </div>
  );
}

const SUGGESTED_POINTS = ['Portão A', 'Portão B', 'Portão C'];

/** Ponto de entrada deste aparelho (aparece no relatório de credenciamento). */
function EntryPointSheet({
  open,
  onOpenChange,
  value,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: string;
  onSave: (value: string) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Ponto de entrada" description="Lembrado neste aparelho.">
      {open ? (
        <EntryPointForm
          value={value}
          onSave={(next) => {
            onSave(next.trim().slice(0, 60));
            onOpenChange(false);
          }}
        />
      ) : null}
    </Sheet>
  );
}

function EntryPointForm({ value, onSave }: { value: string; onSave: (value: string) => void }) {
  const [text, setText] = useState(value);
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2">
        {SUGGESTED_POINTS.map((point) => (
          <Button key={point} variant={value === point ? 'primary' : 'secondary'} size="md" onClick={() => onSave(point)}>
            {point}
          </Button>
        ))}
      </div>
      <Field label="Outro ponto">
        <Input value={text} onChange={(event) => setText(event.target.value)} maxLength={60} autoComplete="off" />
      </Field>
      <Button variant="primary" size="xl" fullWidth onClick={() => onSave(text)}>
        Salvar
      </Button>
    </div>
  );
}
