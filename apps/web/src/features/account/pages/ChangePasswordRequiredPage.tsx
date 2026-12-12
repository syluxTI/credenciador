import { Navigate, useNavigate } from 'react-router';
import { InlineAlert, notify } from '@/design-system';
import { homeFor } from '@/features/auth/roles';
import { useSession } from '@/features/auth/session';
import { ChangePasswordForm } from '@/features/profile/ChangePasswordForm';
import { AccountShell } from '../AccountShell';

/** Troca obrigatória (senha temporária): depois de trocar, segue para a área do usuário. */
export default function ChangePasswordRequiredPage() {
  const { user } = useSession();
  const navigate = useNavigate();
  if (!user) return <Navigate to="/entrar" replace />;
  const home = homeFor(user.roles);

  return (
    <AccountShell title="Crie sua nova senha" description="Por segurança, troque a senha temporária antes de continuar.">
      <div className="flex flex-col gap-5">
        <InlineAlert tone="info">
          Use a senha temporária que você recebeu como senha atual. Depois da troca, os outros aparelhos serão desconectados.
        </InlineAlert>
        <ChangePasswordForm
          submitLabel="Salvar nova senha"
          onChanged={() => {
            notify.success('Senha alterada com sucesso');
            void navigate(home, { replace: true });
          }}
        />
      </div>
    </AccountShell>
  );
}
