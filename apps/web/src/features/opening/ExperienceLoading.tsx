import { ExperienceLoader } from '@/design-system';

/** Tela "Carregando o evento" (protótipo Carregando): asterisco pulsando com anel de onda, texto discreto. */
export function ExperienceLoading({ label = 'Carregando o evento' }: { label?: string }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas px-6">
      <div className="flex flex-col items-center gap-10">
        <ExperienceLoader size={96} label={label} />
        <p aria-hidden="true" className="text-[14px] tracking-[1px] text-fg-muted">
          {label}
        </p>
      </div>
    </main>
  );
}
