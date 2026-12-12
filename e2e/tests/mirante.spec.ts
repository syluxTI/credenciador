import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  type Api, corpo, cpfAleatorio, credenciar, criarParticipante, criarPessoa, criarProduto, fecharPedido,
  loginAdmin, pagar, pngUnico, SENHA_EQUIPE, ADMIN_SENHA_FINAL, ADMIN_EMAIL, sufixo, type Pessoa,
} from '../helpers/api';
import { abrirComCamera, entrarPelaTela, foto, novoContexto } from '../helpers/navegador';
import { anunciarTeste, passo } from '../helpers/faixa';

/** Valores fictícios e redondos (o repositório é público). */
const PRECO_CENTS = 200_000;
const MARCO_CENTS = 1_000_000;

let admin: Api;
let lider: Pessoa;
let vendedorA: Pessoa;
let vendedorB: Pessoa;
let caixa: Pessoa;
let credA: Pessoa;
let credB: Pessoa;
let produto: { id: string; name: string };
let produto2: { id: string; name: string };

const nav = (page: Page) => page.getByRole('navigation').last();
const inicioDe = (nome: string) => `Olá, ${nome}!`;

/** Abre uma página nova, já logada pela tela. */
async function entrarComo(browser: Browser, identificador: string, senha: string) {
  const context = await novoContexto(browser);
  const page = await context.newPage();
  await entrarPelaTela(page, identificador, senha);
  return { context, page };
}


test.beforeAll(async () => {
  admin = await loginAdmin();
  lider = await criarPessoa(admin, ['LEADER'], 'Lara', { teamName: 'Time Azul' });
  vendedorA = await criarPessoa(admin, ['SELLER'], 'Vera', { teamName: 'Time Azul', leaderId: lider.id });
  vendedorB = await criarPessoa(admin, ['SELLER'], 'Bruno', { teamName: 'Time Azul', leaderId: lider.id });
  caixa = await criarPessoa(admin, ['CASHIER'], 'Carla');
  credA = await criarPessoa(admin, ['CREDENTIALER'], 'Caio', { teamName: 'Portão A' });
  credB = await criarPessoa(admin, ['CREDENTIALER'], 'Cleo', { teamName: 'Portão B' });
  produto = await criarProduto(admin, `Produto Alfa ${sufixo()}`, PRECO_CENTS);
  produto2 = await criarProduto(admin, `Produto Beta ${sufixo()}`, PRECO_CENTS);
  const marco = await admin.post('/goal/milestones', { amountCents: MARCO_CENTS, prize: 'Prêmio de teste' });
  expect([201, 409]).toContain(marco.status()); // 409: o worker reiniciou e o marco já existe
});

test.beforeEach(({}, info) => anunciarTeste(info.title));

test.afterAll(async () => {
  await Promise.all([admin, lider, vendedorA, vendedorB, caixa, credA, credB].map((x) => ('api' in x ? x.api.dispose() : x.dispose())));
});

test('1. cada perfil entra no Início certo e a barra respeita o perfil', async ({ browser }) => {
  const casos: { quem: string; senha: string; nome: string; com: string[]; sem: string[]; shot?: string }[] = [
    { quem: ADMIN_EMAIL, senha: ADMIN_SENHA_FINAL, nome: 'Admin', com: ['Clientes', 'Vendas'], sem: ['Caixa', 'Credenciar'], shot: 'inicio-admin' },
    { quem: lider.cpf, senha: SENHA_EQUIPE, nome: 'Lara', com: ['Clientes', 'Vendas'], sem: ['Caixa', 'Credenciar'] },
    { quem: vendedorA.cpf, senha: SENHA_EQUIPE, nome: 'Vera', com: ['Clientes', 'Vendas', 'Ranking'], sem: ['Caixa', 'Credenciar'], shot: 'inicio-vendedor' },
    { quem: caixa.cpf, senha: SENHA_EQUIPE, nome: 'Carla', com: ['Caixa', 'Clientes'], sem: ['Vendas', 'Credenciar'], shot: 'inicio-caixa' },
    { quem: credA.cpf, senha: SENHA_EQUIPE, nome: 'Caio', com: ['Credenciar', 'Clientes', 'Avisos'], sem: ['Vendas', 'Caixa', 'Ranking'], shot: 'inicio-credenciador' },
  ];
  for (const c of casos) {
    const { context, page } = await entrarComo(browser, c.quem, c.senha);
    await passo(`Perfil ${c.nome}: Início certo e barra de navegação do perfil`, page);
    await expect(page.getByRole('heading', { name: inicioDe(c.nome) })).toBeVisible({ timeout: 20_000 });
    for (const rotulo of c.com) await expect(nav(page).getByRole('link', { name: rotulo, exact: true })).toBeVisible();
    for (const rotulo of c.sem) await expect(nav(page).getByRole('link', { name: rotulo, exact: true })).toHaveCount(0);
    if (c.shot) await foto(page, c.shot);
    await context.close();
  }
});

