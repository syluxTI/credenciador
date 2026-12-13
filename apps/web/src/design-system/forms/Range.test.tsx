import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Range } from './Range';

describe('Range', () => {
  it('expõe um input de faixa acessível com os limites informados', () => {
    render(<Range min={0} max={30} step={0.5} value={5} onChange={() => undefined} aria-label="Desconto" />);
    const controle = screen.getByRole('slider', { name: 'Desconto' });
    expect(controle).toHaveAttribute('min', '0');
    expect(controle).toHaveAttribute('max', '30');
    expect(controle).toHaveValue('5');
  });

  it('converte o valor em porcentagem para a camada líquida', () => {
    const { container } = render(<Range min={0} max={200} value={50} onChange={() => undefined} aria-label="Faixa" />);
    const raiz = container.querySelector<HTMLElement>('[data-faixa]')!;
    expect(raiz.style.getPropertyValue('--faixa')).toBe('25');
  });

  it('mantém a porcentagem dentro de 0 e 100 mesmo com valor fora dos limites', () => {
    const { container } = render(<Range min={0} max={10} value={999} onChange={() => undefined} aria-label="Faixa" />);
    expect(container.querySelector<HTMLElement>('[data-faixa]')!.style.getPropertyValue('--faixa')).toBe('100');
  });

  it('mostra o rótulo do valor e aceita foco pelo teclado', () => {
    const aoMudar = vi.fn();
    render(<Range min={0} max={10} value={3} valueLabel="3%" onChange={aoMudar} aria-label="Faixa" />);
    expect(screen.getByText('3%')).toBeInTheDocument();
    const controle = screen.getByRole('slider', { name: 'Faixa' });
    controle.focus();
    expect(controle).toHaveFocus();
  });

  it('desabilitado não recebe foco e esmaece o conjunto', () => {
    const { container } = render(<Range min={0} max={10} value={3} disabled onChange={() => undefined} aria-label="Faixa" />);
    expect(screen.getByRole('slider', { name: 'Faixa' })).toBeDisabled();
    expect(container.querySelector('[data-faixa]')!.className).toContain('opacity-(--opacity-disabled)');
  });
});
