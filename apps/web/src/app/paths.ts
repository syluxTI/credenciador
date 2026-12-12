export const CHANGE_PASSWORD_PATH = '/alterar-senha';
export const LOGIN_PATH = '/entrar';
export const INVITE_PATH = '/convite';
export const WELCOME_PATH = '/bem-vindo';

/** Só aceita caminhos internos (evita redirecionamento aberto via ?next=). */
export function safeNextPath(next: string | null): string | null {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return null;
  if (next === LOGIN_PATH || next.startsWith(`${LOGIN_PATH}?`)) return null;
  return next;
}
