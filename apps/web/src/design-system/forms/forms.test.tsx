import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import '../test/setup-dom';
import { DocumentInput } from './DocumentInput';
import { Field } from './Field';
import { pickerAccept } from './file-accept';
import { FileDropzone } from './FileDropzone';
import { Input } from './Input';
import { OtpInput } from './OtpInput';
import { PasswordInput } from './PasswordInput';

describe('Field + Input', () => {
  it('associa rótulo, ajuda e erro ao controle', () => {
    render(
      <Field label="E-mail" hint="Usado para entrar" error="E-mail inválido" required>
        <Input />
      </Field>,
    );
    const input = screen.getByLabelText(/E-mail/);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-required', 'true');
    expect(input).toHaveAccessibleDescription(/E-mail inválido/);
    expect(input).toHaveAccessibleDescription(/Usado para entrar/);
  });

  it('sem erro não marca aria-invalid', () => {
    render(
      <Field label="Nome">
        <Input />
      </Field>,
    );
    expect(screen.getByLabelText('Nome')).not.toHaveAttribute('aria-invalid');
  });
});

describe('PasswordInput', () => {
  it('alterna a visibilidade da senha', async () => {
    render(
      <Field label="Senha">
        <PasswordInput defaultValue="segredo123" />
      </Field>,
    );
    const input = screen.getByLabelText('Senha');
    expect(input).toHaveAttribute('type', 'password');
    await userEvent.click(screen.getByRole('button', { name: 'Mostrar senha' }));
    expect(input).toHaveAttribute('type', 'text');
    await userEvent.click(screen.getByRole('button', { name: 'Ocultar senha' }));
    expect(input).toHaveAttribute('type', 'password');
  });

  it('mostra o medidor de força em pt-BR', () => {
    render(<PasswordInput showStrength value="Abc12345!xyz" onChange={() => undefined} aria-label="Senha" />);
    expect(screen.getByText(/Força:/)).toBeInTheDocument();
  });
});

function DocumentHarness({ onValue }: { onValue?: (v: string) => void }) {
  const [value, setValue] = useState('');
  return (
    <Field label="Documento">
      <DocumentInput
        value={value}
        onChange={(v) => {
          setValue(v);
          onValue?.(v);
        }}
      />
    </Field>
  );
}

describe('DocumentInput', () => {
  it('aplica a máscara de CPF', async () => {
    render(<DocumentHarness />);
    const input = screen.getByLabelText('Documento');
    await userEvent.type(input, '12345678909');
    expect(input).toHaveValue('123.456.789-09');
  });

  it('aplica a máscara de CNPJ numérico', async () => {
    render(<DocumentHarness />);
    const input = screen.getByLabelText('Documento');
    await userEvent.type(input, '11222333000181');
    expect(input).toHaveValue('11.222.333/0001-81');
  });

  it('aceita CNPJ alfanumérico', async () => {
    render(<DocumentHarness />);
    const input = screen.getByLabelText('Documento');
    await userEvent.type(input, '12abc34501de35');
    expect(input).toHaveValue('12.ABC.345/01DE-35');
  });
});

function OtpHarness({ onValue }: { onValue?: (v: string) => void }) {
  const [value, setValue] = useState('');
  return (
    <OtpInput
      value={value}
      onChange={(v) => {
        setValue(v);
        onValue?.(v);
      }}
    />
  );
}

describe('OtpInput', () => {
  it('digitar avança de caixa em caixa', async () => {
    const onValue = vi.fn();
    render(<OtpHarness onValue={onValue} />);
    await userEvent.click(screen.getByLabelText('Dígito 1 de 6'));
    await userEvent.keyboard('123456');
    expect(onValue).toHaveBeenLastCalledWith('123456');
    expect(screen.getByLabelText('Dígito 6 de 6')).toHaveValue('6');
  });

  it('colar o código inteiro preenche todas as caixas', async () => {
    const onValue = vi.fn();
    render(<OtpHarness onValue={onValue} />);
    await userEvent.click(screen.getByLabelText('Dígito 1 de 6'));
    await userEvent.paste('987 654');
    expect(onValue).toHaveBeenLastCalledWith('987654');
    expect(screen.getByLabelText('Dígito 3 de 6')).toHaveValue('7');
  });

  it('Backspace apaga e volta uma caixa; ignora letras', async () => {
    const onValue = vi.fn();
    render(<OtpHarness onValue={onValue} />);
    await userEvent.click(screen.getByLabelText('Dígito 1 de 6'));
    await userEvent.keyboard('12a3');
    expect(onValue).toHaveBeenLastCalledWith('123');
    await userEvent.keyboard('{Backspace}');
    expect(onValue).toHaveBeenLastCalledWith('12');
  });

  it('marca a primeira caixa com autocomplete one-time-code', () => {
    render(<OtpHarness />);
    expect(screen.getByLabelText('Dígito 1 de 6')).toHaveAttribute('autocomplete', 'one-time-code');
  });
});

describe('FileDropzone: seletor de arquivo', () => {
  const desktop = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36';
  const android = 'Mozilla/5.0 (Linux; Android 15; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Mobile Safari/537.36';

  it('no computador filtra por extensão e pelos tipos das planilhas', () => {
    const accept = pickerAccept(['.xlsx', '.csv'], desktop);
    expect(accept?.split(',')).toEqual([
      '.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      '.csv',
      'text/csv',
      'text/comma-separated-values',
      'application/csv',
      'application/vnd.ms-excel',
    ]);
  });

  it('no Android não filtra (o Chrome deixava a planilha .xlsx cinza) e confere a extensão depois', async () => {
    expect(pickerAccept(['.xlsx', '.csv'], android)).toBeUndefined();
    const spy = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(android);
    const onFile = vi.fn();
    const { container } = render(<FileDropzone accept=".xlsx,.csv" maxSizeBytes={1024 * 1024} onFile={onFile} />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.hasAttribute('accept')).toBe(false);
    await userEvent.upload(input, new File(['x'], 'foto.jpg', { type: 'image/jpeg' }), { applyAccept: false });
    expect(onFile).not.toHaveBeenCalled();
    expect(screen.getByText('Formato não aceito. Envie um arquivo .xlsx, .csv.')).toBeInTheDocument();
    const planilha = new File(['x'], 'base.xlsx', { type: 'application/octet-stream' });
    await userEvent.upload(input, planilha, { applyAccept: false });
    expect(onFile).toHaveBeenCalledWith(planilha);
    spy.mockRestore();
  });
});
