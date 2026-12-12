import { execFileSync } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';
import {
  type Api, corpo, credenciar, criarParticipante, criarPessoa, criarProduto, fecharPedido,
  loginAdmin, sufixo, ADMIN_EMAIL, ADMIN_SENHA_FINAL, type Pessoa,
} from '../helpers/api';
import { anunciarTeste, passo } from '../helpers/faixa';
import { DESKTOP, entrarPelaTela, foto, novoContexto } from '../helpers/navegador';

/** Valores fictícios e redondos (o repositório é público). */
const PRECO_CENTS = 200_000;

/** SQL direto no banco ISOLADO do E2E (credenciador_e2e), só para simular o tempo passando e limpar dados de teste. */
function sql(comando: string) {
  execFileSync('docker', ['exec', 'credenciador-dev-db', 'psql', '-U', 'credenciador', '-d', 'credenciador_e2e', '-c', comando]);
}

let admin: Api;
let lider: Pessoa;
let vendedor: Pessoa;
let caixa: Pessoa;
let credenciador: Pessoa;
let produto: { id: string; name: string };

test.beforeAll(async () => {
  admin = await loginAdmin();
  lider = await criarPessoa(admin, ['LEADER'], 'Livia', { teamName: 'Time Verde' });
  vendedor = await criarPessoa(admin, ['SELLER'], 'Vitor', { teamName: 'Time Verde', leaderId: lider.id });
  caixa = await criarPessoa(admin, ['CASHIER'], 'Cida');
  credenciador = await criarPessoa(admin, ['CREDENTIALER'], 'Caue', { teamName: 'Portão C' });
  produto = await criarProduto(admin, `Produto Gama ${sufixo()}`, PRECO_CENTS);
  for (const [valor, premio] of [[1_000_000, 'Prêmio A'], [3_000_000, 'Prêmio B'], [6_000_000, 'Prêmio C']] as const) {
    const r = await admin.post('/goal/milestones', { amountCents: valor, prize: premio });
    expect([201, 409]).toContain(r.status());
  }
});

test.beforeEach(({}, info) => anunciarTeste(info.title));

test.afterAll(async () => {
  await Promise.all([admin, lider, vendedor, caixa, credenciador].map((x) => ('api' in x ? x.api.dispose() : x.dispose())));
});

async function pedidoFechado(prefixo: string, produtoId = produto.id) {
  const part = await criarParticipante(admin, prefixo);
  await credenciar(credenciador.api, part.codigo);
  const pedido = await fecharPedido(vendedor.api, part.customerId, produtoId);
  return { part, pedido };
}

async function ticketId(...nomes: string[]): Promise<string> {
  for (const nome of nomes) {
    const lista = await corpo<{ items: { id: string }[] }>(await admin.get(`/tickets?search=${encodeURIComponent(nome)}`), 200);
    if (lista.items.length === 1) return lista.items[0]!.id;
  }
  throw new Error('ingresso não encontrado');
}

// Impressão de etiquetas (check-in, lote, reimpressão, celular → computador host): testada à mão pelo
// responsável no computador Windows com a QL-800. Não automatizar.
test('15. página do ingresso (admin): QR de credenciamento e reemitir', async ({ browser }) => {
  const part = await criarParticipante(admin, 'Ingresso');
  const id = await ticketId(part.nome);
  const antes = await corpo<{ qrPayload: string }>(await admin.get(`/badge-labels/tickets/${id}`), 200); // emite a credencial digital
  const context = await novoContexto(browser, DESKTOP);
  const page = await context.newPage();
  await entrarPelaTela(page, ADMIN_EMAIL, ADMIN_SENHA_FINAL);
  await page.goto(`/painel/ingressos/${id}`);
  await expect(page.getByText('QR Code de credenciamento')).toBeVisible();
  await expect(page.getByTestId('ticket-qr-code').locator('svg')).toBeVisible();
  await foto(page, 'ingresso-qr');
  await passo('Reemitir QR Code (o anterior deixa de valer)', page);
  await page.getByRole('button', { name: 'Reemitir QR Code' }).click();
  await page.getByRole('button', { name: 'Reemitir QR Code' }).last().click();
  await expect(page.getByText('Novo QR Code gerado')).toBeVisible();
  const depois = await corpo<{ qrPayload: string }>(await admin.get(`/badge-labels/tickets/${id}`), 200);
  expect(depois.qrPayload).not.toBe(antes.qrPayload);
  // Impressão da etiqueta: testada à mão pelo responsável (não automatizar).
  await foto(page, 'ingresso-qr-reemitido');
  await context.close();
});

