import { formatDocumentPartial } from '@credenciador/shared';
import { forwardRef, type ChangeEvent, type InputHTMLAttributes } from 'react';
import { Input } from './Input';

export interface DocumentInputProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange' | 'type'
> {
  /** Valor já formatado (ex.: "123.456.789-09"). */
  value: string;
  onChange: (formatted: string) => void;
}

/** CPF/CNPJ com máscara progressiva (CNPJ alfanumérico incluso). Teclado numérico enquanto só há dígitos. */
export const DocumentInput = forwardRef<HTMLInputElement, DocumentInputProps>(function DocumentInput(
  { value, onChange, placeholder = 'CPF ou CNPJ', ...rest },
  ref,
) {
  const numericOnly = /^[\d.\-/]*$/.test(value) && value.replace(/\D/g, '').length <= 11;
  const handle = (event: ChangeEvent<HTMLInputElement>) =>
    onChange(formatDocumentPartial(event.target.value));
  return (
    <Input
      ref={ref}
      type="text"
      inputMode={numericOnly ? 'numeric' : 'text'}
      autoComplete="off"
      autoCapitalize="characters"
      spellCheck={false}
      maxLength={18}
      placeholder={placeholder}
      className="font-mono tabular-nums"
      value={value}
      onChange={handle}
      {...rest}
    />
  );
});