test('2. admin cadastra, gera o convite e a pessoa aceita com foto e senha e entra', async ({ browser }) => {
  const { context, page } = await entrarComo(browser, ADMIN_EMAIL, ADMIN_SENHA_FINAL);
  const nome = `Marina Convidada ${sufixo()}`;
  const cpf = (await import('../helpers/api')).cpfAleatorio();
  await page.goto('/painel/equipe/nova');
  await passo('Admin cadastra uma pessoa da equipe e gera o convite', page);
  await page.getByLabel('Nome completo').fill(nome);
  await page.getByRole('textbox', { name: 'CPF', exact: true }).fill(cpf);
  await page.getByLabel('WhatsApp (com DDD)').fill(`(11) 9${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`);
  await page.getByRole('checkbox', { name: 'Vendedor' }).check();
  await page.getByLabel('Time').fill('Time Azul');
  await page.getByRole('button', { name: 'Cadastrar e gerar convite' }).click();
  await expect(page.getByText('Convite pronto')).toBeVisible();
  const url = (await page.locator('p.font-mono').first().innerText()).trim();
  expect(url).toContain('/convite#');
  await foto(page, 'equipe-convite-pronto');
  await context.close();

  const novo = await novoContexto(browser);
  const p = await novo.newPage();
  await p.goto(url);
  await passo('Convidada abre o link, envia foto e cria a senha', p);
  await expect(p.getByRole('heading', { name: 'Olá, Marina.' })).toBeVisible();
  await p.locator('[data-testid="photo-gallery"]').setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: pngUnico() });
  await p.getByLabel('Crie uma senha').fill(SENHA_EQUIPE);
  await p.getByLabel('Repita a senha').fill(SENHA_EQUIPE);
  await foto(p, 'convite-aceite');
  await p.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(p.getByRole('heading', { name: inicioDe('Marina') })).toBeVisible({ timeout: 30_000 });
  const perfil = await corpo<{ photoUrl: string | null }>(await p.request.get('/api/v1/profile'), 200);
  expect(perfil.photoUrl).toMatch(/\/files\//);
  // o convite é de uso único
  const reuso = await novo.request.post('/api/v1/auth/invite/inspect', { data: { token: url.split('#')[1] } });
  expect(reuso.status()).toBe(410);
  await novo.close();
});

