import { expect, test } from '@playwright/test';
import { ADMIN_CPF, ADMIN_SENHA_FINAL, type Api, corpo, criarParticipante, loginAdmin } from '../helpers/api';
import { anunciarTeste, passo } from '../helpers/faixa';
import { entrarPelaTela, MOBILE, novoContexto } from '../helpers/navegador';

let admin: Api;

test.beforeAll(async () => {
  admin = await loginAdmin();
});
test.afterAll(async () => {
  await admin.dispose();
});
test.beforeEach(({}, info) => anunciarTeste(info.title));

/** Celular estreito (Android comum): nenhuma tela pode ficar mais larga que a tela (o navegador encolhe tudo). */
test('27. celular de 360 px: as telas do admin e do credenciamento não passam da largura da tela', async ({ browser }) => {
  const part = await criarParticipante(admin, 'Largura');
  const lista = await corpo<{ items: { id: string }[] }>(await admin.get(`/tickets?search=${encodeURIComponent(part.nome)}`), 200);
  const ticketId = lista.items[0]!.id;
  // QR emitido: é quando a página do ingresso mostra o cartão do QR com a etiqueta (o caso que estourava).
  await corpo(await admin.post(`/tickets/${ticketId}/reissue`, {}), 200);

  const LARGURA = 360;
  const ctx = await novoContexto(browser, { ...MOBILE, viewport: { width: LARGURA, height: 800 } });
  const page = await ctx.newPage();
  try {
    await entrarPelaTela(page, ADMIN_CPF, ADMIN_SENHA_FINAL);
    const rotas = [
      `/painel/ingressos/${ticketId}`,
      '/painel/ingressos',
      `/painel/participantes/${part.customerId}`,
      '/painel/vendas',
      '/painel/etiquetas',
      '/vendas',
      '/credenciamento',
      '/credenciamento/impressao',
      '/credenciamento/clientes',
      `/credenciamento/ingresso/${ticketId}`,
      '/inicio',
      '/perfil',
    ];
    for (const rota of rotas) {
      await passo(`Largura no celular: ${rota}`, page);
      await page.goto(rota);
      await page.locator('h1').first().waitFor({ timeout: 20_000 });
      if (rota.startsWith('/painel/ingressos/')) await page.getByTestId('ticket-qr-code').waitFor({ timeout: 20_000 });
      await page.waitForTimeout(800);
      // Compara com a largura fixa: no celular emulado (como no aparelho), o conteúdo largo "alarga a tela" e
      // window.innerWidth cresce junto (o navegador encolhe a página para caber).
      const { conteudo, culpado } = await page.evaluate((largura) => {
        const conteudo = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
        let culpado = '';
        if (conteudo > largura) {
          // O elemento mais externo que passa da borda (o pai não passa): é ele que precisa caber.
          for (const el of document.querySelectorAll('body *')) {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.right <= largura + 1 || getComputedStyle(el).position === 'fixed') continue;
            const pai = el.parentElement?.getBoundingClientRect();
            if (pai && pai.right > largura + 1) continue;
            culpado = `<${el.tagName.toLowerCase()}> "${(el.textContent ?? '').trim().slice(0, 50)}" vai até ${Math.round(r.right)}px`;
            break;
          }
        }
        return { conteudo, culpado };
      }, LARGURA);
      expect.soft(conteudo, `${rota}: conteúdo de ${conteudo}px numa tela de ${LARGURA}px ${culpado}`).toBeLessThanOrEqual(LARGURA);
    }
  } finally {
    await ctx.close();
  }
});
