import {
  ROLE_LABELS,
  type AccessMessageStatus,
  type LastAccessMessage,
  type Role,
  type StaffUser,
  type UserStatus,
} from '@credenciador/shared';
import type { BadgeTone, StatusPillTone } from '@/design-system';
import { DEFAULT_TIMEZONE } from '@/lib/format';

export const rolesText = (roles: readonly Role[]): string =>
  roles.length === 0 ? 'Sem perfil' : roles.map((role) => ROLE_LABELS[role]).join(', ');

/** "Vendedor, Caixa · Time Matheus" (linha de apoio da lista). */
export function staffLine(user: Pick<StaffUser, 'roles' | 'teamName' | 'leader'>): string {
  const parts = [rolesText(user.roles)];
  const team = user.teamName ?? (user.leader ? `Time ${user.leader.displayName}` : null);
  if (team) parts.push(team);
  return parts.join(' · ');
}

export const STATUS_TEXT: Record<UserStatus, string> = {
  ACTIVE: 'Ativo',
  INVITED: 'Convidado',
  BLOCKED: 'Bloqueado',
  DEACTIVATED: 'Desativado',
};

export const STATUS_TONE: Record<UserStatus, StatusPillTone> = {
  ACTIVE: 'ok',
  INVITED: 'wait',
  BLOCKED: 'neutral',
  DEACTIVATED: 'neutral',
};

export const ACCESS_STATUS_TEXT: Record<AccessMessageStatus, string> = {
  QUEUED: 'Acesso na fila',
  SENDING: 'Enviando acesso',
  SENT: 'Acesso enviado',
  FAILED: 'Envio falhou',
  CANCELED: 'Envio cancelado',
};

export const ACCESS_STATUS_TONE: Record<AccessMessageStatus, BadgeTone> = {
  QUEUED: 'info',
  SENDING: 'info',
  SENT: 'success',
  FAILED: 'danger',
  CANCELED: 'neutral',
};

const DAY_TIME = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: DEFAULT_TIMEZONE,
});

/** "20/11 14:05" no fuso do evento. */
export function formatDayMonthTime(value: string): string {
  const parts = DAY_TIME.formatToParts(new Date(value));
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('day')}/${get('month')} ${get('hour')}:${get('minute')}`;
}

/** Linha do último envio: "Acesso enviado 20/11 14:05" ou só o estado. */
export function accessLine(last: LastAccessMessage): string {
  return last.status === 'SENT' ? `Acesso enviado ${formatDayMonthTime(last.at)}` : ACCESS_STATUS_TEXT[last.status];
}
