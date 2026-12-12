import { isApiError } from '@/lib/api';
import { formatDuration } from '@/lib/format';

/** Mensagem amigável para uma falha de login, decidida pelo `code` (nunca pelo texto do servidor). */
export function loginErrorMessage(error: unknown): string {
  if (!isApiError(error)) return 'Não foi possível entrar. Tente novamente em instantes.';
  const wait = error.retryAfterSeconds ? ` Tente de novo em ${formatDuration(error.retryAfterSeconds)}.` : '';
  switch (error.code) {
    case 'INVALID_CREDENTIALS':
      return 'CPF, WhatsApp, e-mail ou senha incorretos. Confira os dados e tente novamente.';
    case 'ACCOUNT_LOCKED':
      return `Por segurança, o acesso foi bloqueado temporariamente após várias tentativas.${wait}`;
    case 'ACCOUNT_BLOCKED':
      return 'Seu acesso está bloqueado. Fale com a organização do evento.';
    case 'ACCOUNT_DISABLED':
      return 'Esta conta está desativada. Fale com a organização do evento.';
    case 'ACCOUNT_PENDING_INVITE':
      return 'Seu acesso ainda não foi ativado. Abra o link do convite que você recebeu para criar sua senha.';
    case 'RATE_LIMITED':
      return `Muitas tentativas em pouco tempo.${wait || ' Aguarde um instante e tente de novo.'}`;
    case 'NETWORK_ERROR':
      return error.message;
    default:
      return error.message;
  }
}