test('16. cancelamento direto: admin e líder cancelam na hora; vendedor só pede', async ({ browser }) => {
  const cancelarPelaTela = async (page: Page, orderId: string, botao: string, envio: string) => {
    await page.goto(`/pedidos/${orderId}`);
    await page.getByRole('button', { name: botao, exact: true }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('Motivo').fill('Desistência confirmada pelo cliente');
    await sheet.getByRole('button', { name: envio, exact: true }).click();
  };
  const status = async (id: string) => (await corpo<{ status: string; cancellationRequests: { status: string }[] }>(await admin.get(`/orders/${id}`), 200));

  const { pedido: doAdmin } = await pedidoFechado('CancAdmin');
  let ctx = await novoContexto(browser);
  let page = await ctx.newPage();
  await entrarPelaTela(page, ADMIN_EMAIL, ADMIN_SENHA_FINAL);
  await passo('Admin vê "Cancelar pedido" e cancela na hora', page);
  await cancelarPelaTela(page, doAdmin.id, 'Cancelar pedido', 'Cancelar pedido');
  await expect(page.getByText('Pedido cancelado').first()).toBeVisible();
  expect((await status(doAdmin.id)).status).toBe('CANCELED');
  await foto(page, 'cancelamento-admin');
  await ctx.close();

  const { pedido: doLider } = await pedidoFechado('CancLider');
  ctx = await novoContexto(browser);
  page = await ctx.newPage();
  await entrarPelaTela(page, lider.cpf, lider.senha);
  await passo('Líder cancela direto o pedido do time', page);
  await cancelarPelaTela(page, doLider.id, 'Cancelar pedido', 'Cancelar pedido');
  await expect(page.getByText('Pedido cancelado').first()).toBeVisible();
  expect((await status(doLider.id)).status).toBe('CANCELED');
  const fila = await corpo<{ items: unknown[] }>(await lider.api.get('/approvals'), 200);
  expect(JSON.stringify(fila)).not.toContain(doLider.id);
  await ctx.close();

  const { pedido: doVendedor } = await pedidoFechado('CancVend');
  ctx = await novoContexto(browser);
  page = await ctx.newPage();
  await entrarPelaTela(page, vendedor.cpf, vendedor.senha);
  await passo('Vendedor só vê "Pedir cancelamento": o pedido fica pendente', page);
  await page.goto(`/pedidos/${doVendedor.id}`);
  await expect(page.getByRole('button', { name: 'Cancelar pedido', exact: true })).toHaveCount(0);
  await cancelarPelaTela(page, doVendedor.id, 'Pedir cancelamento', 'Enviar para aprovação');
  await expect(page.getByText('Cancelamento aguardando aprovação')).toBeVisible();
  const d = await status(doVendedor.id);
  expect(d.status).not.toBe('CANCELED');
  expect(d.cancellationRequests.some((c) => c.status === 'PENDING')).toBe(true);
  await foto(page, 'cancelamento-vendedor-pendente');
  await ctx.close();
});

test('17. sócio no pedido pelo vendedor (+30%) e renovação do link vencido', async ({ browser }) => {
  const { pedido } = await pedidoFechado('Socio');
  const ctx = await novoContexto(browser);
  const page = await ctx.newPage();
  await entrarPelaTela(page, vendedor.cpf, vendedor.senha);
  await page.goto(`/pedidos/${pedido.id}`);
  await passo('Vendedor inclui o sócio: total sobe 30%', page);
  await page.getByRole('switch', { name: 'Incluir sócio (+30%)' }).click();
  await expect.poll(async () => (await corpo<{ totalCents: number; includesPartner: boolean }>(await vendedor.api.get(`/orders/${pedido.id}`), 200)).totalCents).toBe(Math.round(PRECO_CENTS * 1.3));
  await expect(page.getByText('Sócio adicional (+30%)')).toBeVisible();
  await foto(page, 'pedido-socio');

  await passo('Link do formulário vencido: renovar por 7 dias', page);
  sql(`UPDATE orders SET form_expires_at = now() - interval '1 day' WHERE id = '${pedido.id}'`);
  await page.reload();
  await expect(page.getByText(/O link do formulário venceu em/)).toBeVisible();
  await page.getByRole('button', { name: 'Renovar link por 7 dias' }).click();
  await expect(page.getByText(/Link do formulário vale até/)).toBeVisible();
  const det = await corpo<{ formExpiresAt: string }>(await vendedor.api.get(`/orders/${pedido.id}`), 200);
  expect(new Date(det.formExpiresAt).getTime()).toBeGreaterThan(Date.now() + 5 * 86400_000);
  await foto(page, 'pedido-link-renovado');
  await ctx.close();
});

test('18. comunicado em pop-up: aparece na hora para quem está com o app aberto e "Entendi" marca como lido', async ({ browser }) => {
  const alvo = await criarPessoa(admin, ['CASHIER'], 'Pop');
  const ctxAlvo = await novoContexto(browser);
  const pAlvo = await ctxAlvo.newPage();
  await entrarPelaTela(pAlvo, alvo.cpf, alvo.senha);
  await expect(pAlvo.getByRole('heading', { name: 'Olá, Pop!' })).toBeVisible({ timeout: 20_000 });

  const ctxAdmin = await novoContexto(browser, DESKTOP);
  const pAdmin = await ctxAdmin.newPage();
  await entrarPelaTela(pAdmin, ADMIN_EMAIL, ADMIN_SENHA_FINAL);
  await pAdmin.goto('/painel/comunicados');
  const texto = `Almoço liberado agora ${sufixo()}`;
  await passo('Admin escreve e envia o comunicado', pAdmin, pAlvo);
  await pAdmin.getByRole('button', { name: 'Caixa', exact: true }).click(); // só para o caixa: não atrapalha os outros testes
  await pAdmin.getByLabel('Mensagem').fill(texto);
  await pAdmin.getByRole('button', { name: /^Enviar para \d+ pessoas?$/ }).click();
  await pAdmin.getByRole('button', { name: 'Enviar', exact: true }).click();
  await expect(pAdmin.getByText('Comunicado enviado')).toBeVisible();

  await passo('Outro perfil, com o app aberto, vê o pop-up na hora', pAlvo);
  const popup = pAlvo.getByRole('dialog', { name: 'Comunicado' });
  await expect(popup).toContainText(texto, { timeout: 15_000 });
  await foto(pAlvo, 'comunicado-popup');
  await popup.getByRole('button', { name: 'Entendi' }).click();
  await expect(popup).toHaveCount(0);
  await expect.poll(async () => {
    const l = await corpo<{ items: { body: string; read: boolean }[] }>(await alvo.api.get('/notices?kind=ANNOUNCEMENT&pageSize=20'), 200);
    return l.items.find((n) => n.body === texto)?.read;
  }).toBe(true);
  await ctxAdmin.close();
  await ctxAlvo.close();
  await alvo.api.dispose();
  // Higiene: o comunicado de teste sai do banco isolado para não virar pop-up de quem for cadastrado depois.
  sql(`DELETE FROM notices WHERE body = '${texto}'`);
});

test('19. barra da meta: rótulos de valor e prêmio ficam sob o segmento alto de cada marco (painel e Início)', async ({ browser }) => {
  const conferir = async (page: Page, onde: string) => {
    await expect(page.getByTestId('energy-bar').first()).toBeVisible({ timeout: 20_000 });
    const r = await page.evaluate(() => {
      const barra = document.querySelector('[data-testid="energy-bar"]') as HTMLElement;
      const altura = Math.max(...[...barra.children].map((s) => parseFloat((s as HTMLElement).style.height)));
      return [...document.querySelectorAll('[data-segment-index]')].map((el) => {
        const i = Number(el.getAttribute('data-segment-index'));
        const seg = barra.children[i] as HTMLElement;
        return { i, coluna: (el as HTMLElement).style.gridColumnStart, alto: parseFloat(seg.style.height) === altura };
      });
    });
    expect(r.length, `${onde}: rótulos`).toBeGreaterThanOrEqual(3);
    for (const x of r) {
      expect(x.coluna, `${onde} marco ${x.i}`).toBe(String(x.i + 1));
      expect(x.alto, `${onde} segmento ${x.i} é o alto`).toBe(true);
    }
  };
  const ctx = await novoContexto(browser, DESKTOP);
  const page = await ctx.newPage();
  await entrarPelaTela(page, ADMIN_EMAIL, ADMIN_SENHA_FINAL);
  await passo('Painel: rótulos alinhados aos marcos', page);
  await page.goto('/painel');
  await conferir(page, 'painel');
  await foto(page, 'meta-painel');
  await ctx.close();
  const mob = await novoContexto(browser);
  const p2 = await mob.newPage();
  await entrarPelaTela(p2, vendedor.cpf, vendedor.senha);
  await passo('Início: rótulos alinhados aos marcos', p2);
  await p2.goto('/inicio');
  await conferir(p2, 'início');
  await foto(p2, 'meta-inicio');
  await mob.close();
});

/** Largura x altura do primeiro JPEG dentro de um corpo multipart. */
function dimensoesJpeg(corpoHttp: Buffer): { w: number; h: number } {
  let i = corpoHttp.indexOf(Buffer.from([0xff, 0xd8, 0xff]));
  if (i < 0) throw new Error('JPEG não encontrado no envio');
  i += 2;
  while (i < corpoHttp.length) {
    if (corpoHttp[i] !== 0xff) { i++; continue; }
    const m = corpoHttp[i + 1]!;
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: corpoHttp.readUInt16BE(i + 5), w: corpoHttp.readUInt16BE(i + 7) };
    i += 2 + corpoHttp.readUInt16BE(i + 2);
  }
  throw new Error('JPEG sem SOF');
}

