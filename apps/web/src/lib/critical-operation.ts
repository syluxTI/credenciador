import { useEffect, useSyncExternalStore } from 'react';

/**
 * Registro de "operação crítica em andamento" (ex.: leitor de QR com validação em curso).
 * Enquanto houver alguma, a PWA não oferece nem aplica atualização (nunca recarrega no meio de uma validação).
 */
const holders = new Set<symbol>();
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((listener) => listener());
}

/** Marca o início de uma operação crítica; devolve a função que a encerra. */
export function beginCriticalOperation(): () => void {
  const token = Symbol('critical-operation');
  holders.add(token);
  emit();
  return () => {
    if (holders.delete(token)) emit();
  };
}

export function isCriticalOperationActive(): boolean {
  return holders.size > 0;
}

export function useCriticalOperationActive(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    isCriticalOperationActive,
    () => false,
  );
}

/** Hook de conveniência: mantém a marca enquanto `active` for true. */
export function useCriticalOperation(active: boolean): void {
  useEffect(() => {
    if (!active) return undefined;
    return beginCriticalOperation();
  }, [active]);
}
