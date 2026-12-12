const STORAGE_KEY = 'credenciador:install-invite-until';

/** Memória da sessão: vale mesmo quando o localStorage falha. */
let snoozedInMemory = false;

export function snoozed(): boolean {
  if (snoozedInMemory) return true;
  try {
    const until = Number(localStorage.getItem(STORAGE_KEY));
    return Number.isFinite(until) && until > Date.now();
  } catch {
    return false;
  }
}

export function snooze(ms: number): void {
  snoozedInMemory = true;
  try {
    localStorage.setItem(STORAGE_KEY, String(Date.now() + ms));
  } catch {
    // sem armazenamento: apenas não persiste
  }
}

/** Instalado por qualquer caminho: nunca mais convida (10 anos). */
export function markInstalled(): void {
  snooze(10 * 365 * 24 * 60 * 60 * 1000);
}

/** Somente testes. */
export function resetInviteForTests(): void {
  snoozedInMemory = false;
}
