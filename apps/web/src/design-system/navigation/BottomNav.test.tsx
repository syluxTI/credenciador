import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import '../test/setup-dom';
import { BottomNav } from './BottomNav';

const ITEMS = [
  { to: '/', label: 'Início', icon: <span />, end: true },
  { to: '/clientes', label: 'Clientes', icon: <span /> },
  { to: '/importar', label: 'Importar', icon: <span /> },
];

describe('BottomNav', () => {
  it('marca o item ativo com aria-current="page"', () => {
    render(
      <MemoryRouter initialEntries={['/clientes']}>
        <BottomNav items={ITEMS} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Clientes' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Início' })).not.toHaveAttribute('aria-current');
  });

  it('renderiza o FAB central entre os itens, com nome acessível', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <BottomNav items={ITEMS} fab={{ to: '/validar', label: 'Validar', icon: <span /> }} />
      </MemoryRouter>,
    );
    const links = screen.getAllByRole('link').map((a) => a.getAttribute('aria-label') ?? a.textContent);
    expect(links).toEqual(['Início', 'Clientes', 'Validar', 'Importar']);
    expect(screen.getByRole('navigation', { name: 'Navegação principal' })).toBeInTheDocument();
  });
});
