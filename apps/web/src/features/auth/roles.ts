import { hasAnyRole, ROLE_GROUPS, type Role, type RoleGroup } from '@credenciador/shared';
import { useSession } from './session';

/** Início de toda pessoa autenticada (a navegação por perfil acontece dentro dele). */
export const HOME_PATH = '/inicio';
/** Painel do computador (ADMIN; LEADER só vendas e aprovações). */
export const PANEL_PATH = '/painel';

/** Largura mínima (px) em que o ADMIN usa o layout do painel (docs/mirante/README.md §5). */
export const DESKTOP_MIN_WIDTH = 1024;

/** Início ao entrar: ADMIN em tela larga cai no painel; os demais no início. */
export function homeFor(roles: readonly Role[], viewportWidth: number = window.innerWidth): string {
  return roles.includes('ADMIN') && viewportWidth >= DESKTOP_MIN_WIDTH ? PANEL_PATH : HOME_PATH;
}

/** true se a pessoa tem algum dos perfis do grupo (ex.: 'SALES'). */
export function inGroup(roles: readonly Role[], group: RoleGroup): boolean {
  return hasAnyRole(roles, ROLE_GROUPS[group]);
}

/** Hook: a pessoa logada pertence ao grupo? (só esconde a interface; a API é quem autoriza). */
export function useInGroup(group: RoleGroup): boolean {
  const { roles } = useSession();
  return inGroup(roles, group);
}

/** Variante da barra inferior (README §5). */
export type BarKind = 'sales' | 'cashier' | 'credentialer';

export function barKindFor(roles: readonly Role[]): BarKind {
  if (roles.some((r) => r === 'SELLER' || r === 'LEADER' || r === 'ADMIN')) return 'sales';
  if (roles.includes('CASHIER')) return 'cashier';
  return 'credentialer';
}
