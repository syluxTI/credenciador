import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { sessionFixture } from '@/test/fixtures';
import { renderApp } from '@/test/render';
import { errorBody, server } from '@/test/server';
import { safeNextPath } from './paths';

describe('guardas de rota', () => {
  it('sem sessão: área protegida leva a /entrar preservando o destino', async () => {
    const { router } = renderApp({ route: '/clientes', session: null });
    await waitFor(() => expect(router.state.location.pathname).toBe('/entrar'));
    expect(router.state.location.search).toBe('?next=%2Fclientes');
  });

  it('"/" sem sessão mostra a abertura do Mirante com o botão Entrar', async () => {
    const { router } = renderApp({ route: '/', session: null });
    expect(await screen.findByRole('heading', { name: 'Mirante' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Entrar' })).toHaveAttribute('href', '/entrar');
    expect(router.state.location.pathname).toBe('/');
  });

  it('"/" logado leva ao início do perfil', async () => {
    const { router } = renderApp({ route: '/', session: 'SELLER' });
    await waitFor(() => expect(router.state.location.pathname).toBe('/inicio'));
  });

  it('ADMIN em tela larga (>= 1024 px) abre no painel; em tela pequena, no início', async () => {
    const original = window.innerWidth;
    try {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1280 });
      const wide = renderApp({ route: '/', session: 'ADMIN' });
      await waitFor(() => expect(wide.router.state.location.pathname).toBe('/painel'));
      wide.unmount();
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 });
      const narrow = renderApp({ route: '/', session: 'ADMIN' });
      await waitFor(() => expect(narrow.router.state.location.pathname).toBe('/inicio'));
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: original });
    }
  });

  it.each([
    // [perfis, rota negada]
    [['CREDENTIALER'], '/painel'],
    [['SELLER'], '/painel'],
    [['SELLER'], '/painel/equipe'],
    [['SELLER'], '/credenciamento'],
    [['SELLER'], '/caixa'],
    [['SELLER'], '/aprovacoes'],
    [['CASHIER'], '/vendas'],
    [['CASHIER'], '/aprovacoes'],
    [['CREDENTIALER'], '/clientes'],
    [['CREDENTIALER'], '/pedidos/novo'],
    [['LEADER'], '/painel/equipe'],
    [['LEADER'], '/caixa'],
  ] as const)('%j tentando %s volta para o início', async (roles, from) => {
    const { router } = renderApp({ route: from, session: roles });
    await waitFor(() => expect(router.state.location.pathname).toBe('/inicio'));
  });

  it.each([
    [['SELLER'], '/clientes'],
    [['SELLER'], '/vendas'],
    [['SELLER'], '/pedidos/novo'],
    [['CASHIER'], '/caixa'],
    [['CASHIER'], '/clientes'],
    [['CASHIER'], '/pedidos/novo'],
    [['CREDENTIALER'], '/credenciamento'],
    // Líder também credencia (edita dados do participante e inclui quem está fora da base).
    [['LEADER'], '/credenciamento'],
    [['CREDENTIALER'], '/avisos'],
    [['LEADER'], '/aprovacoes'],
    [['LEADER'], '/painel/vendas'],
    [['LEADER'], '/painel/aprovacoes'],
    [['ADMIN'], '/painel/equipe'],
    [['ADMIN'], '/painel/auditoria'],
    [['ADMIN'], '/telao'],
  ] as const)('%j acessa %s', async (roles, path) => {
    const { router } = renderApp({ route: path, session: roles });
    await (path === '/telao'
      ? screen.findByTestId('wallboard', {}, { timeout: 4000 })
      : screen.findByRole('main', {}, { timeout: 4000 }));
    expect(router.state.location.pathname).toBe(path);
  });

  it('multi-perfil: vale a união dos perfis (vendedor + credenciador)', async () => {
    const roles = ['SELLER', 'CREDENTIALER'] as const;
    const a = renderApp({ route: '/vendas', session: roles });
    await screen.findByRole('main', {}, { timeout: 4000 });
    expect(a.router.state.location.pathname).toBe('/vendas');
    a.unmount();
    const b = renderApp({ route: '/credenciamento', session: roles });
    await screen.findByRole('main', {}, { timeout: 4000 });
    expect(b.router.state.location.pathname).toBe('/credenciamento');
    b.unmount();
    const c = renderApp({ route: '/caixa', session: roles });
    await waitFor(() => expect(c.router.state.location.pathname).toBe('/inicio'));
  });

  it('senha temporária força /alterar-senha em qualquer área', async () => {
    const { router } = renderApp({
      route: '/inicio',
      session: sessionFixture('ADMIN', { mustChangePassword: true }),
    });
    await waitFor(() => expect(router.state.location.pathname).toBe('/alterar-senha'));
  });

  it('/alterar-senha com senha já trocada volta ao início do perfil', async () => {
    const { router } = renderApp({ route: '/alterar-senha', session: 'SELLER' });
    await waitFor(() => expect(router.state.location.pathname).toBe('/inicio'));
  });

  it('sessão vinda do servidor (sem cache) é respeitada', async () => {
    server.use(http.get('*/api/v1/auth/session', () => HttpResponse.json(sessionFixture('CREDENTIALER'))));
    const { router } = renderApp({ route: '/', session: undefined as never });
    await waitFor(() => expect(router.state.location.pathname).toBe('/inicio'));
  });

  it('401 global em chamada autenticada limpa a sessão e leva a /entrar', async () => {
    server.use(
      http.get('*/api/v1/events/current', () =>
        HttpResponse.json(errorBody(401, 'UNAUTHENTICATED', 'Expirou'), { status: 401 }),
      ),
      http.get('*/api/v1/profile', () => HttpResponse.json(errorBody(401, 'UNAUTHENTICATED', 'Expirou'), { status: 401 })),
      http.get('*/api/v1/profile/sessions', () => HttpResponse.json({ items: [] })),
    );
    const { router } = renderApp({ route: '/perfil', session: 'SELLER' });
    await waitFor(() => expect(router.state.location.pathname).toBe('/entrar'));
  });

  it('rota inexistente mostra 404 amigável', async () => {
    renderApp({ route: '/nao-existe', session: 'ADMIN' });
    expect(await screen.findByText('Página não encontrada')).toBeInTheDocument();
  });

  it('rotas removidas (/cliente, /admin, /primeiro-acesso) caem no 404', async () => {
    for (const path of ['/cliente', '/admin', '/primeiro-acesso', '/termos']) {
      const view = renderApp({ route: path, session: null });
      expect(await screen.findByText('Página não encontrada')).toBeInTheDocument();
      view.unmount();
    }
  });
});

describe('safeNextPath', () => {
  it('só aceita caminhos internos', () => {
    expect(safeNextPath('/clientes?x=1')).toBe('/clientes?x=1');
    expect(safeNextPath('//evil.com')).toBeNull();
    expect(safeNextPath('https://evil.com')).toBeNull();
    expect(safeNextPath('/entrar')).toBeNull();
    expect(safeNextPath(null)).toBeNull();
  });
});