test('20. comprovante com foto grande no caixa: reduzida no aparelho (até ~1600 px) e pagamento registrado', async ({ browser }) => {
  const { pedido } = await pedidoFechado('Foto');
  const caixaFoto = await criarPessoa(admin, ['CASHIER'], 'Foto'); // pessoa nova: sem comunicados não lidos
  const ctx = await novoContexto(browser);
  const page = await ctx.newPage();
  await entrarPelaTela(page, caixaFoto.cpf, caixaFoto.senha);
  await page.goto(`/pedidos/${pedido.id}/pagamento`);
  await passo('Caixa anexa uma foto de 4000 x 3000 px (gerada no navegador)', page);
  const b64 = await page.evaluate(async () => {
    const c = new OffscreenCanvas(4000, 3000);
    const g = c.getContext('2d')!;
    const grad = g.createLinearGradient(0, 0, 4000, 3000);
    grad.addColorStop(0, '#fafafa'); grad.addColorStop(1, '#335577');
    g.fillStyle = grad; g.fillRect(0, 0, 4000, 3000);
    for (let n = 0; n < 4000; n++) {
      g.fillStyle = `rgb(${(n * 37) % 256},${(n * 91) % 256},${(n * 53) % 256})`;
      g.fillRect((n * 7919) % 3900, (n * 104729) % 2900, 40 + (n % 60), 30 + (n % 50));
    }
    const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.95 });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  });
  const original = Buffer.from(b64, 'base64');
  expect(original.length).toBeGreaterThan(1_000_000);
  expect(dimensoesJpeg(original)).toEqual({ w: 4000, h: 3000 });
  let enviado: Buffer | null = null;
  await page.route('**/api/v1/files', async (route) => {
    if (route.request().method() === 'POST') enviado = route.request().postDataBuffer();
    await route.continue();
  });
  await page.getByTestId('receipt-gallery').setInputFiles({ name: 'comprovante-grande.jpg', mimeType: 'image/jpeg', buffer: original });
  await expect(page.getByTestId('receipt-selected')).toBeVisible({ timeout: 30_000 });
  await foto(page, 'comprovante-grande-anexado');
  await passo('Confirmar pagamento com o comprovante reduzido', page);
  await page.getByRole('button', { name: 'Confirmar pagamento' }).click({ noWaitAfter: true });
  const dup = page.getByRole('dialog', { name: 'Possível pagamento duplicado' }).getByRole('button', { name: /registrar|confirmar|continuar|sim/i });
  if (await dup.isVisible({ timeout: 2_000 }).catch(() => false)) await dup.click();
  await expect.poll(() => enviado, { timeout: 30_000 }).not.toBeNull();
  const dim = dimensoesJpeg(enviado!);
  expect(Math.max(dim.w, dim.h)).toBeLessThanOrEqual(1600);
  await expect.poll(async () => (await corpo<{ status: string }>(await caixaFoto.api.get(`/orders/${pedido.id}`), 200)).status, { timeout: 30_000 }).toBe('PAID');
  await foto(page, 'comprovante-grande-pago');
  await ctx.close();
});

