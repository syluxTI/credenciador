import { useRef, type ClipboardEvent, type KeyboardEvent } from 'react';
import { cn } from '../utils/cn';
import { useFieldControl } from './field-context';

export interface OtpInputProps {
  length?: number;
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  /** Nome acessível do grupo (quando fora de um Field). */
  'aria-label'?: string;
}

/** Código de uso único: uma caixa por dígito, colar o código inteiro funciona, autocomplete="one-time-code". */
export function OtpInput({
  length = 6,
  value,
  onChange,
  autoFocus = false,
  disabled = false,
  invalid = false,
  'aria-label': ariaLabel = 'Código de verificação',
}: OtpInputProps) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const field = useFieldControl();
  const digits = value.replace(/\D/g, '').slice(0, length).split('');

  const focusAt = (index: number) => refs.current[Math.max(0, Math.min(length - 1, index))]?.focus();
  const setDigit = (index: number, raw: string) => {
    let clean = raw.replace(/\D/g, '');
    const prefix = digits.slice(0, index).join('');
    if (clean.length === 0) {
      onChange(prefix + digits.slice(index + 1).join(''));
      return;
    }
    // Caixa já preenchida e sem seleção: vale o último caractere digitado.
    if (digits[index] && clean.length === 2) clean = clean.slice(-1);
    // Vários dígitos (preenchimento automático do SO): ocupam as caixas seguintes.
    const suffix = clean.length === 1 ? digits.slice(index + 1).join('') : '';
    onChange((prefix + clean + suffix).slice(0, length));
    focusAt(Math.min(prefix.length + clean.length, length - 1));
  };

  const onKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Backspace' && !digits[index]) {
      event.preventDefault();
      onChange(digits.slice(0, Math.max(0, index - 1)).join('') + digits.slice(index).join(''));
      focusAt(index - 1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      focusAt(index - 1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      focusAt(index + 1);
    }
  };

  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, length);
    if (!pasted) return;
    event.preventDefault();
    onChange(pasted);
    focusAt(pasted.length >= length ? length - 1 : pasted.length);
  };

  const isInvalid = invalid || field['aria-invalid'] === true;
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      aria-describedby={field['aria-describedby']}
      className="flex justify-between gap-2"
    >
      {Array.from({ length }, (_, index) => (
        <input
          key={index}
          ref={(el) => {
            refs.current[index] = el;
          }}
          id={index === 0 ? field.id : undefined}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete={index === 0 ? 'one-time-code' : 'off'}
          autoFocus={autoFocus && index === 0}
          disabled={disabled}
          aria-label={`Dígito ${index + 1} de ${length}`}
          aria-invalid={isInvalid || undefined}
          value={digits[index] ?? ''}
          maxLength={length}
          onChange={(event) => setDigit(index, event.target.value)}
          onKeyDown={(event) => onKeyDown(index, event)}
          onPaste={onPaste}
          onFocus={(event) => event.target.select()}
          className={cn(
            'h-14 min-w-0 flex-1 rounded-md border border-transparent bg-surface-muted text-center font-mono text-h2 tabular-nums text-fg',
            'transition-[border-color,background-color] duration-(--duration-fast) ease-standard',
            'focus-visible:border-focus focus-visible:bg-surface aria-invalid:border-danger',
            'disabled:cursor-not-allowed disabled:opacity-(--opacity-disabled)',
          )}
        />
      ))}
    </div>
  );
}
