import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { stubMatchMedia } from '../test/setup-dom';
import { DataTable, type DataTableColumn } from './DataTable';

interface Row {
  id: string;
  name: string;
  city: string;
}

const COLUMNS: DataTableColumn<Row>[] = [
  { key: 'name', header: 'Nome', sortable: true, cell: (r) => r.name },
  { key: 'city', header: 'Cidade', cell: (r) => r.city },
];
const ROWS: Row[] = [
  { id: '1', name: 'Maria', city: 'Recife' },
  { id: '2', name: 'João', city: 'Natal' },
];

describe.each([
  ['desktop', true],
  ['mobile', false],
])('DataTable (%s)', (_name, desktop) => {
  beforeEach(() => stubMatchMedia(desktop));

  it('mostra o estado vazio padrão e personalizado', () => {
    const { rerender } = render(<DataTable columns={COLUMNS} rows={[]} rowKey={(r) => r.id} />);
    expect(screen.getByText('Nenhum registro encontrado.')).toBeInTheDocument();
    rerender(<DataTable columns={COLUMNS} rows={[]} rowKey={(r) => r.id} empty={<p>Sem clientes</p>} />);
    expect(screen.getByText('Sem clientes')).toBeInTheDocument();
  });

  it('em carregamento marca aria-busy e não mostra linhas', () => {
    const { container } = render(<DataTable columns={COLUMNS} rows={ROWS} rowKey={(r) => r.id} loading />);
    expect(container.firstElementChild).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByText('Maria')).not.toBeInTheDocument();
  });

  it('clique e Enter na linha chamam onRowClick', async () => {
    const onRowClick = vi.fn();
    render(<DataTable columns={COLUMNS} rows={ROWS} rowKey={(r) => r.id} onRowClick={onRowClick} />);
    await userEvent.click(screen.getByText('Maria'));
    expect(onRowClick).toHaveBeenCalledWith(ROWS[0]);
    const row = screen.getByText('João').closest('[tabindex="0"]') as HTMLElement;
    row.focus();
    await userEvent.keyboard('{Enter}');
    expect(onRowClick).toHaveBeenLastCalledWith(ROWS[1]);
  });
});

describe('DataTable (desktop): ordenação', () => {
  beforeEach(() => stubMatchMedia(true));

  it('alterna a direção e expõe aria-sort', async () => {
    const onSortChange = vi.fn();
    const { rerender } = render(
      <DataTable
        columns={COLUMNS}
        rows={ROWS}
        rowKey={(r) => r.id}
        sort={{ key: 'name', direction: 'asc' }}
        onSortChange={onSortChange}
      />,
    );
    expect(screen.getByRole('columnheader', { name: /Nome/ })).toHaveAttribute('aria-sort', 'ascending');
    await userEvent.click(screen.getByRole('button', { name: /Nome/ }));
    expect(onSortChange).toHaveBeenCalledWith({ key: 'name', direction: 'desc' });
    rerender(
      <DataTable
        columns={COLUMNS}
        rows={ROWS}
        rowKey={(r) => r.id}
        sort={{ key: 'name', direction: 'desc' }}
        onSortChange={onSortChange}
      />,
    );
    expect(screen.getByRole('columnheader', { name: /Nome/ })).toHaveAttribute('aria-sort', 'descending');
  });
});
