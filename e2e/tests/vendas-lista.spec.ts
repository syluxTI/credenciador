import { expect, test } from '@playwright/test';
import {
  type Api, credenciar, criarParticipante, criarPessoa, criarProduto, fecharPedido, loginAdmin, sufixo, type Pessoa,
} from '../helpers/api';
import { anunciarTeste, passo } from '../helpers/faixa';
import { entrarPelaTela, foto, novoContexto } from '../helpers/navegador';

let admin: Api;
let credenciador: Pessoa;
let vendedor: Pessoa;
let produto: { id: string; name: string };

test.beforeAll(async () => {
  admin = await loginAdmin();
  credenciador = await criarPessoa(admin, ['CREDENTIALER'], 'Caue', { teamName: 'Portão V' });
  vendedor = await criarPessoa(admin, ['SELLER'], 'Vera', { teamName: 'Time Vendas' });
  produto = await criarProduto(admin, `Produto Lista ${sufixo()}`, 200_000);
});

test.beforeEach(({}, info) => anunciarTeste(info.title));

test.afterAll(async () => {
  await Promise.all([admin, credenciador, vendedor].map((x) => ('api' in x ? x.api.dispose() : x.dispose())));
});

test('vendedor vê a venda fechada em Vendas, filtra, busca e abre o detalhe (voltar retorna à lista)', async ({ browser }) => {
  const part = await criarParticipante(admin, 'Lista');
  await credenciar(credenciador.api, part.codigo);
  const pedido = await fecharPedido(vendedor.api, part.customerId, produto.id);

  const ctx = await novoContexto(browser);
  const page = await ctx.newPage();
  await entrarPelaTela(page, vendedor.cpf, vendedor.senha);
  await passo('Vendedor abre a aba Vendas', page);
  await page.goto('/vendas');
  await expect(page.getByRole('heading', { name: 'Minhas vendas' })).toBeVisible();
  const card = page.getByRole('link', { name: new RegExp(part.nome) });
  await expect(card).toBeVisible();
  await expect(card).toContainText(`Pedido ${pedido.number}`);
  await expect(card).toContainText('Aguardando formulário');
  await foto(page, 'vendas-lista');

  await passo('Filtro Pagas esconde a venda; Aguardando formulário mostra', page);
  await page.getByRole('button', { name: 'Pagas', exact: true }).click();
  await expect(page.getByText('Nenhuma venda encontrada')).toBeVisible();
  await page.getByRole('button', { name: 'Aguardando formulário', exact: true }).click();
  await expect(card).toBeVisible();

  await passo('Busca pelo nome e por um nome inexistente', page);
  await page.getByRole('button', { name: 'Todas', exact: true }).click();
  const busca = page.getByRole('searchbox', { name: 'Buscar venda' });
  await busca.fill(part.nome);
  await expect(card).toBeVisible();
  await busca.fill(`Inexistente ${sufixo()}`);
  await expect(page.getByText('Nenhuma venda encontrada')).toBeVisible();
  await busca.fill(part.nome);

  await passo('Abre o detalhe e volta para Vendas', page);
  await card.click();
  await expect(page).toHaveURL(new RegExp(`/pedidos/${pedido.id}$`));
  await page.getByRole('link', { name: 'Voltar' }).click();
  await expect(page).toHaveURL(/\/vendas$/);
  await expect(page.getByRole('link', { name: new RegExp(part.nome) })).toBeVisible();
  await ctx.close();
});