test('3. check-in por QR com a câmera falsa; o participante fica ativo e o mesmo QR no dia é "já usado"', async () => {
  const part = await criarParticipante(admin, 'Portao');
  const a = await abrirComCamera(part.codigo, 'valido');
  const b = await abrirComCamera(part.codigo, 'usado');
  try {
    await entrarPelaTela(a.page, credA.cpf, credA.senha);
    await a.page.goto('/credenciamento');
  await passo('Portão: câmera lê o QR e confirma o credenciamento', a.page);
    await expect(a.page.getByRole('button', { name: 'CONFIRMAR CREDENCIAMENTO' })).toBeVisible({ timeout: 30_000 });
    await foto(a.page, 'credenciamento-conferir');
    await a.page.getByRole('button', { name: 'CONFIRMAR CREDENCIAMENTO' }).click();
    await expect(a.page.getByText(/Check-in feito às/)).toBeVisible({ timeout: 30_000 });
    await expect(a.page.locator('body')).toContainText(part.nome);
    await foto(a.page, 'credenciamento-valido');

    // o vendedor enxerga o participante como ativo
    const ativos = await corpo<{ items: { customerId: string }[] }>(await vendedorA.api.get(`/participants?q=${encodeURIComponent(part.nome)}`), 200);
    expect(ativos.items.map((i) => i.customerId)).toContain(part.customerId);

    // outro credenciador lê o mesmo QR no mesmo dia
    await entrarPelaTela(b.page, credB.cpf, credB.senha);
    await b.page.goto('/credenciamento');
    const confirmar = b.page.getByRole('button', { name: 'CONFIRMAR CREDENCIAMENTO' });
    await expect(confirmar.or(b.page.getByText('JÁ FEZ CHECK-IN HOJE').first())).toBeVisible({ timeout: 30_000 });
    if (await confirmar.isVisible()) await confirmar.click();
    await expect(b.page.getByText('JÁ FEZ CHECK-IN HOJE').first()).toBeVisible({ timeout: 30_000 });
    await foto(b.page, 'credenciamento-ja-usado');
  } finally {
    await a.browser.close();
    await b.browser.close();
  }
});

test('4. vendedor fecha com a tag; o segundo vendedor no mesmo cliente e produto é bloqueado com o nome de quem fechou', async ({ browser }) => {
  const part = await criarParticipante(admin, 'Venda');
  await credenciar(credA.api, part.codigo);
  const pedido = await fecharPedido(vendedorA.api, part.customerId, produto.id);
  expect(pedido.status).toBe('CLOSED');
  const detalhe = await corpo<{ seller: { displayName: string } | null }>(await vendedorA.api.get(`/orders/${pedido.id}`), 200);
  expect(detalhe.seller?.displayName).toMatch(/^Vera/);

  const novo = await corpo<{ id: string }>(await vendedorB.api.post('/orders', { customerId: part.customerId, items: [{ productId: produto.id, condition: 'CASH' }] }), 201);
  const bloqueio = await vendedorB.api.post(`/orders/${novo.id}/close`, {});
  expect(bloqueio.status()).toBe(409);
  const erro = await bloqueio.json();
  expect(erro.code).toBe('PRODUCT_ALREADY_CLAIMED');
  expect(JSON.stringify(erro)).toContain('Vera');
  // produto diferente para o mesmo cliente continua livre
  const outro = await fecharPedido(vendedorB.api, part.customerId, produto2.id);
  expect(outro.status).toBe('CLOSED');

  const { context, page } = await entrarComo(browser, vendedorA.cpf, vendedorA.senha);
  await page.goto(`/pedidos/${pedido.id}`);
  await passo('Vendedor abre o pedido fechado com a tag dele', page);
  await expect(page.locator('body')).toContainText(`${pedido.number}`);
  await foto(page, 'pedido-fechado');
  await context.close();
});

