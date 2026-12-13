import { Copy, Plus, Share } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { Button, Sheet, notify } from '@/design-system';
import { snooze, snoozed } from './install-invite-storage';
import { detectEmbeddedBrowser, detectMobile, useInstallPrompt } from './use-install-prompt';

const SHOW_DELAY_MS = 1500;
const RETRY_MS = 2000;
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

/** Telas operacionais e de tela cheia: nunca atrapalhar a porta (docs/04 §8.9). */
const EXCLUDED = [
  /^\/credenciamento(\/|$)/,
  /^\/telao\/?$/,
  /^\/formulario\/?$/,
  // Telas de entrada: o convite tem a própria dica de instalação e a abertura não deve ser interrompida.
  /^\/(convite|bem-vindo)\/?$/,
  /^\/instalar\/?$/,
];
function isInviteExcludedPath(pathname: string): boolean {
  return EXCLUDED.some((re) => re.test(pathname));
}

function otherModalOpen(): boolean {
  return document.querySelector('[role="dialog"], [role="alertdialog"], [aria-modal="true"]') !== null;
}

/** Convite de instalação do app para quem abre a PWA num celular fora do modo instalado. */
export function InstallInvite() {
  const { pathname } = useLocation();
  const { platform, standalone, canPrompt, promptInstall } = useInstallPrompt();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const eligible = !standalone && !isInviteExcludedPath(pathname) && detectMobile();

  useEffect(() => {
    if (!eligible || snoozed()) return;
    let timer: ReturnType<typeof setTimeout>;
    const attempt = () => {
      if (snoozed()) return;
      if (otherModalOpen()) {
        timer = setTimeout(attempt, RETRY_MS);
        return;
      }
      setOpen(true);
    };
    timer = setTimeout(attempt, SHOW_DELAY_MS);
    return () => {
      clearTimeout(timer);
      // Ao perder a elegibilidade (rota excluída), a reabertura passa de novo pelo atraso e pela checagem de modal.
      setOpen(false);
    };
  }, [eligible]);

  const dismiss = useCallback(() => {
    snooze(SNOOZE_MS);
    setOpen(false);
  }, []);

  const install = useCallback(() => {
    if (pending) return;
    setPending(true);
    promptInstall()
      .then((result) => {
        if (result === 'accepted') {
          setOpen(false);
          notify.success('Aplicativo instalado.');
        } else {
          dismiss();
        }
      })
      .catch(() => dismiss())
      .finally(() => setPending(false));
  }, [pending, promptInstall, dismiss]);

  const copyLink = useCallback(() => {
    const fail = () => {
      setCopyFailed(true);
      notify.error('Não foi possível copiar o link.');
    };
    try {
      if (!navigator.clipboard?.writeText) {
        fail();
        return;
      }
      navigator.clipboard
        .writeText(window.location.origin)
        .then(() => notify.success('Link copiado. Cole no Safari ou no Chrome.'))
        .catch(fail);
    } catch {
      fail();
    }
  }, []);

  if (!eligible) return null;
  const embedded = detectEmbeddedBrowser();

  let body;
  let primary;
  if (embedded) {
    body = (
      <p className="text-body text-fg-muted">
        Você está em um navegador dentro de outro aplicativo. Abra no Safari ou no Chrome para instalar.
      </p>
    );
    body = (
      <>
        {body}
        {copyFailed ? (
          <p className="mt-3 select-all break-all text-label text-fg">{window.location.origin}</p>
        ) : null}
      </>
    );
    primary = (
      <Button variant="brand" onClick={copyLink}>
        <Copy className="size-4" aria-hidden="true" />
        Copiar link
      </Button>
    );
  } else if (canPrompt) {
    primary = (
      <Button variant="brand" onClick={install} disabled={pending}>
        Instalar agora
      </Button>
    );
  } else if (platform === 'ios') {
    body = (
      <>
        <ol className="space-y-2 text-body text-fg">
          <li className="flex items-center gap-2">
            <Share className="size-5 shrink-0 text-brand-text" aria-hidden="true" />
            <span>Toque em Compartilhar</span>
          </li>
          <li className="flex items-center gap-2">
            <Plus className="size-5 shrink-0 text-brand-text" aria-hidden="true" />
            <span>Escolha Adicionar à Tela de Início</span>
          </li>
        </ol>
        <Link
          to="/instalar"
          onClick={dismiss}
          className="mt-3 inline-block text-label text-brand-text underline"
        >
          Ver passo a passo
        </Link>
      </>
    );
  } else {
    primary = (
      <Button asChild variant="brand">
        <Link to="/instalar" onClick={dismiss}>
          Ver como instalar
        </Link>
      </Button>
    );
  }

  return (
    <Sheet
      open={open && eligible}
      onOpenChange={(next) => {
        if (!next) dismiss();
      }}
      title="Instale o HorsePass"
      description="Abra mais rápido e receba os avisos de venda e da meta."
      footer={
        <div className="flex flex-col gap-2">
          {primary}
          <Button variant="secondary" onClick={dismiss}>
            Agora não
          </Button>
        </div>
      }
    >
      {body ?? null}
    </Sheet>
  );
}
