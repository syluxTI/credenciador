import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { LivePulse } from '@/design-system';
import { homeFor } from '@/features/auth/roles';
import { useSession } from '@/features/auth/session';
import { useCurrentEvent } from '@/features/events/queries';
import { ExperienceLoading } from '../ExperienceLoading';

/** Tempo em tela do Bem-vindo, igual à animação "avanca" do protótipo. */
export const WELCOME_DURATION_MS = 2400;
/** Carregando: tempo mínimo (evita piscar) e máximo (não prende a pessoa se a API demorar). */
export const LOADING_MIN_MS = 700;
export const LOADING_MAX_MS = 6000;

function useTimeout(ms: number, enabled = true): boolean {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const timer = setTimeout(() => setDone(true), ms);
    return () => clearTimeout(timer);
  }, [ms, enabled]);
  return done;
}

/**
 * Entrada no app (protótipos Carregando e BemVindo): primeiro "Carregando o evento" enquanto o evento chega,
 * depois "Bem-vindo ao Experience" por 2,4 s (ou "Entrar agora") e, por fim, o início do perfil.
 */
export default function WelcomePage() {
  const { user } = useSession();
  const navigate = useNavigate();
  const event = useCurrentEvent();
  const minPassed = useTimeout(LOADING_MIN_MS);
  const maxPassed = useTimeout(LOADING_MAX_MS);
  const ready = minPassed && (!event.isPending || maxPassed);
  const finished = useTimeout(WELCOME_DURATION_MS, ready);

  const home = user ? homeFor(user.roles) : '/';
  useEffect(() => {
    if (finished) void navigate(home, { replace: true });
  }, [finished, home, navigate]);

  if (!ready) return <ExperienceLoading />;

  const today = event.data?.today;
  const dayOfMonth = today ? Number(today.date.slice(8, 10)) : null;
  const pill = today?.isLive
    ? `Evento ativo${dayOfMonth ? ` · Dia ${dayOfMonth}` : ''}`
    : (event.data?.name ?? 'Mirante');

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-7 bg-canvas px-7 pb-11 pt-16">
      <div className="flex flex-1 flex-col justify-center gap-[22px]">
        <span
          className="inline-flex w-fit items-center rounded-full px-3 py-1.5 text-[12px]"
          style={{ backgroundColor: 'var(--oks)' }}
        >
          {today?.isLive ? <LivePulse label={pill} /> : <span className="font-semibold text-fg">{pill}</span>}
        </span>
        <h1 className="text-[26px] font-light text-fg-muted">Boas-vindas ao</h1>
        <img src="/brand/experience_escuro.png" alt="Experience" className="so-escuro h-auto w-[300px]" />
        <img src="/brand/experience_claro.png" alt="Experience" className="so-claro h-auto w-[300px]" />
        <p className="text-[18px] font-semibold text-fg">
          {user ? `${user.firstName}, bora fazer história hoje.` : 'Bora fazer história hoje.'}
        </p>
      </div>
      <div className="flex flex-col gap-3.5">
        <div className="h-[3px] overflow-hidden rounded-[3px] bg-surface-muted" aria-hidden="true">
          <div className="h-[3px] animate-avanca [animation-fill-mode:forwards] bg-[#ef8219]" />
        </div>
        <button
          type="button"
          onClick={() => void navigate(home, { replace: true })}
          className="min-h-11 self-center text-[14px] text-fg-muted underline"
        >
          Entrar agora
        </button>
      </div>
    </main>
  );
}
