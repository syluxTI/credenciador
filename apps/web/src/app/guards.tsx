import { hasAnyRole, ROLE_GROUPS, type Role, type RoleGroup } from '@credenciador/shared';
import { Navigate, Outlet, useLocation } from 'react-router';
import { ErrorState, LoadingScreen } from '@/design-system';
import { usePaymentQueue } from '@/features/cashier/offline/use-payment-queue';
import { homeFor, HOME_PATH } from '@/features/auth/roles';
import { useSession, wasSignedOut } from '@/features/auth/session';
import { CHANGE_PASSWORD_PATH, LOGIN_PATH } from './paths';

export interface RequireRolesProps {
  /** Grupo de perfis (ROLE_GROUPS): vale "qualquer um dos perfis do grupo". */
  group?: RoleGroup;
  /** Lista explícita de perfis (união com o grupo, se os dois forem passados). */
  roles?: readonly Role[];
}

/**
 * Guarda de rota por perfil. A pessoa tem VÁRIOS perfis e entra se tiver ao menos um dos aceitos.
 * Sem `group`/`roles`, basta estar autenticada (ex.: /alterar-senha, /bem-vindo).
 * - sem sessão → /entrar (preservando o destino em ?next=)
 * - senha temporária (mustChangePassword) → /alterar-senha
 * - sem o perfil → início da pessoa
 * O backend continua sendo quem autoriza de fato.
 */
export function RequireRoles({ group, roles }: RequireRolesProps) {
  const { session, user, isLoading, isError, refetch } = useSession();
  const location = useLocation();

  if (isLoading) return <LoadingScreen label="Carregando" />;
  if (isError) {
    return (
      <ErrorState
        title="Não foi possível verificar sua sessão"
        description="Confira sua conexão e tente de novo."
        onRetry={refetch}
      />
    );
  }
  if (!session || !user) {
    // Saiu pelo botão "Sair": não guarda a tela atual (o próximo login vai para o início do perfil).
    if (wasSignedOut()) return <Navigate to={LOGIN_PATH} replace />;
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`${LOGIN_PATH}?next=${next}`} replace />;
  }
  if (user.mustChangePassword && location.pathname !== CHANGE_PASSWORD_PATH) {
    return <Navigate to={CHANGE_PASSWORD_PATH} replace />;
  }
  if (!user.mustChangePassword && location.pathname === CHANGE_PASSWORD_PATH) {
    // senha já trocada: a tela de troca obrigatória não faz mais sentido
    return <Navigate to={homeFor(user.roles)} replace />;
  }
  if (group !== undefined || roles !== undefined) {
    const allowed: readonly Role[] = [...(group ? ROLE_GROUPS[group] : []), ...(roles ?? [])];
    if (!hasAnyRole(user.roles, allowed)) return <Navigate to={HOME_PATH} replace />;
  }
  return (
    <>
      <PaymentQueueSync />
      <Outlet />
    </>
  );
}

/** Reenvio global da fila offline de pagamentos: vale para qualquer tela autenticada (uma única instância). */
function PaymentQueueSync() {
  usePaymentQueue({ autoFlush: true });
  return null;
}
