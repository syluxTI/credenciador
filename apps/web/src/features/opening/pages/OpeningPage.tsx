import { Link, Navigate } from 'react-router';
import { BrandLogo, Button } from '@/design-system';
import { homeFor } from '@/features/auth/roles';
import { useSession } from '@/features/auth/session';
import { usePublicConfig } from '@/features/events/queries';
import { formatEventDays } from '@/lib/format';
import { ExperienceLoading } from '../ExperienceLoading';

/**
 * Abertura (protótipo Main). Logado: segue para o início do perfil (ADMIN em tela larga, para o painel).
 * Sem sessão: marca, coruja, chamada e o botão Entrar.
 */
export default function OpeningPage() {
  const { user, isLoading } = useSession();
  const config = usePublicConfig();
  if (isLoading) return <ExperienceLoading label="Carregando" />;
  if (user) return <Navigate to={user.mustChangePassword ? '/alterar-senha' : homeFor(user.roles)} replace />;

  const dates = config.data?.event ? formatEventDays(config.data.event.days) : '';

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center gap-[22px] bg-canvas px-6 pb-9 pt-12">
      <BrandLogo brand="brl" height={34} />

      <div
        className="flex w-full flex-1 flex-col items-center justify-center gap-1.5 rounded-[32px] py-6"
        style={{ backgroundColor: '#131312' }}
      >
        <img
          src="/brand/coruja_laranja.png"
          alt="Atena, a coruja do Mirante"
          width={250}
          height={250}
          className="h-auto w-[250px] max-w-[70%]"
          draggable={false}
        />
        <h1 className="mt-1.5 text-hero text-white">Mirante</h1>
        <p className="text-[12px] font-semibold tracking-[3px]" style={{ color: '#ffcd01' }}>
          CLAREZA É SUPERPODER
        </p>
      </div>

      <p className="text-center text-[14px] leading-[1.55] text-fg-muted">
        De onde a gente enxerga o evento inteiro, ao vivo.
      </p>
      <Button variant="brand" size="xl" fullWidth className="rounded-[16px]" asChild>
        <Link to="/entrar">Entrar</Link>
      </Button>
      <div className="flex items-center gap-3">
        <BrandLogo brand="experience" height={28} />
        {dates ? <span className="text-[12px] text-fg-muted">{dates}</span> : null}
      </div>
    </main>
  );
}
