import { ExperienceLoader } from '../identidade/ExperienceLoader';

/** Tela cheia de carregamento (inicialização da sessão, rotas preguiçosas): asterisco do Experience pulsando. */
export function LoadingScreen({ label = 'Carregando' }: { label?: string }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-canvas p-6">
      <div className="flex flex-col items-center gap-4 text-center">
        <ExperienceLoader label={label} />
        <p className="text-body text-fg-muted" aria-hidden="true">
          {label}…
        </p>
      </div>
    </div>
  );
}
