import { Camera, Flashlight, FlashlightOff, RefreshCw, SwitchCamera, TriangleAlert } from 'lucide-react';
import { m } from 'motion/react';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Button, cn, IconButton } from '@/design-system';
import { createDefaultReader, createWasmReader, type QrReader, type QrReaderFactory } from './detector';

export type ScannerState = 'starting' | 'reading' | 'paused' | 'error';
export type ScannerErrorCode =
  | 'unsupported'
  | 'permission-denied'
  | 'no-camera'
  | 'camera-busy'
  | 'reader-unavailable'
  | 'unknown';

const MESSAGES: Record<ScannerErrorCode, { title: string; help: string }> = {
  unsupported: {
    title: 'Este navegador não permite usar a câmera aqui.',
    help: 'Abra o sistema em um navegador atualizado (Chrome ou Safari). Enquanto isso, digite o código ou busque o cliente.',
  },
  'permission-denied': {
    title: 'O acesso à câmera foi negado.',
    help: 'No iPhone: Ajustes > Safari > Câmera > Permitir. No Android: toque no cadeado ao lado do endereço > Permissões > Câmera. Depois toque em "Tentar novamente".',
  },
  'no-camera': { title: 'Nenhuma câmera foi encontrada neste aparelho.', help: 'Digite o código do ingresso ou busque o cliente.' },
  'camera-busy': {
    title: 'A câmera está sendo usada por outro aplicativo.',
    help: 'Feche o outro aplicativo e toque em "Tentar novamente".',
  },
  'reader-unavailable': {
    title: 'Não foi possível carregar o leitor de QR Code.',
    help: 'Verifique a conexão e tente novamente. Você também pode digitar o código ou buscar o cliente.',
  },
  unknown: { title: 'Não foi possível iniciar a câmera.', help: 'Toque em "Tentar novamente".' },
};

function classifyCameraError(error: unknown): ScannerErrorCode {
  const name = error instanceof Error ? error.name : '';
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'permission-denied';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'no-camera';
    case 'NotReadableError':
    case 'AbortError':
      return 'camera-busy';
    default:
      return 'unknown';
  }
}

// `torch` (lanterna) ainda não está no lib.dom.d.ts.
type TrackCapabilitiesWithTorch = MediaTrackCapabilities & { torch?: boolean };
type ConstraintsWithTorch = MediaTrackConstraintSet & { torch?: boolean };

const CAMERA_STORAGE_KEY = 'credenciador:door-camera';
function loadCamera(): string | null {
  try {
    return window.localStorage.getItem(CAMERA_STORAGE_KEY);
  } catch {
    return null;
  }
}
function saveCamera(deviceId: string): void {
  try {
    window.localStorage.setItem(CAMERA_STORAGE_KEY, deviceId);
  } catch {
    /* preferência é só conveniência */
  }
}

export interface QrScannerProps {
  /** Chamado a cada QR Code lido. Repetições do mesmo conteúdo são filtradas pelo pai. */
  onRead: (text: string) => void;
  /**
   * Pausa controlada pelo pai (enquanto valida/mostra resultado): não emite leituras. A câmera e a
   * decodificação continuam, só para avisar (`onSeen`) que o QR segue na frente da lente.
   */
  paused?: boolean;
  /** Durante a pausa, chamado a cada QR ainda visível (permite o pai saber que o mesmo QR continua ali). */
  onSeen?: (text: string) => void;
  /** Fábrica do leitor (injetável em testes). Padrão: BarcodeDetector nativo ou WASM auto-hospedado. */
  createReader?: QrReaderFactory;
  /** Intervalo mínimo entre tentativas de leitura (ms). */
  intervalMs?: number;
  className?: string;
}