test('5. caixa registra o pagamento com comprovante: pedido pago, meta, ranking e aviso de venda', async ({ browser }) => {
  const part = await criarParticipante(admin, 'Caixa');
  await credenciar(credA.api, part.codigo);
  const antes = await corpo<{ paidCents: number }>(await admin.get('/goal'), 200);
  const pedido = await fecharPedido(vendedorA.api, part.customerId, produto.id);

  const r = await pagar(caixa.api, pedido.id, pedido.totalCents);
  expect(r.status(), await r.text()).toBe(201);
  const det = await corpo<{ status: string }>(await caixa.api.get(`/orders/${pedido.id}`), 200);
  expect(det.status).toBe('PAID');

  const depois = await corpo<{ paidCents: number }>(await admin.get('/goal'), 200);
  expect(depois.paidCents - antes.paidCents).toBe(pedido.totalCents);
  const ranking = await corpo<{ entries: { displayName: string; paidCents: number }[] }>(await credB.api.get('/ranking'), 200);
  expect(ranking.entries.some((e) => e.displayName.startsWith('Vera') && e.paidCents >= pedido.totalCents)).toBe(true);
  const avisos = await corpo<{ items: { body: string }[] }>(await credB.api.get('/notices'), 200);
  expect(avisos.items.some((n) => /^Vera .* vendeu um .*Produto Alfa/.test(n.body))).toBe(true);

  const { context, page } = await entrarComo(browser, credB.cpf, credB.senha);
  await page.goto('/avisos');
  await passo('Outro perfil vê o aviso de venda e o ranking', page);
  await expect(page.getByText(/vendeu um .*Produto Alfa/).first()).toBeVisible();
  await foto(page, 'avisos-venda');
  await page.goto('/ranking');
  await expect(page.getByText(/Vera/).first()).toBeVisible();
  await foto(page, 'ranking');
  await context.close();

  // pagamento sem comprovante é recusado
  const semArquivo = await caixa.api.post(`/orders/${pedido.id}/payments`, { method: 'PIX', amountCents: 1000, installments: 1, clientRequestId: crypto.randomUUID() });
  expect(semArquivo.status()).toBeGreaterThanOrEqual(400);
});

test('6. desconto pedido pelo vendedor exige aprovação do líder', async ({ browser }) => {
  const part = await criarParticipante(admin, 'Desconto');
  await credenciar(credA.api, part.codigo);
  // o desconto só se pede em pedido aberto; enquanto pendente, o pedido não fecha
  const aberto = await corpo<{ id: string; totalCents: number }>(await vendedorA.api.post('/orders', { customerId: part.customerId, items: [{ productId: produto.id, condition: 'CASH' }] }), 201);
  const pedir = await corpo<{ id: string; status: string }>(await vendedorA.api.post(`/orders/${aberto.id}/discount-requests`, { percentBps: 500, reason: 'Fechamento em grupo' }), 201);
  expect(pedir.status).toBe('PENDING');
  // o vendedor não decide o próprio pedido; o caixa também não
  expect((await vendedorA.api.post(`/approvals/discounts/${pedir.id}/decision`, { approve: true })).status()).toBe(403);
  expect((await caixa.api.post(`/approvals/discounts/${pedir.id}/decision`, { approve: true })).status()).toBe(403);
  const fechar = await vendedorA.api.post(`/orders/${aberto.id}/close`, {});
  expect(fechar.status()).toBe(409);
  expect((await fechar.json()).code).toBe('DISCOUNT_PENDING');

  const { context, page } = await entrarComo(browser, lider.cpf, SENHA_EQUIPE);
  await page.goto('/aprovacoes');
  await passo('Líder vê o pedido de desconto para aprovar', page);
  await expect(page.locator('body')).toContainText('Vera');
  await foto(page, 'aprovacoes-lider');
  await context.close();

  const pendentes = await corpo<{ items: { kind: string; request: { id: string } }[] }>(await lider.api.get('/approvals'), 200);
  expect(JSON.stringify(pendentes)).toContain(pedir.id);
  await corpo(await lider.api.post(`/approvals/discounts/${pedir.id}/decision`, { approve: true }), 200);
  const fechado = await corpo<{ totalCents: number; status: string }>(await vendedorA.api.post(`/orders/${aberto.id}/close`, {}), 200);
  expect(fechado.status).toBe('CLOSED');
  expect(fechado.totalCents).toBe(PRECO_CENTS * 0.95);
});

