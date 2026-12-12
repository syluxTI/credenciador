const STORAGE_KEY = 'credenciador:push-invite-until';

/** Memória da sessão: vale mesmo quando o localStorage falha. */
let snoozedInMemory = false;

export function pushInviteSnoozed(): boolean {
  if (snoozedInMemory) return true;
  try {
    const until = Number(localStorage.getItem(STORAGE_KEY));
    return Number.isFinite(until) && until > Date.now();
  } catch {
    return false;
  }
}

export function snoozePushInvite(ms: number): void {
  snoozedInMemory = true;
  try {
    localStorage.setItem(STORAGE_KEY, String(Date.now() + ms));
  } catch {
    // sem armazenamento: apenas não persiste
  }
}

/** Somente testes. */
export function resetPushInviteForTests(): void {
  snoozedInMemory = false;
}
