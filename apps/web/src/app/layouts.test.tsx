import { within, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderApp } from '@/test/render';
import { barKindFor, homeFor } from '@/features/auth/roles';
import { BOTTOM_BAR_ITEMS, PANEL_MAIN, PANEL_SETTINGS, visiblePanelItems } from './nav-config';

function barLabels(): string[] {
  const bar = screen.getByTestId('mirante-bottom-bar');
  return within(bar)
    .getAllByRole('link')
    .map((link) => link.getAttribute('aria-label') ?? link.textContent ?? '');
}

describe('barra inferior por perfil (coruja da Atena sempre no centro)', () => {
  it.each([
    [['SELLER'], ['Início', 'Clientes', 'Atena, assistente do evento', 'Vendas', 'Ranking']],
    [['LEADER'], ['Início', 'Clientes', 'Atena, assistente do evento', 'Vendas', 'Ranking']],
    [['CASHIER'], ['Início', 'Caixa', 'Atena, assistente do evento', 'Clientes', 'Ranking']],
    [['CREDENTIALER'], ['Início', 'Credenciar', 'Atena, assistente do evento', 'Avisos', 'Clientes']],
    // multi-perfil: vendas/admin vencem; caixa vence credenciamento
    [['CASHIER', 'CREDENTIALER'], ['Início', 'Caixa', 'Atena, assistente do evento', 'Clientes', 'Ranking']],
    [['CREDENTIALER', 'SELLER'], ['Início', 'Clientes', 'Atena, assistente do evento', 'Vendas', 'Ranking']],
  ] as const)('%j', async (roles, expected) => {
    renderApp({ route: '/inicio', session: roles });
    await screen.findByRole('main', {}, { timeout: 4000 });
    expect(barLabels()).toEqual(expected);
    expect(screen.getByTestId('mirante-bottom-bar-center')).toHaveAttribute('href', '/atena');
  });

  it('barKindFor e itens por variante', () => {
    expect(barKindFor(['ADMIN'])).toBe('sales');
    expect(barKindFor(['CASHIER', 'CREDENTIALER'])).toBe('cashier');
    expect(barKindFor(['CREDENTIALER'])).toBe('credentialer');
    for (const items of Object.values(BOTTOM_BAR_ITEMS)) expect(items[0]!.to).toBe('/inicio');
    expect(BOTTOM_BAR_ITEMS.sales.at(-1)!.to).toBe('/ranking');
    expect(BOTTOM_BAR_ITEMS.cashier.at(-1)!.to).toBe('/ranking');
    expect(BOTTOM_BAR_ITEMS.credentialer.at(-1)!.to).toBe('/credenciamento/clientes');
  });
});

describe('Painel', () => {
  it('menu mostra tudo ao ADMIN e só Vendas e Aprovações ao LEADER', () => {
    const admin = visiblePanelItems(PANEL_MAIN, ['ADMIN']).map((i) => i.label);
    expect(admin).toEqual([
      'Visão geral',
      'Credenciamento',
      'Vendas',
      'Equipe',
      'Contratos',
      'Cardápio',
      'Comunicados',
      'Aprovações',
    ]);
    expect(visiblePanelItems(PANEL_SETTINGS, ['ADMIN']).map((i) => i.label)).toContain('Auditoria');
    expect(visiblePanelItems(PANEL_MAIN, ['LEADER']).map((i) => i.label)).toEqual(['Vendas', 'Aprovações']);
    expect(visiblePanelItems(PANEL_SETTINGS, ['LEADER'])).toEqual([]);
  });

  it('renderiza o layout do painel com a marca e o menu lateral do admin', async () => {
    renderApp({ route: '/painel/equipe', session: 'ADMIN' });
    await screen.findByRole('main', {}, { timeout: 4000 });
    const menus = screen.getAllByRole('navigation', { name: /Navegação principal|Menu do painel/ });
    expect(menus.length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: 'Auditoria' }).length).toBeGreaterThan(0);
  });

  it('homeFor: admin em tela larga vai ao painel', () => {
    expect(homeFor(['ADMIN'], 1280)).toBe('/painel');
    expect(homeFor(['ADMIN'], 390)).toBe('/inicio');
    expect(homeFor(['LEADER'], 1280)).toBe('/inicio');
  });
});
