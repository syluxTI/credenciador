import type { BrowserContext, Page } from '@playwright/test';

/** Faixa informativa no topo da tela, só na rodada visível (HEADED=1): mostra o teste e o passo em andamento. */
export const VISIVEL = Boolean(process.env['HEADED']);
export const SLOWMO = process.env['SLOWMO'] ? Number(process.env['SLOWMO']) : VISIVEL ? 400 : 0;

const estado = { teste: '', passo: '' };

const desenhar = () => {
  void (window as unknown as { __faixaTexto: () => Promise<{ teste: string; passo: string }> }).__faixaTexto().then((t) => {
    let el = document.getElementById('__faixa-e2e');
    if (!el) {
      el = document.createElement('div');
      el.id = '__faixa-e2e';
      el.setAttribute(
        'style',
        'position:fixed;top:0;left:0;right:0;z-index:2147483647;background:#111827;color:#fff;padding:6px 12px;font:600 15px/1.25 system-ui,sans-serif;pointer-events:none;border-bottom:3px solid #ffcd01;box-shadow:0 2px 8px rgba(0,0,0,.5)',
      );
      document.documentElement.appendChild(el);
    }
    el.innerHTML = '';
    const a = document.createElement('div');
    a.style.cssText = 'font-size:16px;font-weight:800;color:#ffcd01';
    a.textContent = t.teste;
    const b = document.createElement('div');
    b.style.cssText = 'font-size:14px;font-weight:500';
    b.textContent = t.passo;
    el.append(a, b);
  });
};

/** Liga a faixa neste contexto (reaparece a cada navegação). Sem efeito fora da rodada visível. */
export async function instalarFaixa(context: BrowserContext): Promise<void> {
  if (!VISIVEL) return;
  await context.exposeFunction('__faixaTexto', () => ({ ...estado }));
  await context.addInitScript(`document.addEventListener('DOMContentLoaded', (${desenhar.toString()}));`);
}

/** Define o teste em andamento (chamado no início de cada teste). */
export function anunciarTeste(titulo: string): void {
  estado.teste = `Teste ${titulo}`;
  estado.passo = '';
}

/** Define o passo atual e redesenha a faixa nas páginas informadas. */
export async function passo(texto: string, ...paginas: Page[]): Promise<void> {
  estado.passo = texto;
  if (!VISIVEL) return;
  for (const p of paginas) {
    await p.evaluate(`(${desenhar.toString()})()`).catch(() => undefined);
  }
}
