import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import '../test/setup-dom';
import { ConfirmDialog } from './ConfirmDialog';

function Harness({ onConfirm }: { onConfirm: () => void | Promise<void> }) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <p>{open ? 'aberto' : 'fechado'}</p>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Desativar usuário"
        description="Carlos não poderá mais entrar."
        confirmLabel="Desativar"
        tone="danger"
        onConfirm={onConfirm}
      />
    </>
  );
}

describe('ConfirmDialog', () => {
  it('expõe título e descrição e foca em "Cancelar"', async () => {
    render(<Harness onConfirm={() => undefined} />);
    const dialog = await screen.findByRole('alertdialog', { name: 'Desativar usuário' });
    expect(dialog).toHaveAccessibleDescription('Carlos não poderá mais entrar.');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancelar' })).toHaveFocus());
  });

  it('confirmar chama onConfirm e fecha', async () => {
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Desativar' }));
    expect(onConfirm).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.getByText('fechado')).toBeInTheDocument());
  });

  it('cancelar fecha sem confirmar', async () => {
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));
    expect(onConfirm).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByText('fechado')).toBeInTheDocument());
  });

  it('Esc fecha o diálogo', async () => {
    render(<Harness onConfirm={() => undefined} />);
    await screen.findByRole('alertdialog');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.getByText('fechado')).toBeInTheDocument());
  });

  it('com onConfirm assíncrono fica ocupado até concluir', async () => {
    let finish: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    render(<Harness onConfirm={() => pending} />);
    const confirm = await screen.findByRole('button', { name: 'Desativar' });
    await userEvent.click(confirm);
    await waitFor(() => expect(confirm).toHaveAttribute('aria-busy', 'true'));
    expect(screen.getByText('aberto')).toBeInTheDocument();
    finish();
    await waitFor(() => expect(screen.getByText('fechado')).toBeInTheDocument());
  });
});
