import { useEffect, useState } from 'react';

/** Contagem regressiva em segundos. Reinicia quando `seconds` ou `resetKey` mudam. */
export function useCountdown(seconds: number, resetKey: unknown = 0): number {
  const signature = `${seconds}|${String(resetKey)}`;
  const [elapsed, setElapsed] = useState({ signature, value: 0 });
  useEffect(() => {
    if (seconds <= 0) return;
    const start = Date.now();
    const timer = window.setInterval(() => {
      setElapsed({ signature, value: Math.floor((Date.now() - start) / 1000) });
    }, 250);
    return () => window.clearInterval(timer);
  }, [seconds, signature]);
  // Enquanto o estado ainda é de outra contagem, vale o tempo cheio.
  return Math.max(0, seconds - (elapsed.signature === signature ? elapsed.value : 0));
}

/** "1 min 05 s" / "42 s" */
export function formatWait(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest === 0 ? `${minutes} min` : `${minutes} min ${String(rest).padStart(2, '0')} s`;
}
