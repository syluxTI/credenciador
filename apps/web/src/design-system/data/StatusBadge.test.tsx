import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import '../test/setup-dom';
import { StatusBadge } from './StatusBadge';

describe('StatusBadge', () => {
  it.each([
    ['ticket', 'PENDING', 'Sem check-in'],
    ['ticket', 'VALIDATED', 'Credenciado'],
    ['ticket', 'REVOKED', 'Não autorizado'],
    ['validation', 'DUPLICATE', 'Já fez check-in hoje'],
    ['validation', 'REVOKED', 'Sem autorização'],
    ['user', 'active', 'Ativo'],
    ['user', 'inactive', 'Inativo'],
    ['import', 'PROCESSING', 'Processando'],
    ['import', 'COMPLETED', 'Concluída'],
  ] as const)('%s/%s mostra "%s"', (kind, status, label) => {
    render(<StatusBadge kind={kind} status={status} />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it('inclui um ícone além do texto (nunca só cor)', () => {
    const { container } = render(<StatusBadge kind="ticket" status="VALIDATED" />);
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('status desconhecido cai para o valor bruto neutro', () => {
    render(<StatusBadge kind="ticket" status="OUTRO" />);
    expect(screen.getByText('OUTRO')).toBeInTheDocument();
  });
});
