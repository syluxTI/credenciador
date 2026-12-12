import { Eye, EyeOff } from 'lucide-react';
import { estimatePasswordStrength, PASSWORD_STRENGTH_LABELS } from '@credenciador/shared';
import { forwardRef, useState, type InputHTMLAttributes } from 'react';
import { cn } from '../utils/cn';
import { Input } from './Input';

export interface PasswordInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  /** Mostra o medidor de força abaixo do campo. */
  showStrength?: boolean;
}

const STRENGTH_COLORS = ['bg-danger', 'bg-danger', 'bg-warning', 'bg-success', 'bg-success'] as const;

/** Campo de senha com alternância de visibilidade e medidor de força opcional. */
export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(function PasswordInput(
  { showStrength = false, className, value, ...rest },
  ref,
) {
  const [visible, setVisible] = useState(false);
  const text = typeof value === 'string' ? value : '';
  const strength = estimatePasswordStrength(text);
  return (
    <div className="flex flex-col gap-2">
      <div className="relative">
        <Input
          ref={ref}
          type={visible ? 'text' : 'password'}
          value={value}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className={cn('pr-14', className)}
          {...rest}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
          aria-pressed={visible}
          className="absolute right-1 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full text-fg-muted transition-colors hover:text-fg"
        >
          {visible ? (
            <EyeOff aria-hidden="true" className="size-5 stroke-[1.75]" />
          ) : (
            <Eye aria-hidden="true" className="size-5 stroke-[1.75]" />
          )}
        </button>
      </div>
      {showStrength && text.length > 0 ? (
        <div className="flex items-center gap-3" aria-live="polite">
          <div className="flex flex-1 gap-1" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (
              <span
                key={i}
                className={cn(
                  'h-1.5 flex-1 rounded-full bg-surface-muted transition-colors duration-(--duration-base)',
                  i < strength && STRENGTH_COLORS[strength],
                )}
              />
            ))}
          </div>
          <span className="text-caption text-fg-muted">Força: {PASSWORD_STRENGTH_LABELS[strength]}</span>
        </div>
      ) : null}
    </div>
  );
});