test('7. cancelamento aprovado tira a venda da meta', async () => {
  const part = await criarParticipante(admin, 'Cancel');
  await credenciar(credA.api, part.codigo);
  const pedido = await fecharPedido(vendedorA.api, part.customerId, produto.id);
  expect((await pagar(caixa.api, pedido.id, pedido.totalCents)).status()).toBe(201);
  const comVenda = await corpo<{ paidCents: number }>(await admin.get('/goal'), 200);
  const pedirCancel = await corpo<{ id: string }>(await vendedorA.api.post(`/orders/${pedido.id}/cancellation-requests`, { kind: 'TOTAL', reason: 'Desistência do cliente' }), 201);
  // sem decisão a venda continua na meta
  expect((await corpo<{ paidCents: number }>(await admin.get('/goal'), 200)).paidCents).toBe(comVenda.paidCents);
  await corpo(await lider.api.post(`/approvals/cancellations/${pedirCancel.id}/decision`, { approve: true }), 200);
  const sem = await corpo<{ paidCents: number }>(await admin.get('/goal'), 200);
  expect(comVenda.paidCents - sem.paidCents).toBe(pedido.totalCents);
  expect((await corpo<{ status: string }>(await admin.get(`/orders/${pedido.id}`), 200)).status).toBe('CANCELED');
});

test('8. a troca de tag é só do admin', async () => {
  const part = await criarParticipante(admin, 'Tag');
  await credenciar(credA.api, part.codigo);
  const pedido = await fecharPedido(vendedorA.api, part.customerId, produto.id);
  const corpoTroca = { sellerId: vendedorB.id, reason: 'Tag aplicada por engano' };
  for (const quem of [vendedorA, vendedorB, lider, caixa, credA]) {
    expect((await quem.api.patch(`/orders/${pedido.id}/seller`, corpoTroca)).status(), quem.nome).toBe(403);
  }
  expect((await admin.patch(`/orders/${pedido.id}/seller`, { sellerId: vendedorB.id })).status()).toBe(422); // motivo é obrigatório
  const ok = await corpo<{ seller: { id: string } | null }>(await admin.patch(`/orders/${pedido.id}/seller`, corpoTroca), 200);
  expect(ok.seller?.id).toBe(vendedorB.id);
  const trilha = await corpo<{ items: { action: string }[] }>(await admin.get('/audit-logs?pageSize=50'), 200);
  expect(trilha.items.some((l) => l.action === 'order.seller_changed')).toBe(true);
});

test('9. comunicado do admin aparece nos avisos de outro perfil', async ({ browser }) => {
  const texto = `Reunião às 8h na sala azul ${sufixo()}`;
  await corpo(await admin.post('/announcements', { body: texto, audienceRoles: ['CREDENTIALER'] }), 201);
  const lista = await corpo<{ items: { body: string }[] }>(await credA.api.get('/notices'), 200);
  expect(lista.items.some((n) => n.body === texto)).toBe(true);
  // quem não é do público não recebe
  const outra = await corpo<{ items: { body: string }[] }>(await caixa.api.get('/notices'), 200);
  expect(outra.items.some((n) => n.body === texto)).toBe(false);
  const { context, page } = await entrarComo(browser, credA.cpf, credA.senha);
  await page.goto('/avisos');
  await expect(page.getByText(texto).first()).toBeVisible();
  await foto(page, 'avisos-comunicado');
  await context.close();
});

test('10. credenciador não acessa vendas nem painel (tela redireciona, API responde 403)', async ({ browser }) => {
  for (const rota of ['/reports/sales', '/reports/overview', '/orders', '/sales/mine', '/approvals', '/payments', '/users']) {
    expect((await credA.api.get(rota)).status(), rota).toBe(403);
  }
  expect((await credA.api.post('/orders', { customerId: crypto.randomUUID(), items: [] })).status()).toBe(403);
  const { context, page } = await entrarComo(browser, credA.cpf, credA.senha);
  for (const rota of ['/vendas', '/caixa', '/painel', '/painel/equipe']) {
    await page.goto(rota);
    await expect(page).toHaveURL(/\/inicio$/);
  }
  await foto(page, 'acesso-negado-redireciona');
  await context.close();
});

test('11. o telão renderiza a meta e o ranking', async ({ browser }) => {
  const { context, page } = await entrarComo(browser, vendedorA.cpf, vendedorA.senha);
  await page.goto('/telao');
  await passo('Telão com a meta e o top 5', page);
  await expect(page.getByLabel('Top 5')).toContainText('Vera', { timeout: 20_000 });
  await expect(page.locator('body')).toContainText(/R\$/);
  await foto(page, 'telao');
  await context.close();
});