test('21. convite de notificações: aparece depois do login e "Agora não" fecha', async ({ browser }) => {
  const ctx = await novoContexto(browser, undefined, true); // sem permissão de notificação concedida: estado "default"
  const page = await ctx.newPage();
  // O Chrome sem tela já nasce com notificações "negadas"; aqui volta ao estado inicial do navegador ("perguntar").
  const cdp = await ctx.newCDPSession(page);
  const { targetInfo } = (await cdp.send('Target.getTargetInfo')) as { targetInfo: { browserContextId: string } };
  const navegador = await browser.newBrowserCDPSession();
  await navegador.send('Browser.setPermission', { permission: { name: 'notifications' }, setting: 'prompt', browserContextId: targetInfo.browserContextId } as never);
  await entrarPelaTela(page, vendedor.cpf, vendedor.senha);
  const suporte = await page.evaluate(() => ({ push: 'PushManager' in window && 'serviceWorker' in navigator, perm: Notification.permission }));
  expect(suporte).toEqual({ push: true, perm: 'default' });
  await passo('Depois do login aparece o convite "Ativar notificações"', page);
  const convite = page.getByRole('dialog', { name: 'Ativar notificações' });
  await expect(convite).toBeVisible({ timeout: 30_000 });
  await foto(page, 'convite-notificacoes');
  await passo('"Agora não" fecha o convite e não insiste', page);
  await convite.getByRole('button', { name: 'Agora não' }).click();
  await expect(convite).toHaveCount(0);
  expect(Number(await page.evaluate(() => localStorage.getItem('credenciador:push-invite-until')))).toBeGreaterThan(Date.now());
  await ctx.close();
});

