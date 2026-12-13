import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BrandLoader, Glifo, Logo, LOGO_PNG, LOGO_RAZAO, Wordmark } from './marca';

describe('marca HorsePass', () => {
  it('o wordmark se anuncia como imagem única, com o glifo decorativo', () => {
    const { container } = render(<Wordmark height={20} />);
    const marca = screen.getByRole('img', { name: 'HorsePass' });
    expect(marca).toHaveTextContent('HorsePass');
    // O glifo é decoração: quem lê a tela ouve só o nome.
    expect(container.querySelector('[data-glifo]')).toHaveAttribute('aria-hidden', 'true');
  });

  it('glyphOnly mostra só o glifo, mantendo o nome acessível', () => {
    render(<Wordmark height={16} glyphOnly />);
    const marca = screen.getByRole('img', { name: 'HorsePass' });
    expect(marca).not.toHaveTextContent('HorsePass');
  });

  it('o glifo entra como máscara em currentColor, nunca como imagem colorida', () => {
    const { container } = render(<Glifo size={24} />);
    const glifo = container.querySelector<HTMLElement>('[data-glifo="horsepass"]')!;
    // O jsdom normaliza a palavra-chave para minúsculas; o que importa é herdar a cor do texto.
    expect(glifo.style.backgroundColor.toLowerCase()).toBe('currentcolor');
    expect(glifo.style.maskImage).toContain(LOGO_PNG);
    expect(glifo.style.height).toBe('24px');
    // Proporção preservada: o glifo é mais alto que largo e não pode esticar.
    expect(glifo.style.width).toBe(`${Math.round(24 * LOGO_RAZAO * 100) / 100}px`);
  });

  it('a logo é o conjunto completo e se anuncia pelo nome', () => {
    render(<Logo height={17} />);
    expect(screen.getByRole('img', { name: 'HorsePass' })).toBeInTheDocument();
  });

  it('o caminho do slot é o esperado pelo README da marca', () => {
    expect(LOGO_PNG).toBe('/brand/horsepass.png');
  });

  it('o carregamento mostra o wordmark e a barra de 1px do DS', () => {
    const { container } = render(<BrandLoader size={44} />);
    expect(screen.getByRole('status', { name: 'Carregando' })).toBeInTheDocument();
    const barra = container.querySelector('span[aria-hidden="true"].animate-avanca');
    expect(barra).not.toBeNull();
    expect(barra!.className).toContain('h-px');
  });
});
