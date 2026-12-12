import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { renderApp } from '@/test/render';
import { API, errorBody, server } from '@/test/server';
import { ProductMark } from './components/ProductMark';
import { productFixture } from '../orders/test-fixtures';

const LOGO_FILE_ID = '31111111-1111-4111-8111-111111111111';
const storedLogo = { id: LOGO_FILE_ID, purpose: 'PRODUCT_LOGO', mimeType: 'image/png', sizeBytes: 120, sha256: 'a'.repeat(64), url: `/api/v1/files/${LOGO_FILE_ID}`, createdAt: '2026-11-19T12:00:00.000Z' };

const user = userEvent.setup();
const listResponse = (items = [productFixture()]) => ({ items, validFrom: '2026-11-20', validTo: '2026-11-26' });

describe('Cardápio', () => {
  it('mostra preços, vagas, entregáveis e o atalho de pedido para quem vende', async () => {
    server.use(http.get(`*${API}/products`, () => HttpResponse.json(listResponse())));
    renderApp({ route: '/cardapio', session: 'SELLER' });
    expect(await screen.findByText('Condições válidas de 20/11 a 26/11')).toBeInTheDocument();
    expect(screen.getByText('R$ 10.000')).toBeInTheDocument();
    expect(screen.getByText('R$ 12.000')).toBeInTheDocument();
    expect(screen.getByText('23 vagas')).toBeInTheDocument();
    expect(screen.getByText('Acesso à plataforma')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Montar pedido com Vanguard' });
    expect(link).toHaveAttribute('href', expect.stringContaining('/pedidos/novo?produto='));
    expect(screen.getByText(/Qualquer desconto precisa de aprovação/)).toBeInTheDocument();
  });

  it('esconde "Montar pedido" de quem só credencia e bloqueia produto indisponível', async () => {
    server.use(
      http.get(`*${API}/products`, () =>
        HttpResponse.json(listResponse([productFixture({ isAvailable: false, seatsRemaining: 0 })])),
      ),
    );
    renderApp({ route: '/cardapio', session: 'CREDENTIALER' });
    expect(await screen.findByText('Esgotado')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Montar pedido/ })).not.toBeInTheDocument();
  });

  it('mostra erro com nova tentativa quando o cardápio falha', async () => {
    server.use(http.get(`*${API}/products`, () => HttpResponse.json(errorBody(500, 'INTERNAL_ERROR', 'Erro'), { status: 500 })));
    renderApp({ route: '/cardapio', session: 'SELLER' });
    expect(await screen.findByRole('button', { name: /Tentar novamente/ })).toBeInTheDocument();
  });
});

describe('Cardápio no painel', () => {
  it('cria um produto com preços em centavos e entregáveis por linha', async () => {
    let body: Record<string, unknown> | null = null;
    server.use(
      http.get(`*${API}/products`, () => HttpResponse.json(listResponse([]))),
      http.post(`*${API}/products`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(productFixture(), { status: 201 });
      }),
    );
    renderApp({ route: '/painel/cardapio', session: 'ADMIN' });
    await user.click((await screen.findAllByRole('button', { name: 'Novo produto' }))[0]!);
    await user.type(await screen.findByLabelText(/^Nome/), 'Produto Teste');
    await user.type(screen.getByLabelText(/Preço à vista/), '10.000');
    await user.type(screen.getByLabelText(/Preço parcelado/), '12.000');
    await user.type(screen.getByLabelText(/Máximo de parcelas/), '12');
    await user.type(screen.getByLabelText(/O que entrega/), 'Primeiro item{Enter}Segundo item');
    await user.click(screen.getByRole('button', { name: 'Criar produto' }));
    await waitFor(() => expect(body).not.toBeNull());
    expect(body).toMatchObject({
      name: 'Produto Teste',
      cashPriceCents: 1_000_000,
      installmentPriceCents: 1_200_000,
      maxInstallments: 12,
      deliverables: ['Primeiro item', 'Segundo item'],
      isActive: true,
    });
  });

  it('valida o preço antes de enviar', async () => {
    let called = false;
    server.use(
      http.get(`*${API}/products`, () => HttpResponse.json(listResponse([]))),
      http.post(`*${API}/products`, () => ((called = true), HttpResponse.json(productFixture(), { status: 201 }))),
    );
    renderApp({ route: '/painel/cardapio', session: 'ADMIN' });
    await user.click((await screen.findAllByRole('button', { name: 'Novo produto' }))[0]!);
    await user.type(await screen.findByLabelText(/^Nome/), 'Produto Teste');
    await user.click(screen.getByRole('button', { name: 'Criar produto' }));
    expect(await screen.findByText('Informe o preço à vista')).toBeInTheDocument();
    expect(called).toBe(false);
  });
});