/** Visor da câmera com leitura contínua de QR Code. */
export function QrScanner({
  onRead,
  paused = false,
  onSeen,
  createReader = createDefaultReader,
  intervalMs = 100,
  className,
}: QrScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const readerRef = useRef<QrReader | null>(null);

  const [cameraReady, setCameraReady] = useState(false);
  const [engine, setEngine] = useState<QrReader['engine'] | null>(null);
  const [error, setError] = useState<ScannerErrorCode | null>(null);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [chosenCamera, setChosenCamera] = useState<string | null>(() => loadCamera());
  const [currentCamera, setCurrentCamera] = useState<string | null>(null);
  const [torch, setTorch] = useState({ supported: false, on: false });
  const [cameraAttempt, setCameraAttempt] = useState(0);
  const [readerAttempt, setReaderAttempt] = useState(0);

  const state: ScannerState = error ? 'error' : !cameraReady || !engine ? 'starting' : paused ? 'paused' : 'reading';
  const emitRead = useEffectEvent((text: string) => onRead(text));
  const emitSeen = useEffectEvent((text: string) => onSeen?.(text));
  const pausedNow = useEffectEvent(() => paused);
  const makeReader = useEffectEvent(() => createReader());

  // 1. Motor de leitura (sob demanda).
  useEffect(() => {
    let cancelled = false;
    makeReader()
      .then((reader) => {
        if (cancelled) return;
        readerRef.current = reader;
        setEngine(reader.engine);
      })
      .catch(() => {
        if (!cancelled) setError('reader-unavailable');
      });
    return () => {
      cancelled = true;
      readerRef.current = null;
      setEngine(null);
    };
  }, [readerAttempt]);

  // 2. Câmera (getUserMedia): traseira principal por padrão; reinicia ao trocar/tentar de novo/voltar do segundo plano.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let cancelled = false;
    let stream: MediaStream | null = null;

    const stop = () => {
      stream?.getTracks().forEach((track) => track.stop());
      stream = null;
      trackRef.current = null;
      video.srcObject = null;
    };

    const start = async () => {
      const media: MediaDevices | undefined = navigator.mediaDevices;
      if (!media?.getUserMedia) {
        setError('unsupported');
        return;
      }
      try {
        const next = await media.getUserMedia({
          audio: false,
          video: {
            ...(chosenCamera ? { deviceId: { ideal: chosenCamera } } : { facingMode: { ideal: 'environment' } }),
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        });
        if (cancelled) {
          next.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = next;
        const track = next.getVideoTracks()[0] ?? null;
        trackRef.current = track;
        video.srcObject = next;
        await video.play();
        if (cancelled) return;
        const capabilities: TrackCapabilitiesWithTorch | undefined = track?.getCapabilities?.();
        setTorch({ supported: capabilities?.torch === true, on: false });
        setCurrentCamera(track?.getSettings?.().deviceId ?? null);
        const devices = await media.enumerateDevices?.();
        if (cancelled) return;
        setCameras((devices ?? []).filter((device) => device.kind === 'videoinput'));
        setError(null);
        setCameraReady(true);
        // Se o sistema encerrar a câmera (outro app assumiu), tenta reabrir.
        track?.addEventListener('ended', () => {
          if (!cancelled) setCameraAttempt((n) => n + 1);
        });
      } catch (cause) {
        if (!cancelled) setError(classifyCameraError(cause));
      }
    };

    // Em segundo plano a câmera é liberada (bateria/privacidade) e reaberta ao voltar.
    const onVisibility = () => {
      if (document.hidden) {
        stop();
        setCameraReady(false);
      } else {
        setCameraAttempt((n) => n + 1);
      }
    };

    if (!document.hidden) void start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      stop();
      setCameraReady(false);
    };
  }, [chosenCamera, cameraAttempt]);

  // 3. Laço de detecção: uma leitura por vez, no máximo 1 a cada `intervalMs`, só com quadro novo.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !cameraReady || !engine) return;
    let active = true;
    let lastAttempt = 0;
    let frame: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const schedule = () => {
      if (!active) return;
      if ('requestVideoFrameCallback' in video) frame = video.requestVideoFrameCallback(() => void step());
      else timer = setTimeout(() => void step(), intervalMs);
    };

    const step = async () => {
      if (!active) return;
      const now = performance.now();
      const reader = readerRef.current;
      if (!reader || document.hidden || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || now - lastAttempt < intervalMs) {
        schedule();
        return;
      }
      lastAttempt = now;
      try {
        const [text] = await reader.detect(video);
        if (!active) return;
        if (text) {
          if (pausedNow()) emitSeen(text);
          else emitRead(text);
        }
      } catch {
        if (!active) return;
        // O motor nativo pode existir e falhar em execução: cai para o WASM uma única vez.
        if (reader.engine === 'native') {
          try {
            const fallback = await createWasmReader();
            if (!active) return;
            readerRef.current = fallback;
            setEngine('wasm');
          } catch {
            setError('reader-unavailable');
            return;
          }
        }
      }
      schedule();
    };

    schedule();
    return () => {
      active = false;
      if (frame !== undefined) video.cancelVideoFrameCallback(frame);
      clearTimeout(timer);
    };
  }, [cameraReady, engine, intervalMs]);

  const switchCamera = () => {
    if (cameras.length < 2) return;
    const index = cameras.findIndex((camera) => camera.deviceId === currentCamera);
    const next = cameras[(index + 1) % cameras.length];
    if (next) {
      setCameraReady(false);
      saveCamera(next.deviceId);
      setChosenCamera(next.deviceId);
    }
  };

  const toggleTorch = async () => {
    const track = trackRef.current;
    if (!track || !torch.supported) return;
    const on = !torch.on;
    try {
      const constraint: ConstraintsWithTorch = { torch: on };
      await track.applyConstraints({ advanced: [constraint] });
      setTorch({ supported: true, on });
    } catch {
      setTorch({ supported: false, on: false });
    }
  };

  const retry = () => {
    setError(null);
    setCameraAttempt((n) => n + 1);
    setReaderAttempt((n) => n + 1);
  };

  return (
    <div
      data-testid="qr-scanner"
      data-state={state}
      data-engine={engine ?? ''}
      className={cn('relative isolate aspect-square w-full overflow-hidden rounded-xl bg-black text-white', className)}
    >
      <video ref={videoRef} className="absolute inset-0 size-full object-cover" aria-label="Imagem da câmera" playsInline muted autoPlay />

      {state !== 'error' && <Viewfinder active={state === 'reading'} />}

      <p role="status" aria-live="polite" className="sr-only">
        {state === 'starting' && 'Iniciando a câmera'}
        {state === 'reading' && 'Câmera ativa. Aponte para o QR Code do ingresso.'}
        {state === 'paused' && 'Leitura pausada'}
      </p>

      {state === 'starting' && (
        <div className="absolute inset-0 grid place-items-center bg-black/60">
          <span className="flex items-center gap-2 text-label">
            <Camera className="size-4 animate-pulse" aria-hidden="true" /> Iniciando a câmera…
          </span>
        </div>
      )}

      {state === 'error' && error && (
        <div role="alert" className="absolute inset-0 grid place-items-center overflow-y-auto bg-black/85 p-5 text-center">
          <div className="grid justify-items-center gap-3">
            <TriangleAlert className="size-8 text-amber-300" aria-hidden="true" />
            <p data-testid="qr-error" data-code={error} className="text-body font-medium text-balance">
              {MESSAGES[error].title}
            </p>
            <p className="text-label text-white/80 text-balance">{MESSAGES[error].help}</p>
            <Button variant="secondary" size="sm" leftIcon={<RefreshCw aria-hidden="true" />} onClick={retry}>
              Tentar novamente
            </Button>
          </div>
        </div>
      )}

      {state !== 'error' && (torch.supported || cameras.length > 1) && (
        <div className="absolute inset-x-0 bottom-0 flex items-center justify-end gap-2 p-3">
          {torch.supported && (
            <IconButton
              label={torch.on ? 'Desligar lanterna' : 'Ligar lanterna'}
              aria-pressed={torch.on}
              icon={torch.on ? <FlashlightOff /> : <Flashlight />}
              onClick={() => void toggleTorch()}
            />
          )}
          {cameras.length > 1 && (
            <IconButton label="Trocar de câmera" icon={<SwitchCamera />} onClick={switchCamera} />
          )}
        </div>
      )}
    </div>
  );
}

/** Visor: moldura escurecida ao redor, cantos que pulsam e linha de varredura enquanto lê. */
function Viewfinder({ active }: { active: boolean }) {
  const corner = 'absolute size-8 border-white';
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid place-items-center">
      <m.div
        className="relative size-[68%] rounded-lg shadow-[0_0_0_100vmax_rgb(0_0_0/0.45)]"
        animate={active ? { scale: [1, 1.025, 1] } : { scale: 1 }}
        transition={active ? { duration: 1.6, repeat: Infinity, ease: 'easeInOut' } : { duration: 0.2 }}
      >
        <span className={cn(corner, 'top-0 left-0 rounded-tl-lg border-t-4 border-l-4')} />
        <span className={cn(corner, 'top-0 right-0 rounded-tr-lg border-t-4 border-r-4')} />
        <span className={cn(corner, 'bottom-0 left-0 rounded-bl-lg border-b-4 border-l-4')} />
        <span className={cn(corner, 'bottom-0 right-0 rounded-br-lg border-r-4 border-b-4')} />
      </m.div>
    </div>
  );
}
