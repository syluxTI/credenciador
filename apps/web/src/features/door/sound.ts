/** Som e vibração por resultado (Web Audio, sem arquivos). O áudio só pode iniciar depois de um gesto do usuário. */
export type ResultTone = 'valid' | 'used' | 'invalid' | 'neutral';

interface WindowWithWebkitAudio {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

let context: AudioContext | null = null;

function getContext(): AudioContext | null {
  if (context) return context;
  const w = window as unknown as WindowWithWebkitAudio;
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  if (!Ctor) return null;
  try {
    context = new Ctor();
  } catch {
    context = null;
  }
  return context;
}

/** Chame dentro de um gesto (toque/clique): destrava o áudio no iOS/Android. */
export function unlockAudio(): void {
  const ctx = getContext();
  // 'interrupted' é o estado do iOS depois de ligação/segundo plano; também precisa de resume().
  if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') void ctx.resume().catch(() => undefined);
}

/**
 * Mantém o áudio destravado enquanto o leitor está aberto: a cada gesto na tela e ao voltar do segundo
 * plano o contexto é retomado se não estiver rodando (docs/04 §8.6). Devolve a limpeza.
 */
export function installAudioUnlock(): () => void {
  const onGesture = () => unlockAudio();
  const onVisibility = () => {
    if (document.visibilityState === 'visible') unlockAudio();
  };
  window.addEventListener('pointerdown', onGesture);
  window.addEventListener('touchend', onGesture);
  window.addEventListener('keydown', onGesture);
  document.addEventListener('visibilitychange', onVisibility);
  unlockAudio();
  return () => {
    window.removeEventListener('pointerdown', onGesture);
    window.removeEventListener('touchend', onGesture);
    window.removeEventListener('keydown', onGesture);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}

interface Beep {
  freq: number;
  at: number;
  duration: number;
  type: OscillatorType;
}

const PATTERNS: Record<ResultTone, Beep[]> = {
  valid: [
    { freq: 660, at: 0, duration: 0.12, type: 'sine' },
    { freq: 990, at: 0.13, duration: 0.2, type: 'sine' },
  ],
  used: [
    { freq: 520, at: 0, duration: 0.14, type: 'triangle' },
    { freq: 520, at: 0.2, duration: 0.14, type: 'triangle' },
  ],
  invalid: [{ freq: 180, at: 0, duration: 0.45, type: 'sawtooth' }],
  neutral: [{ freq: 440, at: 0, duration: 0.15, type: 'sine' }],
};

const VIBRATION: Record<ResultTone, number[]> = {
  valid: [80],
  used: [60, 60, 60],
  invalid: [250],
  neutral: [40],
};

export function playResultSound(tone: ResultTone): void {
  const ctx = getContext();
  if (!ctx || ctx.state === 'closed') return;
  if (ctx.state !== 'running') {
    // suspenso/interrompido: tenta retomar e só então toca (o som é reforço; falha em silêncio)
    void ctx.resume().then(() => play(ctx, tone)).catch(() => undefined);
    return;
  }
  play(ctx, tone);
}

function play(ctx: AudioContext, tone: ResultTone): void {
  try {
    const start = ctx.currentTime;
    for (const beep of PATTERNS[tone]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = beep.type;
      osc.frequency.value = beep.freq;
      gain.gain.setValueAtTime(0.0001, start + beep.at);
      gain.gain.exponentialRampToValueAtTime(0.25, start + beep.at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + beep.at + beep.duration);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start + beep.at);
      osc.stop(start + beep.at + beep.duration + 0.02);
    }
  } catch {
    /* som é reforço; nunca bloqueia a operação */
  }
}

/** Vibração curta quando o aparelho suporta (sempre opcional). */
export function vibrate(tone: ResultTone | 'read'): void {
  try {
    navigator.vibrate?.(tone === 'read' ? [30] : VIBRATION[tone]);
  } catch {
    /* ignore */
  }
}