describe('Logo oficial enviado', () => {
  it('mostra a imagem enviada no cardápio e cai para o nome se a imagem falhar', async () => {
    server.use(
      http.get(`*${API}/products`, () =>
        HttpResponse.json(listResponse([productFixture({ logoKey: null, logoFileId: LOGO_FILE_ID, logoUrl: `/api/v1/product-logos/${LOGO_FILE_ID}` })])),
      ),
    );
    renderApp({ route: '/cardapio', session: 'SELLER' });
    const img = await screen.findByRole('img', { name: 'Vanguard' });
    expect(img).toHaveAttribute('src', `/api/v1/product-logos/${LOGO_FILE_ID}`);
    expect(img).toHaveAttribute('loading', 'lazy');
    fireEvent.error(img);
    expect(screen.queryByRole('img', { name: 'Vanguard' })).not.toBeInTheDocument();
    expect(screen.getAllByText('Vanguard').length).toBeGreaterThan(0);
  });

  it('envia o arquivo com purpose PRODUCT_LOGO e grava o logoFileId ao criar', async () => {
    let uploads = 0;
    let body: Record<string, unknown> | null = null;
    // O corpo multipart não é lido no MSW (pendura no jsdom): conferimos os campos enviados pelo FormData.
    const appended = vi.spyOn(FormData.prototype, 'append');
    server.use(
      http.get(`*${API}/products`, () => HttpResponse.json(listResponse([]))),
      http.post(`*${API}/files`, () => {
        uploads += 1;
        return HttpResponse.json(storedLogo, { status: 201 });
      }),
      http.post(`*${API}/products`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(productFixture(), { status: 201 });
      }),
    );
    renderApp({ route: '/painel/cardapio', session: 'ADMIN' });
    await user.click((await screen.findAllByRole('button', { name: 'Novo produto' }))[0]!);
    await user.type(await screen.findByLabelText(/^Nome/), 'Produto Teste');
    await user.type(screen.getByLabelText(/Preço à vista/), '10.000');
    await user.upload(screen.getByLabelText('Arquivo do logo oficial'), new File(['png'], 'logo.png', { type: 'image/png' }));
    expect(await screen.findByRole('button', { name: 'Trocar' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Prévia do logo/ })).toHaveAttribute('src', `/api/v1/product-logos/${LOGO_FILE_ID}`);
    await user.click(screen.getByRole('button', { name: 'Criar produto' }));
    await waitFor(() => expect(body).not.toBeNull());
    expect(uploads).toBe(1);
    expect(appended).toHaveBeenCalledWith('purpose', 'PRODUCT_LOGO');
    appended.mockRestore();
    expect(body).toMatchObject({ name: 'Produto Teste', logoFileId: LOGO_FILE_ID });
  });

  it('recusa arquivo fora de PNG, JPEG ou WebP sem chamar a API', async () => {
    let uploaded = false;
    server.use(
      http.get(`*${API}/products`, () => HttpResponse.json(listResponse([]))),
      http.post(`*${API}/files`, () => ((uploaded = true), HttpResponse.json(storedLogo, { status: 201 }))),
    );
    renderApp({ route: '/painel/cardapio', session: 'ADMIN' });
    await user.click((await screen.findAllByRole('button', { name: 'Novo produto' }))[0]!);
    fireEvent.change(await screen.findByLabelText('Arquivo do logo oficial'), { target: { files: [new File(['pdf'], 'logo.pdf', { type: 'application/pdf' })] } });
    expect(await screen.findByText('Envie o logo em PNG, JPEG ou WebP.')).toBeInTheDocument();
    expect(uploaded).toBe(false);
  });

  it('mostra a mensagem do servidor quando o envio falha', async () => {
    server.use(
      http.get(`*${API}/products`, () => HttpResponse.json(listResponse([]))),
      http.post(`*${API}/files`, () => HttpResponse.json(errorBody(422, 'VALIDATION_ERROR', 'Arquivo não é uma imagem válida'), { status: 422 })),
    );
    renderApp({ route: '/painel/cardapio', session: 'ADMIN' });
    await user.click((await screen.findAllByRole('button', { name: 'Novo produto' }))[0]!);
    await user.upload(await screen.findByLabelText('Arquivo do logo oficial'), new File(['x'], 'logo.png', { type: 'image/png' }));
    expect(await screen.findByText('Arquivo não é uma imagem válida')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enviar logo' })).toBeInTheDocument();
  });

  it('remover o logo envia logoFileId null ao salvar a edição', async () => {
    let body: Record<string, unknown> | null = null;
    server.use(
      http.get(`*${API}/products`, () =>
        HttpResponse.json(listResponse([productFixture({ logoFileId: LOGO_FILE_ID, logoUrl: `/api/v1/product-logos/${LOGO_FILE_ID}` })])),
      ),
      http.patch(`*${API}/products/:id`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(productFixture());
      }),
    );
    renderApp({ route: '/painel/cardapio', session: 'ADMIN' });
    await user.click(await screen.findByRole('button', { name: 'Editar' }));
    await user.click(await screen.findByRole('button', { name: 'Remover logo' }));
    await user.click(screen.getByRole('button', { name: 'Salvar produto' }));
    await waitFor(() => expect(body).not.toBeNull());
    expect(body).toMatchObject({ logoFileId: null });
  });

  it('envia o logo para tema claro e o PATCH leva logoLightFileId', async () => {
    let body: Record<string, unknown> | null = null;
    server.use(
      http.get(`*${API}/products`, () => HttpResponse.json(listResponse())),
      http.post(`*${API}/files`, () => HttpResponse.json(storedLogo, { status: 201 })),
      http.patch(`*${API}/products/:id`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(productFixture());
      }),
    );
    renderApp({ route: '/painel/cardapio', session: 'ADMIN' });
    await user.click(await screen.findByRole('button', { name: 'Editar' }));
    await user.upload(await screen.findByLabelText('Arquivo do logo para tema claro'), new File(['x'], 'claro.png', { type: 'image/png' }));
    expect(await screen.findByRole('button', { name: 'Remover logo claro' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Salvar produto' }));
    await waitFor(() => expect(body).not.toBeNull());
    expect(body).toMatchObject({ logoLightFileId: LOGO_FILE_ID, logoFileId: null });
  });

  it('ProductMark com logo claro renderiza as duas versões', () => {
    const { container } = render(<ProductMark name="Vanguard" logoKey={null} logoUrl="/escuro.png" logoLightUrl="/claro.png" />);
    expect(container.querySelector('img.so-escuro')).toHaveAttribute('src', '/escuro.png');
    expect(container.querySelector('img.so-claro')).toHaveAttribute('src', '/claro.png');
  });
});
