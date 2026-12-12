import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { gerarVideoFalso } from '../scripts/gen-fake-camera.mjs';
import { WEB } from './api';
import { instalarFaixa, passo, SLOWMO, VISIVEL } from './faixa';

const TMP = resolve(import.meta.dirname, '../.tmp');
export const SHOTS = resolve(import.meta.dirname, '../screenshots');

export const MOBILE = {
  baseURL: WEB,
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  locale: 'pt-BR',
  timezoneId: 'America/Sao_Paulo',
  permissions: ['camera'] as string[],
};

/** Abre um Chrome cuja "câmera" exibe o QR com o texto informado (vídeo Y4M gerado na hora). */
export const DESKTOP = {
  baseURL: WEB,
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 1,
  isMobile: false,
  hasTouch: false,
  locale: 'pt-BR',
  timezoneId: 'America/Sao_Paulo',
  permissions: ['camera'] as string[],
};

/** Contexto novo (já com a faixa informativa na rodada visível). */
export async function novoContexto(browser: Browser, opcoes: typeof MOBILE = MOBILE, convitePush = false): Promise<BrowserContext> {
  const context = await browser.newContext(opcoes);
  // Os convites de instalação e de notificações (pop-up após 4 s) atrapalhariam os outros testes: adiados por padrão.
  await context.addInitScript(`try { const f = Date.now() + 3e11;
    localStorage.setItem('credenciador:install-invite-until', String(f));
    ${convitePush ? '' : "localStorage.setItem('credenciador:push-invite-until', String(f));"} } catch {}`);
  await instalarFaixa(context);
  return context;
}

export async function abrirComCamera(payload: string | null, nome: string, opcoes: typeof MOBILE = MOBILE): Promise<{ browser: Browser; context: BrowserContext; page: Page }> {
  mkdirSync(TMP, { recursive: true });
  const arquivo = resolve(TMP, `camera-${nome}-${Date.now()}.y4m`);
  gerarVideoFalso(arquivo, payload);
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: !VISIVEL,
    slowMo: SLOWMO,
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${arquivo}`],
  });
  const context = await novoContexto(browser, opcoes);
  return { browser, context, page: await context.newPage() };
}

/** Entra pela tela de login (CPF, WhatsApp ou e-mail + senha). */
export async function entrarPelaTela(page: Page, identificador: string, senha: string) {
  await passo('Entrando no app com CPF/e-mail e senha', page);
  await page.goto('/entrar');
  await page.getByLabel('CPF, WhatsApp ou e-mail').fill(identificador);
  await page.getByLabel('Senha').first().fill(senha);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/entrar'));
}

export async function foto(page: Page, nome: string) {
  mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(700); // deixa as animações de entrada terminarem
  await page.screenshot({ path: resolve(SHOTS, `${nome}.png`) });
}