test('23. credenciador: aba Clientes, busca por nome e ingresso com QR', async ({ browser }) => {
  const part = await criarParticipante(admin, 'Aba');
  const context = await novoContexto(browser);
  const page = await context.newPage();
  await entrarPelaTela(page, credenciador.cpf, credenciador.senha);
  await passo('Abre a aba Clientes da barra inferior', page);
  await page.getByRole('navigation').last().getByRole('link', { name: 'Clientes', exact: true }).click();
  await expect(page).toHaveURL(/\/credenciamento\/clientes$/);
  await page.getByLabel('Buscar cliente').fill(part.nome);
  await expect(page.getByTestId('customer-item')).toHaveCount(1, { timeout: 20_000 });
  await expect(page.getByTestId('customer-item')).toContainText(part.nome);
  await page.getByTestId('customer-item').getByRole('link').first().click();
  await expect(page.getByTestId('door-ticket-page')).toBeVisible();
  await expect(page.getByTestId('ticket-name')).toContainText(part.nome);
  await expect(page.getByTestId('ticket-qr-code').locator('svg')).toBeVisible({ timeout: 20_000 });
  await foto(page, 'credenciador-ingresso');
  await context.close();
});

test('24. tema claro: a condição de preço selecionada não fica com fundo preto', async ({ browser }) => {
  const part = await criarParticipante(admin, 'Tema');
  const context = await novoContexto(browser);
  await context.addInitScript(`try { localStorage.setItem('credenciador.tema', 'light'); } catch {}`);
  const page = await context.newPage();
  await entrarPelaTela(page, vendedor.cpf, vendedor.senha);
  await page.goto(`/pedidos/novo?cliente=${part.customerId}&produto=${produto.id}`);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const selecionada = page.getByRole('radio', { checked: true }).first();
  await expect(selecionada).toBeVisible({ timeout: 20_000 });
  const fundo = await selecionada.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(fundo).not.toBe('rgb(29, 29, 27)');
  expect(fundo).not.toBe('rgba(0, 0, 0, 0)');
  await foto(page, 'pedido-condicao-tema-claro');
  await context.close();
});