test('12. o formulário público de fechamento (B2B, com sócio) abre pelo link e muda o status do pedido', async ({ browser }) => {
  const part = await criarParticipante(admin, 'Form');
  await credenciar(credA.api, part.codigo);
  const pedido = await fecharPedido(vendedorB.api, part.customerId, produto.id);
  expect(pedido.formUrl).toContain('#');
  const context = await novoContexto(browser);
  const page = await context.newPage();
  // Consulta de CEP/CNPJ "fora do ar": o teste não depende de serviço de fora e o cliente preenche à mão.
  await page.route('**/public/order-form/lookup', (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ code: 'SERVICE_UNAVAILABLE', message: 'A consulta está fora do ar agora.' }),
    }),
  );
  await page.goto(pedido.formUrl as string);
  await passo('Cliente abre o formulário público e preenche com sócio', page);
  await expect(page.getByRole('heading', { name: /falta pouco para o seu contrato/ })).toBeVisible();
  await foto(page, 'formulario-publico');
  // 1 · empresa (CPF de quem assina fica em branco: a base já tem)
  await page.getByRole('textbox', { name: 'CNPJ', exact: true }).fill('11.222.333/0001-81');
  await page.getByRole('textbox', { name: 'Razão social', exact: true }).fill('Empresa Contrato Teste Ltda');
  await page.getByRole('textbox', { name: 'CEP', exact: true }).fill('01310-100');
  await page.getByRole('textbox', { name: 'Número', exact: true }).fill('100');
  await page.getByRole('textbox', { name: 'Rua', exact: true }).fill('Rua de Teste');
  await page.getByRole('textbox', { name: 'Bairro', exact: true }).fill('Centro');
  await page.getByRole('textbox', { name: 'Cidade', exact: true }).fill('São Paulo');
  await page.getByRole('combobox', { name: 'Estado' }).click();
  await page.getByRole('option', { name: 'SP', exact: true }).click();
  // 2 · quem assina
  await page.getByRole('textbox', { name: 'Cargo', exact: true }).fill('Diretor');
  await page.getByRole('textbox', { name: 'WhatsApp', exact: true }).fill('(11) 98765-4321');
  // 3 · sócio (+30%)
  await page.getByRole('radio', { name: 'Sim, incluir sócio' }).click();
  await page.getByRole('textbox', { name: 'Nome completo do sócio', exact: true }).fill('Socio Contrato Teste');
  await page.getByRole('textbox', { name: 'CPF do sócio', exact: true }).fill(cpfAleatorio());
  await page.getByRole('textbox', { name: 'Cargo do sócio', exact: true }).fill('Sócio-diretor');
  await page.getByRole('textbox', { name: /^E-mail do sócio/ }).fill('socio@exemplo.test');
  await page.getByRole('textbox', { name: 'WhatsApp do sócio', exact: true }).fill('(11) 98765-1234');
  await page.getByRole('checkbox', { name: /^Confirmo que os dados estão corretos/ }).check();
  await page.getByRole('button', { name: 'Enviar dados' }).click();
  await expect(page.getByRole('heading', { name: /Dados recebidos/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Pagar no caixa do evento')).toBeVisible();
  await expect(page.getByText('Pagar agora')).toHaveCount(0);
  await foto(page, 'formulario-enviado');
  await context.close();
  const det = await corpo<{ status: string; includesPartner: boolean; totalCents: number; partner: { fullName: string } | null }>(
    await vendedorB.api.get(`/orders/${pedido.id}`),
    200,
  );
  expect(det).toMatchObject({ status: 'FORM_FILLED', includesPartner: true, totalCents: Math.round(PRECO_CENTS * 1.3) });
  expect(det.partner?.fullName).toBe('Socio Contrato Teste');
  const avisos = await corpo<{ items: { kind: string }[] }>(await vendedorB.api.get('/notices'), 200);
  expect(avisos.items.some((n) => n.kind === 'FORM_FILLED')).toBe(true);
});
