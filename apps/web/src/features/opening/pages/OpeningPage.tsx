import { Link, Navigate } from 'react-router';
import { Button, Glifo, Logo } from '@/design-system';
import { homeFor } from '@/features/auth/roles';
import { useSession } from '@/features/auth/session';
import { usePublicConfig } from '@/features/events/queries';
import { formatEventDays } from '@/lib/format';
import { ExperienceLoading } from '../ExperienceLoading';

/**
 * Abertura. Logado: segue para o início do perfil (ADMIN em tela larga, para o painel).
 * Sem sessão: marca, display em Syne, chamada e o botão Entrar.
 */
export default function OpeningPage() {
  const { user, isLoading } = useSession();
  const config = usePublicConfig();
  if (isLoading) return <ExperienceLoading label="Carregando" />;
  if (user) return <Navigate to={user.mustChangePassword ? '/alterar-senha' : homeFor(user.roles)} replace />;

  const dates = config.data?.event ? formatEventDays(config.data.event.days) : '';

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center gap-6 px-(--page-gutter) pt-12 pb-9">
      <Logo height={17} />

      <div className="glass relative flex w-full flex-1 flex-col justify-center gap-5 overflow-hidden rounded-2xl p-(--card-pad)">
        <Glifo
          size={360}
          className="pointer-events-none absolute top-1/2 left-1/2 -z-10 -translate-x-1/2 -translate-y-1/2 opacity-[0.07]"
        />
        <p className="eyebrow">Credenciamento ao vivo</p>
        {/*
          Revelação por máscara de linha: cada linha entra de baixo, com atraso escalonado.
          O aria-label mantém o título legível de uma vez — a quebra em spans é só visual.
        */}
        <h1 className="display text-display text-fg" aria-label="Passe livre.">
          <span aria-hidden="true" className="linha-mascara">
            <span className="block animate-revela">Passe</span>
          </span>
          <span aria-hidden="true" className="linha-mascara">
            <span className="block animate-revela [animation-delay:80ms]">
              <strong>livre.</strong>
            </span>
          </span>
        </h1>
        <span aria-hidden="true" className="barra-destaque w-16 origin-left animate-avanca" />
        <p className="lead text-body-lg text-fg-muted">
          De onde a gente enxerga o evento inteiro, ao vivo.
        </p>
      </div>

      <Button variant="primary" size="xl" fullWidth asChild>
        <Link to="/entrar">Entrar</Link>
      </Button>

      {dates ? <p className="eyebrow">{dates}</p> : null}
    </main>
  );
}
